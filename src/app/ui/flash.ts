import { el } from './dom';
import { ms, tokens } from './tokens';

/** A flash's colour: what it says about the moment. */
export type FlashTone = 'plain' | 'good' | 'bad' | 'gold' | 'muted';

export interface FlashOptions {
  /** 'md' (default), 'lg' for a shout, 'xl' for the round's big moment, or a size in px
   * (woodcutting's sizes come from its feel). */
  size?: 'md' | 'lg' | 'xl' | number;
  /** A second, smaller line under it (a callout's "what it unlocks"). */
  sub?: string;
}

/**
 * Floating words over the scene (flash.css): "+4 red cap", "Cabin hit!". Each pops in, holds, and
 * rises away over the kit's flash time; a callout (`callout`) is bigger and stays up longer. The
 * lane is the station's to place (`element`, with its own class); by default a new flash replaces
 * the one up, and `stack` lets them overlap (a chain of hits).
 */
export class Flashes {
  readonly element: HTMLElement;
  readonly #stack: boolean;

  constructor(className: string, options: { stack?: boolean } = {}) {
    this.element = el('div', `ui-flashes ${className}`);
    this.element.setAttribute('aria-live', 'polite');
    this.#stack = options.stack ?? false;
  }

  /** Shows a flash; it takes itself away when it's done. */
  show(text: string, tone: FlashTone = 'plain', options: FlashOptions = {}): HTMLElement {
    return this.#add(text, tone, options, 'ui-flash', tokens.motion.flash);
  }

  /** A callout: a big title (and a line under it) that stays up a while, e.g. a mid-round level up. */
  callout(text: string, tone: FlashTone = 'gold', options: FlashOptions = {}): HTMLElement {
    return this.#add(text, tone, options, 'ui-flash ui-flash-callout', tokens.motion.callout);
  }

  /** Takes every flash away now. */
  clear(): void {
    this.element.replaceChildren();
  }

  #add(
    text: string,
    tone: FlashTone,
    options: FlashOptions,
    className: string,
    time: string,
  ): HTMLElement {
    if (!this.#stack) this.clear();
    const { size = 'md', sub } = options;
    const flash = el('div', `${className} ui-flash-${tone}`);
    if (typeof size === 'number') flash.style.fontSize = `${String(size)}px`;
    else if (size !== 'md') flash.classList.add(`ui-flash-${size}`);
    flash.append(el('div', 'ui-flash-text', text));
    if (sub) flash.append(el('div', 'ui-flash-sub', sub));
    this.element.append(flash);
    // Gone once its animation ends, or by its time if the animation never runs (a hidden tab).
    const remove = () => {
      flash.remove();
    };
    flash.addEventListener('animationend', remove, { once: true });
    window.setTimeout(remove, ms(time) + 100);
    return flash;
  }
}
