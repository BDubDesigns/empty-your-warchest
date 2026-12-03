import type { Stack } from '../../core';
import { CAMP_GATE, type GameData } from '../../data';
import type { Vec2 } from './camera';

// The castle camp's two views (C1c-2, Brandon, Nov 30 and Dec 2): inside the walls, where the camp's
// buildings are, and past them, where the outside stations are (the tree line, the hunting stand,
// the farm). The gate is the one way between: a tap on it flies the camera out, and Back (or the
// gate again) flies it home. Inside, one bubble on the gate stands for the outside stations' piles.
// Pure, so it's tested without a renderer.

export type CampView = 'inside' | 'outside';

/** The gate's key among the camp's tap boxes and bubbles (no station has it: the data checks). */
export const GATE = CAMP_GATE;

/** The stations past the walls. */
export function outsideStations(data: Pick<GameData, 'camp'>): ReadonlySet<string> {
  return new Set(data.camp.outside.map((spot) => spot.station));
}

/** Whether a station's building is tapped, and its bubble shown, in `view`. */
export function shownIn(view: CampView, station: string, outside: ReadonlySet<string>): boolean {
  return outside.has(station) === (view === 'outside');
}

/** Where a view starts looking, and how far it may pan. */
export function viewRules(
  data: Pick<GameData, 'camp'>,
  view: CampView,
): { start: Vec2; pan: { min: Vec2; max: Vec2 } } {
  const { camera } = data.camp;
  const { start, pan } = view === 'inside' ? camera : camera.outside;
  return { start: [...start], pan: { min: [...pan.min], max: [...pan.max] } };
}

/** The flight's ease: slow off, slow in (smoothstep), `t` from 0 to 1. */
export function flightEase(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped * clamped * (3 - 2 * clamped);
}

/** Where a flight is, `t` of the way (0 to 1): the point it looks at and its zoom. */
export function flightAt(
  from: { target: Vec2; zoom: number },
  to: { target: Vec2; zoom: number },
  t: number,
): { target: Vec2; zoom: number } {
  const k = flightEase(t);
  return {
    target: [
      from.target[0] + (to.target[0] - from.target[0]) * k,
      from.target[1] + (to.target[1] - from.target[1]) * k,
    ],
    zoom: from.zoom + (to.zoom - from.zoom) * k,
  };
}

/** Several piles as one (each item's counts added), in the order their items first come. */
export function mergePiles(piles: readonly (readonly Stack[])[]): Stack[] {
  const merged = new Map<string, number>();
  for (const pile of piles) {
    for (const stack of pile) {
      if (stack.count <= 0) continue;
      merged.set(stack.item, (merged.get(stack.item) ?? 0) + stack.count);
    }
  }
  return [...merged].map(([item, count]) => ({ item, count }));
}
