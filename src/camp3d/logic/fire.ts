// The camp fire's motion, as numbers: only looks, never rules, so it runs on the clock (no RNG):
// how much a flame flickers at a time, and where each ember is in its rise.

/** The golden ratio's fraction: phases spaced by it never line up. */
const SPREAD = 0.618034;

/**
 * A flicker at `t` s, between -1 and 1: three sines at unrelated rates (about `speed` a second),
 * `phase` apart for each flame, so it never visibly repeats.
 */
export function flicker(t: number, speed: number, phase = 0): number {
  const w = t * speed * Math.PI * 2;
  const p = phase * Math.PI * 2;
  return (
    Math.sin(w + p) * 0.5 + Math.sin(w * 1.73 + p * 2.1) * 0.3 + Math.sin(w * 3.11 + p * 3.7) * 0.2
  );
}

/** Ember `index`'s place in its rise at `t` s (0 just lit, 1 gone), each `life` s long. */
export function emberAge(t: number, index: number, life: number): number {
  const age = t / life + index * SPREAD;
  return age - Math.floor(age);
}

/**
 * Where ember `index` is at `t` s, from the fire's middle (m, y up): rising `rise` over its life,
 * drifting out to `spread` round it on a curl of its own.
 */
export function emberAt(
  t: number,
  index: number,
  rules: { rise: number; life: number; spread: number },
): [number, number, number] {
  const age = emberAge(t, index, rules.life);
  const angle = index * SPREAD * Math.PI * 2 + age * 2.4;
  const out = rules.spread * (0.25 + 0.75 * age) * (0.5 + ((index * SPREAD * 7) % 1) * 0.5);
  return [Math.cos(angle) * out, age * rules.rise, Math.sin(angle) * out];
}
