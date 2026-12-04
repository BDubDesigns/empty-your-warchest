// The cauldron's brew in motion, as numbers: only looks, never rules, so it runs on the clock (no
// RNG), like the fire's embers: where each bubble swells and pops, and where each puff of steam is
// in its rise.

import { emberAge } from './fire';

/** The golden ratio's fraction: places spaced by it never line up. */
const SPREAD = 0.618034;

/** A share of `t` along a life `life` s long, `index` apart: 0 just born, 1 gone. */
const ageOf = emberAge;

/**
 * Bubble `index` at `t` s: where on the surface (x, z, m from its middle, inside `reach` of the
 * `radius`) and how big (0 to `size` m across). It swells, then pops: gone in the last tenth of its
 * life. Each life it comes up somewhere else.
 */
export function bubbleAt(
  t: number,
  index: number,
  rules: { size: number; life: number; reach: number },
  radius: number,
): [number, number, number] {
  const age = ageOf(t, index, rules.life);
  // Which life this is: a new place each time it comes up.
  const round = Math.floor(t / rules.life + index * SPREAD);
  const seed = index * 7.13 + round * 3.71;
  const angle = ((seed * SPREAD) % 1) * Math.PI * 2;
  // The square root spreads them evenly over the disc, not bunched in the middle.
  const out = Math.sqrt((seed * SPREAD * 5.3) % 1) * radius * rules.reach;
  const size = age > 0.9 ? 0 : rules.size * Math.sqrt(age / 0.9);
  return [Math.cos(angle) * out, Math.sin(angle) * out, size];
}

/**
 * Steam puff `index` at `t` s, from the surface's middle (m, y up): rising `rise` over its life,
 * drifting `spread` out, growing to `size` m across; `fade` (0 to 1) fades it in, then out.
 */
export function steamAt(
  t: number,
  index: number,
  rules: { rise: number; life: number; spread: number; size: number },
): { at: [number, number, number]; size: number; fade: number } {
  const age = ageOf(t, index, rules.life);
  const angle = index * SPREAD * Math.PI * 2 + age * 1.2;
  const out = rules.spread * age;
  return {
    at: [Math.cos(angle) * out, age * rules.rise, Math.sin(angle) * out],
    size: rules.size * (0.35 + 0.65 * age),
    fade: Math.sin(Math.PI * age),
  };
}
