import type { LeaveAsk, LeavePrompt } from './leaveGuard';
import { uiButton } from './ui';

/** The leave card ("Leave this round?" and its kin), over whatever screen is up. Built once. */
export class LeaveCard implements LeavePrompt {
  readonly #root: HTMLElement;
  readonly #card: HTMLElement;
  readonly #title: HTMLElement;
  readonly #text: HTMLElement;
  readonly #keep: HTMLButtonElement;
  readonly #go: HTMLButtonElement;
  #answer: ((go: boolean) => void) | undefined;

  constructor(parent: HTMLElement) {
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
      const element = document.createElement(tag);
      element.className = className;
      element.textContent = text;
      return element;
    };
    this.#root = make('div', 'leave-layer');
    this.#root.hidden = true;
    this.#card = make('div', 'leave-card');
    this.#card.setAttribute('role', 'alertdialog');
    this.#title = make('div', 'leave-title');
    this.#text = make('div', 'leave-text');
    const buttons = make('div', 'leave-buttons ui-btn-row');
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
    this.#card.append(this.#title, this.#text, buttons);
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

  hide(): void {
    this.#answer = undefined;
    this.#root.hidden = true;
  }
}
