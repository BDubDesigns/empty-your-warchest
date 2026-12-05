import type { Camp } from '../../data';

// A building assembling piece by piece (C2a, Brandon's idea; reused by C2b's walls and C2c's new
// buildings): when each piece starts, where it is as it comes, and when it lands. Pure, so it's
// tested without a renderer; the view (src/camp3d/view/assembly.ts) moves the pieces by it.

/**
 * How a piece comes: `rise` up out of the ground (walls, posts), `drop` from above (a roof, the
 * props), or `appear` all at once as the piece before it lands (the dark inside behind a house's
 * windows, which would show as a black box if it moved).
 */
export type StepKind = 'rise' | 'drop' | 'appear';

type Build = Camp['build'];

/**
 * When each piece starts (s from the build's start): the moving ones `build.delay` in, spread so
 * the last starts `build.seconds - build.piece` after the first; an `appear` one as the piece
 * before it lands.
 */
export function assemblyStarts(kinds: readonly StepKind[], build: Build): number[] {
  const moving = kinds.filter((kind) => kind !== 'appear').length;
  const gap = moving > 1 ? Math.max(build.seconds - build.piece, 0) / (moving - 1) : 0;
  const starts: number[] = [];
  let slot = 0;
  kinds.forEach((kind, index) => {
    if (kind === 'appear') {
      const before = starts[index - 1];
      starts.push(before === undefined ? build.delay : before + build.piece);
      return;
    }
    starts.push(build.delay + gap * slot);
    slot++;
  });
  return starts;
}

/** When the last piece is down, and the beat after it: the whole build (s). */
export function assemblyEnd(kinds: readonly StepKind[], build: Build): number {
  const starts = assemblyStarts(kinds, build);
  const last = Math.max(
    build.delay,
    ...starts.map((start, index) => start + (kinds[index] === 'appear' ? 0 : build.piece)),
  );
  return last + build.hold;
}

/** The share of a drop's time spent falling; the rest is its little hop as it lands. */
const FALL = 0.75;

/**
 * Where a piece is `since` s after it starts: whether it shows yet, how far it is from its place
 * as a share of its way (a drop's 1 is `build.drop` up, a rise's -1 its own height down; 0 in
 * place), and whether it has landed (a drop when it first touches, a rise when it's up).
 */
export function stepPose(
  kind: StepKind,
  since: number,
  build: Build,
): { shown: boolean; offset: number; landed: boolean } {
  if (since < 0)
    return { shown: false, offset: kind === 'rise' ? -1 : kind === 'drop' ? 1 : 0, landed: false };
  if (kind === 'appear') return { shown: true, offset: 0, landed: true };
  const t = Math.min(since / build.piece, 1);
  if (kind === 'drop') {
    if (t < FALL) {
      const fall = t / FALL;
      return { shown: true, offset: 1 - fall * fall, landed: false };
    }
    // A hop of `bounce` of its fall's way back up, and down again.
    const hop = t >= 1 ? 0 : build.bounce * Math.sin((Math.PI * (t - FALL)) / (1 - FALL));
    return { shown: true, offset: hop, landed: true };
  }
  // Rising, eased out past its place by `bounce` and back (an ease-out-back).
  const s = build.bounce * 10;
  const u = t - 1;
  const eased = 1 + (s + 1) * u * u * u + s * u * u;
  return { shown: true, offset: t >= 1 ? 0 : eased - 1, landed: t >= 1 };
}
