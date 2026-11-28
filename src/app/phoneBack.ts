/** The part of `window.history` the phone's back handling uses. */
export interface HistoryLike {
  pushState(state: unknown, unused: string): void;
  go(delta: number): void;
}

/**
 * Makes the phone's (or browser's) back button ask before it does anything. One history entry is
 * pushed on start, so back lands on the same page and fires `popstate` instead of leaving the
 * game. When back pops it, it's pushed again at once, and the shell decides what the press means:
 * Back to camp (away from the camp, asking first) or leaving the game (at the camp, asking too).
 *
 * The invariant: our entry is always the newest, so one back press is always ours to answer. It
 * only goes for good when the player confirms leaving the game (`exit`).
 */
export class PhoneBack {
  readonly #history: HistoryLike;
  readonly #onBack: (away: boolean) => void;

  constructor(history: HistoryLike, onBack: (away: boolean) => void) {
    this.#history = history;
    this.#onBack = onBack;
  }

  /** Puts our entry on the history; called once at startup. */
  start(): void {
    this.#history.pushState({ warchest: 'guard' }, '');
  }

  /** `popstate`: the phone's back popped our entry. Put it back, then report the press. */
  popped(away: boolean): void {
    this.#history.pushState({ warchest: 'guard' }, '');
    this.#onBack(away);
  }

  /** Really leaves the game: past our entry and the page's own. Does nothing with nowhere to go. */
  exit(): void {
    this.#history.go(-2);
  }
}
