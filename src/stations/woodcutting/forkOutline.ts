import type { RoundPhase } from './logic/round';

/** What decides whether a forked tree's gold outline shows this frame. */
export interface ForkOutlineState {
  phase: RoundPhase['kind'];
  /** The tree is standing. */
  standing: boolean;
  /** The camera is on (or heading back to) the overview, not the chop close-up or a chase. */
  overview: boolean;
  /** How far the camera is from the tree's stump, and how far the outline reaches from it. */
  cameraDistance: number;
  reach: number;
  /** The outline's width (0 turns it off). */
  width: number;
}

/**
 * Whether a forked tree's gold outline shows: only on a standing tree, while picking or aiming,
 * seen from the overview. It's an inverted hull round the tree, so seen from close up (the chop
 * close-up, a chase, or any camera within its reach) it would fill the screen with gold.
 */
export function forkOutlineShown(state: ForkOutlineState): boolean {
  return (
    state.width > 0 &&
    state.standing &&
    (state.phase === 'pick' || state.phase === 'aim') &&
    state.overview &&
    state.cameraDistance > state.reach
  );
}
