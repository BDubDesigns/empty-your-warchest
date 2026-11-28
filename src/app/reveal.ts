import type { LeaveAsk } from './leaveGuard';
import { LeaveCard } from './leaveCard';

/**
 * "Show the best" help, shared by every station that has one: a 💡 button, the card that asks
 * first, and the "Best: N …" row with Show me on a result under 3 stars. The station supplies its
 * own best solution and draws its own ghost; the no-XP-no-bonus rule is `afterReveal` (core).
 */
export const REVEAL_WORDING = {
  button: { label: '💡', aria: 'Show the best' },
  /** The card asked before showing the best mid-round. `noun` is the thing shown ("split"). */
  ask: (noun: string, round = 'round'): LeaveAsk => ({
    title: `Show the best ${noun}?`,
    text: `This ${round} won't earn XP or a star bonus.`,
    keep: 'Keep trying first',
    go: 'Show me',
  }),
  /** On a result card for a round that was shown. */
  shown: 'Shown: no XP',
  after: 'Show me',
} as const;

/** The 💡 button, for a station's own controls (style it with `.reveal-button`). */
export function revealButton(onTap: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'reveal-button';
  button.textContent = REVEAL_WORDING.button.label;
  button.setAttribute('aria-label', REVEAL_WORDING.button.aria);
  button.addEventListener('click', onTap);
  return button;
}

/** The ask card, over a station's own screen (built once there). */
export class RevealCard {
  readonly #card: LeaveCard;

  constructor(parent: HTMLElement) {
    this.#card = new LeaveCard(parent);
  }

  /** Asks; `answer(true)` is Show me, `answer(false)` Keep trying. */
  ask(noun: string, round: string | undefined, answer: (show: boolean) => void): void {
    this.#card.show(REVEAL_WORDING.ask(noun, round), (show) => {
      this.#card.hide();
      answer(show);
    });
  }

  hide(): void {
    this.#card.hide();
  }
}

/** A result card's "Best: N …" line with its Show me button (`.reveal-best`). */
export function revealBestRow(
  text: string,
  onShow: () => void,
): { row: HTMLElement; button: HTMLButtonElement } {
  const row = document.createElement('div');
  row.className = 'reveal-best';
  const line = document.createElement('span');
  line.className = 'reveal-best-text';
  line.textContent = text;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'reveal-show';
  button.textContent = REVEAL_WORDING.after;
  button.addEventListener('click', onShow);
  row.append(line, button);
  return { row, button };
}
