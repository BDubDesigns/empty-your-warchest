import type * as THREE from 'three';

/** The free band of a 3D screen, in px from its top: between what's over the scene and what's under it. */
export interface Band {
  top: number;
  bottom: number;
  /** When it was measured (performance.now()), to re-measure now and then. */
  at: number;
}

/** A camera nudge: how far the picture is lifted (a share of the screen's height) and how far back it sits. */
export interface ViewFit {
  lift: number;
  zoom: number;
}

/** The free band under `above` and over `below` (either may be missing or hidden), `gap` px clear of each. */
export function measureBand(
  screen: HTMLElement,
  above: HTMLElement | undefined,
  below: HTMLElement | undefined,
  gap: number,
): Band {
  const box = screen.getBoundingClientRect();
  const shown = (element: HTMLElement | undefined) => (element?.offsetParent ? element : undefined);
  const over = shown(above);
  const under = shown(below);
  return {
    top: (over ? over.getBoundingClientRect().bottom - box.top : 0) + gap,
    bottom: (under ? under.getBoundingClientRect().top - box.top : box.height) - gap,
    at: performance.now(),
  };
}

/** Where a world point is on screen, in px down from the top. */
export function screenY(camera: THREE.Camera, point: THREE.Vector3, height: number): number {
  camera.updateMatrixWorld();
  return ((1 - point.clone().project(camera).y) / 2) * height;
}

/**
 * How to nudge a view so a subject, from `back` to `front` (px down the screen), sits in the free
 * band: centred in it, or stepped back (up to `maxZoom` times as far, never in past the plain
 * view) if it's too tall. If it still can't fit, its back is kept clear of what's over the scene.
 * `zoom` and `lift` are where the view is now; the answer is where it should head, worked out from
 * there so it doesn't overshoot. A band under `minRoom` px (40 unless said) is no room to fit anything: undefined.
 */
export function fitToBand(
  back: number,
  front: number,
  band: Pick<Band, 'top' | 'bottom'>,
  view: ViewFit & { height: number },
  maxZoom: number,
  minRoom = 40,
): ViewFit | undefined {
  const { top, bottom } = band;
  if (bottom - top < minRoom) return undefined;
  const span = front - back;
  const room = bottom - top;
  const zoom = Math.min(Math.max(view.zoom * (span / room), 1), maxZoom);
  // Lifting the view moves the picture up by lift × height.
  const off = span <= room ? (back + front) / 2 - (top + bottom) / 2 : back - top;
  return { lift: view.lift + off / view.height, zoom };
}
