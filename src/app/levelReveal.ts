import {
  Rng,
  revealsBetween,
  type EventLogger,
  type Game,
  type GraphicsTier,
  type RevealCard,
} from '../core';
import type { LevelRevealFeel, RevealCue } from '../data';
import type { Haptics } from './haptics';
import { Sfx } from './sfx';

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

/** Where a card is: the title bursting in, the unlocks dripping in, or waiting to be confirmed. */
type RevealState = 'burst' | 'drip' | 'ready';

/** What a real reveal marks revealed once every card's confirmed (a preview marks nothing). */
type RevealTarget = { skill: string; level: number } | undefined;

/**
 * The level-up reveal, shared by every station: after a round, a card for each level gained that
 * unlocks something. "Woodcutting 10!" bursts in with a flash, sparkles (and rays, on High), a
 * ding and a buzz; then each unlock drips in, one at a time; then a confirm button. A tap
 * finishes the animation and a second confirms. Built once, over every screen; never shown
 * mid-round, since stations call `afterRound` from their end card.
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
  #timers: number[] = [];
  /** Cards still to show after this one, and what to mark revealed once they're all confirmed. */
  #queue: RevealCard[] = [];
  #current: { card: RevealCard; shownAt: number; skipped: boolean } | undefined;
  #state: RevealState = 'ready';
  #readyAt = 0;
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
    this.#card = make('div', 'lr-card');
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
    this.#button = make('button', 'lr-confirm') as HTMLButtonElement;
    this.#button.type = 'button';
    const burst = make('div', 'lr-burst');
    burst.append(this.#rays, this.#sparkles);
    this.#card.append(burst, this.#page, kicker, title, this.#list, this.#button);
    this.#root.append(this.#flash, this.#card);
    // The whole layer takes the taps: the first finishes the animation, the next confirms.
    this.#root.addEventListener('click', () => {
      this.#tap();
    });
    this.#root.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') {
        event.preventDefault();
        this.#tap();
      }
    });
    const style = this.#root.style;
    style.setProperty('--lr-burst', `${String(this.#feel.burst)}s`);
    style.setProperty('--lr-sparkle', `${String(this.#feel.sparkleSeconds)}s`);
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
    this.#current = { card, shownAt: performance.now(), skipped: false };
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

    this.#list.replaceChildren(
      ...card.unlocks.map((unlock) => {
        const item = document.createElement('li');
        item.className = 'lr-unlock';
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
    this.#root.classList.remove('lr-go');
    this.#root.getBoundingClientRect();
    this.#root.classList.add('lr-go');
    this.#root.focus({ preventScroll: true });
    this.#play(feel.sounds.burst);
    haptics.pulse(feel.buzz.burstMs);

    const items = [...this.#list.children];
    const firstAt = feel.burst + feel.firstDrip;
    items.forEach((item, index) => {
      this.#at(firstAt + index * feel.drip, () => {
        if (index === 0) this.#setState('drip');
        item.classList.add('lr-in');
        const drip = feel.sounds.drip;
        this.#play([{ ...drip, detune: drip.detune + index * feel.sounds.dripStep }]);
        haptics.pulse(feel.buzz.dripMs);
      });
    });
    const lastAt = firstAt + Math.max(items.length - 1, 0) * feel.drip;
    this.#at(lastAt + feel.confirm, () => {
      this.#ready();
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
    // The tap that brought it up (a button's click lands on the layer once it's there) or one
    // already on its way doesn't skip it.
    if (performance.now() - current.shownAt < this.#feel.tapGuard * 1000) return;
    if (this.#state !== 'ready') {
      // Skip: everything in at once.
      current.skipped = true;
      this.#clearTimers();
      for (const item of this.#list.children) item.classList.add('lr-in');
      this.#ready();
      return;
    }
    if (performance.now() - this.#readyAt < this.#feel.tapGuard * 1000) return;
    this.#confirm();
  }

  #ready(): void {
    this.#setState('ready');
    this.#readyAt = performance.now();
  }

  #confirm(): void {
    const current = this.#current;
    if (!current) return;
    this.#deps.logger.log('levelReveal.confirm', {
      skill: current.card.skill,
      level: current.card.level,
      skipped: current.skipped,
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
