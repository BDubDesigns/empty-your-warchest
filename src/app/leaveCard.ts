import type { LeaveAsk, LeavePrompt } from './leaveGuard';
import { el, uiButton, uiCard } from './ui';

/** The leave card ("Leave this round?" and its kin), over whatever screen is up. Built once. */
export class LeaveCard implements LeavePrompt {
  readonly #root: HTMLElement;
  readonly #card: HTMLElement;
  readonly #title: HTMLElement;
  readonly #text: HTMLElement;
  readonly #keep: HTMLButtonElement;
  readonly #go: HTMLButtonElement;
  #answer: ((go: boolean) => void) | undefined;

  /** `className` is the card's own (e.g. a station's hook for its own ask), never its look. */
  constructor(parent: HTMLElement, className = '') {
    this.#root = el('div', 'leave-layer ui-card-layer');
    this.#root.hidden = true;
    const card = uiCard(`leave-card${className ? ` ${className}` : ''}`, {
      hook: 'leave',
      place: 'plain',
      stars: false,
    });
    this.#card = card.root;
    this.#card.setAttribute('role', 'alertdialog');
    this.#title = card.title;
    this.#text = card.text;
    const buttons = card.buttons;
    this.#keep = uiButton('', {
      className: 'leave-button',
      onTap: () => this.#answer?.(false),
    });
    this.#go = uiButton('', {
      variant: 'secondary',
      className: 'leave-button leave-secondary',
      onTap: () => this.#answer?.(true),
    });
    buttons.append(this.#keep, this.#go);
    this.#root.append(this.#card);
    this.#root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.#answer?.(false);
    });
    parent.append(this.#root);
  }

  show(ask: LeaveAsk, answer: (go: boolean) => void): void {
    this.#answer = answer;
    this.#card.setAttribute('aria-label', ask.title);
    this.#title.textContent = ask.title;
    this.#text.textContent = ask.text;
    this.#keep.textContent = ask.keep;
    this.#go.textContent = ask.go;
    this.#root.hidden = false;
    this.#keep.focus();
  }

  /** Whether it's up. */
  get showing(): boolean {
    return !this.#root.hidden;
  }

  hide(): void {
    this.#answer = undefined;
    this.#root.hidden = true;
  }
}
