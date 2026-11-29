import { el } from './dom';

export interface ChipOptions {
  /** The screen's own classes, for test hooks and what's unique inside it (never its look). */
  className?: string;
  /** 'radio' for one pick out of a tray (use aria-checked), or a plain button (aria-pressed). */
  role?: 'radio';
  /** 'sm' for a one-line word chip. */
  size?: 'sm';
  ariaLabel?: string;
  onTap?: () => void;
  onDown?: () => void;
}

/** A kit chip (chip.css): a parchment card for a tray. Fill it with its icon and label. */
export function uiChip(options: ChipOptions = {}): HTMLButtonElement {
  const { className, role, size, ariaLabel, onTap, onDown } = options;
  const classes = ['ui-chip'];
  if (size) classes.push(`ui-chip-${size}`);
  if (className) classes.push(className);
  const chip = el('button', classes.join(' '));
  chip.type = 'button';
  if (role) chip.setAttribute('role', role);
  if (ariaLabel) chip.setAttribute('aria-label', ariaLabel);
  if (onDown) chip.addEventListener('pointerdown', onDown);
  if (onTap) chip.addEventListener('click', onTap);
  return chip;
}

/** Marks a chip picked (or not): aria-checked for a radio, aria-pressed otherwise. */
export function setChipOn(chip: HTMLElement, on: boolean): void {
  chip.setAttribute(
    chip.getAttribute('role') === 'radio' ? 'aria-checked' : 'aria-pressed',
    String(on),
  );
}

/** A count badge for a chip's corner. */
export function chipCount(count: number | string): HTMLElement {
  return el('span', 'ui-chip-count', String(count));
}
