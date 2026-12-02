import { el } from './dom';

/** A bubble (bubble.css): its button, and its icon and count. */
export interface Bubble {
  root: HTMLButtonElement;
  icon: HTMLElement;
  count: HTMLElement;
}

/**
 * A bubble over a thing in the scene (bubble.css): a small round gold button on a short tail that
 * points at it (`aimPost`), an icon and a count, e.g. the camp's 🧺 12 over a building with a pile.
 * It takes its own tap (`onTap`); the scene round it keeps its own. `className` is the screen's own.
 */
export function uiBubble(
  options: { className?: string; ariaLabel?: string; onTap?: () => void; onDown?: () => void } = {},
): Bubble {
  const { className, ariaLabel, onTap, onDown } = options;
  const root = el('button', `ui-bubble${className ? ` ${className}` : ''}`);
  root.type = 'button';
  if (ariaLabel) root.setAttribute('aria-label', ariaLabel);
  const icon = el('span', 'ui-bubble-icon');
  const count = el('span', 'ui-bubble-count');
  root.append(icon, count);
  if (onDown) root.addEventListener('pointerdown', onDown);
  if (onTap) root.addEventListener('click', onTap);
  return { root, icon, count };
}

/** Writes a bubble's icon and count, only where they've changed (it may be set every frame). */
export function setBubble(bubble: Bubble, icon: string, count: string): void {
  if (bubble.icon.textContent !== icon) bubble.icon.textContent = icon;
  if (bubble.count.textContent !== count) bubble.count.textContent = count;
}
