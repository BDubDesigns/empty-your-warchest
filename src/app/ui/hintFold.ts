import type { Choice, HintHideSource, HintSetting } from '../../core';
import { uiButton } from './button';
import { el } from './dom';

/** What a fold needs from the rules: core's StationHints (or a stand-in, on Debug → UI kit). */
export interface HintSource {
  readonly setting: Choice<HintSetting>;
  /** A round starts at the station: counts it and returns how many it had before. */
  startRound(key: string): number;
  /** Rounds started so far at the station. */
  rounds(key: string): number;
  /** Whether the how-to hint is behind the ? on a round with `roundsBefore` rounds before it. */
  tucked(roundsBefore: number): boolean;
  /** The ? was tapped: the hint came back for the round. */
  shown(key: string, rounds: number): void;
  /** The hint was tucked by hand: its × (`close`), or a tap anywhere on it (`tap`). */
  hidden(key: string, rounds: number, source: HintHideSource): void;
}

/** Words that must be read: a `warn` (or a status) can't be closed; a `lesson` can, by its ×. */
export type HintKeep = 'warn' | 'lesson';

export interface HintFoldOptions {
  /** The station's hint key (its mechanic's id), which its rounds are counted under. */
  key: string;
  hints: HintSource;
  /** The hint's own classes: its test hook and any kit modifier (e.g. 'ui-hint-pulse'). */
  className: string;
  /** The box's own class, which places it (where the hint was placed before). */
  boxClass: string;
  text?: string;
}

/**
 * A hint that fades (panel.css): the kit's hint with a small × in its top-right corner, and a
 * small ? beside it when it's tucked. For a station's first few rounds the hint shows in full; then
 * it's tucked behind the ?, at the box's right end. A tap on the × tucks it for the
 * rest of the round, whenever it's in the way (the hint's body lets taps and drags through to the
 * scene), and a tap on the ? brings it back, in full width, with no ? beside it. The next round follows the rules again. Words that must be read are
 * `keep`: a warning or a status shows in full whatever the round count, with no ×; a lesson never
 * fades by itself either, but its × hides it until its words change (the lesson's next step).
 * The station places `root` and writes `hint` as before (its text, `hidden`, its classes); the
 * fold follows what it says.
 */
export class HintFold {
  /** The box: the station places it. Hidden when the hint has nothing to say. */
  readonly root: HTMLElement;
  /** The hint's panel: the station writes its words and hides it when there are none. */
  readonly hint: HTMLElement;
  /** The ?: a kit icon button (40 px at least), shown while the hint is tucked. */
  readonly ask: HTMLButtonElement;
  /** The ×: a small kit mark on the hint's corner, in a 40 px touch area. */
  readonly close: HTMLButtonElement;
  /** Holds the hint and its ×, so the × sits on the hint's corner. */
  readonly #face: HTMLElement;
  readonly #key: string;
  readonly #hints: HintSource;
  readonly #observer: MutationObserver;
  readonly #unlisten: () => void;
  /** Rounds at the station before this one, once one has started here. */
  #roundsBefore: number | undefined;
  /** The player has shown they know it (e.g. their first shot): tucked for the rest of the round. */
  #learned = false;
  /** The player tucked it by hand: tucked for the rest of the round. */
  #dismissed = false;
  /** Brought back with the ? for this round. */
  #open = false;
  #keep: HintKeep | false = false;
  /** A lesson closed by hand: its words then, so the next step shows again. */
  #closedLesson: string | undefined;

  constructor(options: HintFoldOptions) {
    this.#key = options.key;
    this.#hints = options.hints;
    this.root = el('div', `ui-hint-fold ${options.boxClass}`);
    this.hint = el('div', `ui-hint ${options.className}`, options.text ?? '');
    this.#face = el('div', 'ui-hint-face');
    this.close = uiButton('×', {
      variant: 'icon',
      size: 'tag',
      className: 'ui-hint-close',
      ariaLabel: 'Hide hint',
      onTap: () => {
        this.#dismiss('close');
      },
    });
    this.#face.append(this.hint, this.close);
    this.ask = uiButton('?', {
      variant: 'icon',
      size: 'sm',
      className: 'ui-hint-ask',
      ariaLabel: 'Hint',
      onTap: () => {
        this.#open = true;
        this.#hints.shown(this.#key, this.#rounds());
        this.#sync();
      },
    });
    this.root.append(this.#face, this.ask);
    // The station writes the hint's words and `hidden` whenever it likes: follow them.
    this.#observer = new MutationObserver(() => {
      this.#sync();
    });
    this.#observer.observe(this.hint, {
      attributes: true,
      attributeFilter: ['hidden'],
      childList: true,
      characterData: true,
      subtree: true,
    });
    this.#unlisten = this.#hints.setting.onChange(() => {
      this.#sync();
    });
    this.#sync();
  }

  /** Whether the how-to hint is behind the ? now (brought back or not). */
  get folded(): boolean {
    if (this.#keep === 'warn') return false;
    if (this.#keep === 'lesson') return this.#closedLesson === this.#words();
    return this.#learned || this.#dismissed || this.#hints.tucked(this.#rounds());
  }

  /** Whether it's tucked away now, showing only the ?. */
  get tucked(): boolean {
    return this.folded && !this.#open;
  }

  /** A new round at the station: it's counted, and the hint shows or tucks for it. */
  newRound(): void {
    this.#roundsBefore = this.#hints.startRound(this.#key);
    this.#learned = false;
    this.#dismissed = false;
    this.#closedLesson = undefined;
    this.#open = false;
    this.#sync();
  }

  /**
   * The words now must be read (a lesson, a warning, a status): they show whatever the count.
   * Call it after writing the words: it also catches up at once with what they say, so a camera
   * fit measured straight after sees the hint where it will be.
   */
  keep(on: boolean, kind: HintKeep = 'warn'): void {
    this.#keep = on ? kind : false;
    this.#sync();
  }

  /** The player has shown they know it (their first shot, say): tucked for the rest of the round. */
  learned(): void {
    if (this.#learned && !this.#open) return;
    this.#learned = true;
    this.#open = false;
    this.#sync();
  }

  dispose(): void {
    this.#observer.disconnect();
    this.#unlisten();
  }

  /** The player tucked the hint by hand (its ×): it stays tucked for the round. */
  #dismiss(source: HintHideSource): void {
    if (this.#keep === 'warn' || this.tucked) return;
    if (this.#keep === 'lesson') this.#closedLesson = this.#words();
    else this.#dismissed = true;
    this.#open = false;
    this.#hints.hidden(this.#key, this.#rounds(), source);
    this.#sync();
  }

  /**
   * The rounds before this one: before the first round of a visit (the farm's plots before you
   * dig one, say), the rounds played so far.
   */
  #rounds(): number {
    return this.#roundsBefore ?? this.#hints.rounds(this.#key);
  }

  /** The hint's words now, trimmed. */
  #words(): string {
    return this.hint.textContent.trim();
  }

  /** Shows what the hint says now (writing only what changed: some stations call it each frame). */
  #sync(): void {
    const words = !this.hint.hidden && this.#words() !== '';
    const folded = this.folded;
    const tucked = folded && !this.#open;
    const fold = !folded ? 'full' : tucked ? 'tucked' : 'open';
    if (this.root.dataset.fold === fold && this.root.hidden === !words) return;
    this.#face.dataset.tucked = String(tucked);
    this.ask.hidden = !(words && tucked);
    this.close.hidden = this.#keep === 'warn' || tucked;
    this.root.hidden = !words;
    this.root.dataset.fold = fold;
  }
}
