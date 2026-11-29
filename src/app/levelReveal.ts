import {
  Rng,
  revealTimes,
  revealsBetween,
  type EventLogger,
  type Game,
  type GraphicsTier,
  type RevealCard,
} from '../core';
import type { LevelRevealFeel, RevealCue } from '../data';
import type { Haptics } from './haptics';
import { Sfx } from './sfx';
import { setHold, uiButton } from './ui';

/** The reveal's clips, by the names its data uses. */
const SOUNDS: Record<string, string> = {
  star: 'audio/woodcutting/star.mp3',
  latch: 'audio/warchest/chest-latch.mp3',
};

export interface LevelRevealDeps {
  game: Game;
  logger: EventLogger;
  haptics: Haptics;
  /** The graphics tier now: Low draws fewer sparkles and no rays. */
  graphics: { readonly tier: GraphicsTier };
}

/**
 * Where a card is: the title bursting in, the unlocks dripping in (both in its cooldown, when taps
 * do nothing), or ready to be confirmed.
 */
type RevealState = 'burst' | 'drip' | 'ready';

/** What a real reveal marks revealed once every card's confirmed (a preview marks nothing). */
type RevealTarget = { skill: string; level: number } | undefined;

/**
 * The level-up reveal, shared by every station: after a round, a card for each level gained that
 * unlocks something. "Woodcutting 10!" bursts in with a flash, sparkles (and rays, on High), a
 * ding and a buzz; then each unlock drips in, one at a time, with a bump as it lands. Its confirm
 * button starts dull and fills like a progress bar over a cooldown that ends as the last unlock
 * has landed; until then it does nothing, so the card can't be tapped away by accident. Then the
 * button shines, and only it confirms (a tap, or Enter or Space while it has focus): taps on the
 * card or the backdrop never do, and once it's ready they nudge it. Built once, over every screen; never shown mid-round, since stations
 * call `afterRound` from their end card.
 */
export class LevelReveal {
  readonly #deps: LevelRevealDeps;
  readonly #feel: LevelRevealFeel;
  readonly #sfx = new Sfx();
  readonly #root: HTMLElement;
  readonly #flash: HTMLElement;
  readonly #card: HTMLElement;
  readonly #rays: HTMLElement;
  readonly #sparkles: HTMLElement;
  readonly #page: HTMLElement;
  readonly #skillName: HTMLElement;
  readonly #levelNumber: HTMLElement;
  readonly #list: HTMLElement;
  readonly #button: HTMLButtonElement;
  /** The card on show's cooldown: how long its button takes to fill. */
  #cooldownMs = 0;
  #timers: number[] = [];
  /** Cards still to show after this one, and what to mark revealed once they're all confirmed. */
  #queue: RevealCard[] = [];
  #current: { card: RevealCard; shownAt: number } | undefined;
  #state: RevealState = 'ready';
  #pages = { at: 0, of: 0 };
  #after: RevealTarget;
  /** The wait before the first card (the round's card reads first). */
  #waiting: number | undefined;

  constructor(parent: HTMLElement, deps: LevelRevealDeps) {
    this.#deps = deps;
    this.#feel = deps.game.data.levelUps.reveal;
    const make = (tag: keyof HTMLElementTagNameMap, className: string, text = '') => {
      const element = document.createElement(tag);
      element.className = className;
      element.textContent = text;
      return element;
    };
    this.#root = make('div', 'lr-layer');
    this.#root.hidden = true;
    this.#root.setAttribute('role', 'dialog');
    this.#root.setAttribute('aria-modal', 'true');
    this.#root.tabIndex = -1;
    this.#flash = make('div', 'lr-flash');
    this.#card = make('div', 'ui-card lr-card');
    this.#rays = make('div', 'lr-rays');
    this.#sparkles = make('div', 'lr-sparkles');
    this.#page = make('p', 'lr-page');
    const kicker = make('p', 'lr-kicker', this.#feel.kicker);
    const title = make('h2', 'lr-title');
    this.#skillName = make('span', 'lr-skill');
    this.#levelNumber = make('span', 'lr-level');
    const number = make('span', 'lr-number');
    number.append(this.#levelNumber, make('span', 'lr-bang', '!'));
    title.append(this.#skillName, ' ', number);
    this.#list = make('ul', 'lr-unlocks');
    // A kit hold button: it fills over the card's cooldown, then shines (the shine is ours).
    this.#button = uiButton('', {
      variant: 'hold',
      size: 'lg',
      wide: true,
      className: 'lr-confirm',
    });
    const burst = make('div', 'lr-burst');
    burst.append(this.#rays, this.#sparkles);
    this.#card.append(burst, this.#page, kicker, title, this.#list, this.#button);
    this.#root.append(this.#flash, this.#card);
    // Only the button confirms, once the cooldown's over (Enter and Space click a focused button).
    this.#button.addEventListener('click', (event) => {
      event.stopPropagation();
      this.#tap();
    });
    // The layer takes every other tap so nothing under it gets one; once ready, it nudges the
    // button to show where to tap.
    this.#root.addEventListener('click', () => {
      this.#stray();
    });
    const style = this.#root.style;
    style.setProperty('--lr-burst', `${String(this.#feel.burst)}s`);
    style.setProperty('--lr-sparkle', `${String(this.#feel.sparkleSeconds)}s`);
    style.setProperty('--lr-shine', `${String(this.#feel.shine)}s`);
    style.setProperty('--lr-drip', `${String(this.#feel.dripIn)}s`);
    const { bump } = this.#feel;
    style.setProperty('--lr-bump', `${String(bump.seconds)}s`);
    style.setProperty('--lr-bump-scale', String(bump.scale));
    style.setProperty('--lr-bump-tilt', `${String(bump.tilt)}deg`);
    parent.append(this.#root);
    this.#sfx.load(SOUNDS);
    // Browsers start audio only from a touch: any touch in the game will do.
    document.addEventListener(
      'pointerdown',
      () => {
        this.#sfx.unlock();
      },
      { capture: true },
    );
  }

  /** Whether a reveal is up (or about to be). */
  get showing(): boolean {
    return !this.#root.hidden || this.#waiting !== undefined;
  }

  /**
   * Call when a round's end card shows: reveals every level of `skill` reached since the last
   * reveal that unlocks something, one card each, after a short wait (and `wait` seconds more, for
   * a card whose own animation runs longer). Levels without unlocks are passed over (the level
   * bar's flash covers them). Does nothing while a reveal is up.
   */
  afterRound(skill: string, wait = 0): void {
    const { game } = this.#deps;
    const level = game.level(skill);
    // Cheap enough to call every frame (the farm does): nothing to do most of the time.
    if (this.showing || game.revealedLevel(skill) >= level) return;
    const cards = game.pendingReveals(skill);
    if (cards.length === 0) {
      game.markRevealed(skill, level);
      return;
    }
    this.#start(cards, { skill, level }, this.#feel.delay + wait);
  }

  /**
   * Debug → Preview level-up reveal: the cards for `skill` from level `from` up to `to`, at once.
   * The save isn't touched.
   */
  preview(skill: string, from: number, to: number): void {
    this.dismiss();
    const cards = revealsBetween(this.#deps.game.data, skill, from - 1, to);
    if (cards.length > 0) this.#start(cards, undefined, 0);
  }

  /** Takes the reveal down without confirming (e.g. leaving the station). */
  dismiss(): void {
    const current = this.#current;
    if (current) {
      this.#deps.logger.log('levelReveal.dismiss', {
        skill: current.card.skill,
        level: current.card.level,
      });
    }
    window.clearTimeout(this.#waiting);
    this.#waiting = undefined;
    this.#clearTimers();
    this.#queue = [];
    this.#current = undefined;
    this.#after = undefined;
    this.#root.hidden = true;
  }

  #start(cards: RevealCard[], after: RevealTarget, delay: number): void {
    this.#queue = [...cards];
    this.#after = after;
    this.#pages = { at: 0, of: cards.length };
    this.#waiting = window.setTimeout(() => {
      this.#waiting = undefined;
      this.#next();
    }, delay * 1000);
  }

  /** Shows the next card, or closes once they're all confirmed. */
  #next(): void {
    this.#clearTimers();
    const card = this.#queue.shift();
    if (!card) {
      if (this.#after) this.#deps.game.markRevealed(this.#after.skill, this.#after.level);
      this.#after = undefined;
      this.#current = undefined;
      this.#root.hidden = true;
      return;
    }
    this.#pages.at++;
    this.#show(card);
  }

  #show(card: RevealCard): void {
    const { game, logger, haptics } = this.#deps;
    const feel = this.#feel;
    const tier = this.#deps.graphics.tier;
    this.#current = { card, shownAt: performance.now() };
    const times = revealTimes(feel, card.unlocks.length);
    // Once shown it's seen, even if the player leaves before confirming it.
    if (this.#after) game.markRevealed(card.skill, card.level);
    logger.log('levelReveal.show', {
      skill: card.skill,
      level: card.level,
      unlocks: card.unlocks.map((unlock) => unlock.text),
      page: this.#pages.at,
      of: this.#pages.of,
      preview: this.#after === undefined,
      tier,
    });

    const skillName = game.data.skills.find((skill) => skill.id === card.skill)?.name ?? card.skill;
    this.#skillName.textContent = skillName;
    this.#levelNumber.textContent = String(card.level);
    this.#root.setAttribute('aria-label', `${skillName} level ${String(card.level)}`);
    this.#root.dataset.skill = card.skill;
    this.#root.dataset.level = String(card.level);
    this.#page.textContent = feel.page
      .replace('{n}', String(this.#pages.at))
      .replace('{of}', String(this.#pages.of));
    this.#page.hidden = this.#pages.of < 2;
    this.#button.textContent = feel.buttons[card.level % feel.buttons.length] ?? '';
    // The button fills over this card's own cooldown.
    this.#cooldownMs = times.cooldown * 1000;

    this.#list.replaceChildren(
      ...card.unlocks.map((unlock, index) => {
        const item = document.createElement('li');
        item.className = 'ui-card-row lr-unlock';
        // Each row's bump tilts the other way to the last.
        item.style.setProperty('--lr-tilt-sign', index % 2 === 0 ? '1' : '-1');
        const icon = document.createElement('span');
        icon.className = 'lr-icon';
        icon.textContent = unlock.icon ?? '🔓';
        icon.setAttribute('aria-hidden', 'true');
        const text = document.createElement('span');
        text.className = 'lr-text';
        text.textContent = unlock.text;
        item.append(icon, text);
        return item;
      }),
    );
    this.#rays.hidden = !feel.rays[tier];
    this.#sparkles.replaceChildren(...this.#makeSparkles(card, feel.sparkles[tier]));
    this.#root.dataset.tier = tier;

    // Restart the burst's animations.
    this.#setState('burst');
    this.#root.hidden = false;
    this.#button.classList.remove('lr-nudge');
    this.#root.classList.remove('lr-go');
    this.#root.getBoundingClientRect();
    this.#root.classList.add('lr-go');
    this.#root.focus({ preventScroll: true });
    this.#play(feel.sounds.burst);
    haptics.pulse(feel.buzz.burstMs);

    const items = [...this.#list.children];
    items.forEach((item, index) => {
      this.#at(times.drips[index] ?? 0, () => {
        if (index === 0) this.#setState('drip');
        item.classList.add('lr-in');
        const drip = feel.sounds.drip;
        this.#play([{ ...drip, detune: drip.detune + index * feel.sounds.dripStep }]);
        haptics.pulse(feel.buzz.dripMs);
      });
    });
    this.#at(times.cooldown, () => {
      this.#setState('ready');
      // Enter or Space now confirms.
      this.#button.focus({ preventScroll: true });
    });
  }

  /** Sparkles flying out of the level number, placed by a seeded RNG so a card always replays. */
  #makeSparkles(card: RevealCard, count: number): HTMLElement[] {
    const rng = new Rng(`${card.skill}:${String(card.level)}`);
    const { min, max } = this.#feel.sparkleReach;
    return Array.from({ length: count }, (_, index) => {
      const sparkle = document.createElement('span');
      sparkle.className = 'lr-sparkle';
      const angle = ((index + rng.range(-0.4, 0.4)) / count) * Math.PI * 2;
      const reach = rng.range(min, max);
      sparkle.style.setProperty('--dx', `${(Math.cos(angle) * reach).toFixed(1)}px`);
      sparkle.style.setProperty('--dy', `${(Math.sin(angle) * reach).toFixed(1)}px`);
      sparkle.style.setProperty('--delay', `${rng.range(0, 0.12).toFixed(2)}s`);
      sparkle.style.setProperty('--size', `${rng.range(6, 12).toFixed(1)}px`);
      return sparkle;
    });
  }

  #tap(): void {
    const current = this.#current;
    if (!current || this.#root.hidden) return;
    // In the cooldown the button does nothing: the tap that brought it up, a stray, a double.
    if (this.#state !== 'ready') return;
    this.#confirm();
  }

  /** A tap off the button: nothing, but once it's ready the button nudges (restarted each tap). */
  #stray(): void {
    if (!this.#current || this.#root.hidden || this.#state !== 'ready') return;
    this.#button.classList.remove('lr-nudge');
    this.#button.getBoundingClientRect();
    this.#button.classList.add('lr-nudge');
    // The tap focused the layer: give the button its focus back, for Enter and Space.
    this.#button.focus({ preventScroll: true });
  }

  #confirm(): void {
    const current = this.#current;
    if (!current) return;
    this.#deps.logger.log('levelReveal.confirm', {
      skill: current.card.skill,
      level: current.card.level,
      seconds: Math.round((performance.now() - current.shownAt) / 100) / 10,
      preview: this.#after === undefined,
    });
    this.#play(this.#feel.sounds.confirm);
    this.#deps.haptics.pulse(this.#feel.buzz.confirmMs);
    this.#next();
  }

  #setState(state: RevealState): void {
    this.#state = state;
    this.#root.dataset.state = state;
    this.#button.setAttribute('aria-disabled', String(state !== 'ready'));
    if (state === 'burst') setHold(this.#button, 'filling', this.#cooldownMs);
    else if (state === 'ready') setHold(this.#button, 'ready');
  }

  #play(cues: readonly RevealCue[]): void {
    for (const cue of cues) {
      if (cue.delay <= 0) this.#sfx.play(cue.clip, cue.volume, cue.detune);
      else {
        this.#at(cue.delay, () => {
          this.#sfx.play(cue.clip, cue.volume, cue.detune);
        });
      }
    }
  }

  #at(seconds: number, run: () => void): void {
    this.#timers.push(window.setTimeout(run, seconds * 1000));
  }

  #clearTimers(): void {
    for (const timer of this.#timers) window.clearTimeout(timer);
    this.#timers = [];
  }
}
