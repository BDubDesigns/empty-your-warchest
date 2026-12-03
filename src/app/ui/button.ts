import { el } from './dom';

export type ButtonVariant = 'primary' | 'secondary' | 'icon' | 'danger' | 'hold';
export type ButtonSize = 'tag' | 'sm' | 'md' | 'lg';

export interface ButtonOptions {
  /** The look (button.css). Primary by default. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** The main action, at least 160px across. */
  wide?: boolean;
  /** The screen's own classes, for placing it and as test hooks (never for its look). */
  className?: string;
  /**
   * The label is one glyph (− or +): drawn big for the button, as a font's − and + sit small in
   * the line. Give it an `ariaLabel`.
   */
  glyph?: boolean;
  /** The accessible name, when the label is a glyph (↺) or changes. */
  ariaLabel?: string;
  /** On a tap (click, or Enter or Space with focus). */
  onTap?: () => void;
  /** As the finger goes down: e.g. to unlock sound, which a phone allows only in a gesture. */
  onDown?: () => void;
}

/** A kit button (button.css). Change its look with the options, never with the screen's CSS. */
export function uiButton(label: string, options: ButtonOptions = {}): HTMLButtonElement {
  const {
    variant = 'primary',
    size = 'md',
    wide,
    glyph,
    className,
    ariaLabel,
    onTap,
    onDown,
  } = options;
  const classes = ['ui-btn', `ui-btn-${variant}`];
  if (size !== 'md') classes.push(`ui-btn-${size}`);
  if (wide) classes.push('ui-btn-wide');
  if (glyph) classes.push('ui-btn-glyph');
  if (className) classes.push(className);
  const button = el('button', classes.join(' '), label);
  button.type = 'button';
  if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
  if (variant === 'hold') button.dataset.hold = 'empty';
  if (onDown) button.addEventListener('pointerdown', onDown);
  if (onTap) button.addEventListener('click', onTap);
  return button;
}

/**
 * A hold button's fill: 'filling' runs the brass in over `ms`, 'ready' shows it full, 'empty'
 * clears it. Restarting 'filling' starts the fill over.
 */
export function setHold(button: HTMLElement, state: 'empty' | 'filling' | 'ready', ms?: number) {
  if (ms !== undefined) button.style.setProperty('--ui-hold-ms', `${String(ms)}ms`);
  if (state === 'filling' && button.dataset.hold === 'filling') {
    // Re-trigger the animation.
    button.dataset.hold = 'empty';
    button.getBoundingClientRect();
  }
  button.dataset.hold = state;
}
