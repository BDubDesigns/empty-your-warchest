import { TapGesture, type TapGestureRules } from '../core';

/** Whether a point is in the bottom-left `size` px square of a box (client px). */
export function inBottomLeft(
  x: number,
  y: number,
  box: { left: number; bottom: number },
  size: number,
): boolean {
  return x >= box.left && x <= box.left + size && y <= box.bottom && y >= box.bottom - size;
}

/**
 * Calls `onGesture` after the data's quick taps in the bottom-left corner of `area`. It listens
 * on the window in the capture phase and stops nothing, so every tap still reaches the game as
 * normal. A tap anywhere else starts the count over. Returns a function that stops listening.
 */
export function watchCornerTaps(
  area: HTMLElement,
  rules: TapGestureRules & { cornerPx: number },
  onGesture: () => void,
): () => void {
  const gesture = new TapGesture(rules);
  const onDown = (event: PointerEvent): void => {
    // A second finger is not a new tap.
    if (!event.isPrimary) return;
    if (!inBottomLeft(event.clientX, event.clientY, area.getBoundingClientRect(), rules.cornerPx)) {
      gesture.reset();
      return;
    }
    if (gesture.tap(event.timeStamp)) onGesture();
  };
  window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
  return () => {
    window.removeEventListener('pointerdown', onDown, { capture: true });
  };
}
