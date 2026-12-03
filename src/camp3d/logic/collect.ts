import { splitDeposit } from '../../app/warchestPour';
import type { Stack } from '../../core';
import type { GameData } from '../../data';

// Collecting a station's pile in the castle camp (C1c), as rules the view draws: which pieces the
// heap by a building shows and where they sit, which pieces fly when it's collected and when, the
// arc each flies along into the chest, and how open the building's roof is meanwhile. Pure, so
// it's tested without a renderer.

type Collect = GameData['camp']['collect'];
export type Vec3 = [number, number, number];

/**
 * The items the heap by a building shows, one per piece: a piece for every `per` items of each
 * stack (a part counts), the stacks taking turns so a mixed pile shows each, `max` at most.
 */
export function heapPieces(pile: readonly Stack[], heap: Collect['heap']): string[] {
  const left = pile
    .filter((stack) => stack.count > 0)
    .map((stack) => ({ item: stack.item, pieces: Math.ceil(stack.count / heap.per) }));
  const pieces: string[] = [];
  while (pieces.length < heap.max && left.some((stack) => stack.pieces > 0)) {
    for (const stack of left) {
      if (stack.pieces <= 0 || pieces.length >= heap.max) continue;
      pieces.push(stack.item);
      stack.pieces -= 1;
    }
  }
  return pieces;
}

/**
 * Where each of `count` pieces sits in a heap (x, y, z from the heap's spot), as a woodpile: lying
 * along x, `row` side by side across z at the bottom, each row above one fewer and sitting in the
 * gaps of the one below, then a new pile on top once a pile's full. `size` is a piece's (length,
 * height, width).
 */
export function heapSlots(
  count: number,
  heap: Pick<Collect['heap'], 'row' | 'gap'>,
  size: readonly [number, number, number],
): Vec3[] {
  const across = size[2] + heap.gap;
  const up = size[1] + heap.gap * 0.5;
  const slots: Vec3[] = [];
  let level = 0;
  while (slots.length < count) {
    for (let row = 0; row < heap.row && slots.length < count; row++) {
      const wide = heap.row - row;
      for (let index = 0; index < wide && slots.length < count; index++) {
        slots.push([0, size[1] / 2 + (level + row) * up, (index - (wide - 1) / 2) * across]);
      }
    }
    level += heap.row;
  }
  return slots;
}

/** One piece of a pour: the item it shows, the items it carries, and when it leaves (s). */
export interface PourPiece {
  item: string;
  share: number;
  delay: number;
}

/**
 * The pieces a collected pile pours as, starting `start` s in: at most the workers' `maxPieces`
 * for each stack, `staggerSeconds` apart, one stack after another. Each piece carries a whole
 * share and a stack's shares add up to it exactly.
 */
export function pourPieces(
  items: readonly Stack[],
  pour: Pick<GameData['workers']['pour'], 'maxPieces' | 'staggerSeconds'>,
  start = 0,
): PourPiece[] {
  const pieces: PourPiece[] = [];
  let delay = start;
  for (const stack of items) {
    const split = splitDeposit(stack.count, 1, pour.maxPieces, pour.staggerSeconds);
    for (const piece of split) {
      pieces.push({ item: stack.item, share: piece.share, delay: delay + piece.delay });
    }
    delay += split.length * pour.staggerSeconds;
  }
  return pieces;
}

/** How long a piece takes to fly `distance` m (s). */
export function flightSeconds(flight: Collect['flight'], distance: number): number {
  return flight.seconds + flight.perMetre * distance;
}

/**
 * Where a piece is `t` (0 to 1) of the way along its arc from `from` to `to`: up over the middle,
 * `flight.arc` of the way it goes (at least `flight.minArc` m) above the higher end, eased in so it
 * falls into the chest.
 */
export function arcPoint(
  flight: Pick<Collect['flight'], 'arc' | 'minArc'>,
  from: Readonly<Vec3>,
  to: Readonly<Vec3>,
  t: number,
): Vec3 {
  const distance = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const top = Math.max(from[1], to[1]) + Math.max(flight.minArc, distance * flight.arc);
  const control: Vec3 = [(from[0] + to[0]) / 2, top, (from[2] + to[2]) / 2];
  // A sine ease in: slow off the roof, quick into the chest, as the 2D pour.
  const k = 1 - Math.cos((Math.min(Math.max(t, 0), 1) * Math.PI) / 2);
  const u = 1 - k;
  return [0, 1, 2].map(
    (axis) =>
      u * u * (from[axis] ?? 0) + 2 * u * k * (control[axis] ?? 0) + k * k * (to[axis] ?? 0),
  ) as Vec3;
}

/**
 * How open a roof (or the chest's lid) is, 0 shut to 1 open, `t` s after a pour started: opening
 * over `seconds`, open until `closeAt` s (its last piece leaves, or lands), then shutting over
 * `seconds`. Eased both ways.
 */
export function openness(t: number, closeAt: number, seconds: number): number {
  const ease = (x: number) => {
    const k = Math.min(Math.max(x, 0), 1);
    return k * k * (3 - 2 * k);
  };
  if (t < closeAt) return ease(t / seconds);
  return Math.min(ease(closeAt / seconds), ease(1 - (t - closeAt) / seconds));
}

/** How far a bump (a piece landing `since` s ago) knocks the chest's lid up (m): up and down. */
export function bump(chest: Pick<Collect['chest'], 'bump' | 'bumpSeconds'>, since: number): number {
  if (since < 0 || since >= chest.bumpSeconds) return 0;
  return chest.bump * Math.sin((since / chest.bumpSeconds) * Math.PI);
}
