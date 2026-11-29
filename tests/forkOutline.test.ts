import { describe, expect, it } from 'vitest';
import { forkOutlineShown, type ForkOutlineState } from '../src/stations/woodcutting';

const overview: ForkOutlineState = {
  phase: 'pick',
  standing: true,
  overview: true,
  cameraDistance: 25,
  reach: 5,
  width: 0.07,
};

describe('the forked trees’ gold outline', () => {
  it('shows on a standing tree while picking or aiming, from the overview', () => {
    expect(forkOutlineShown(overview)).toBe(true);
    expect(forkOutlineShown({ ...overview, phase: 'aim' })).toBe(true);
  });

  it('hides in the chop close-up, while a chain falls, and in a missed try', () => {
    for (const phase of ['chop', 'falling', 'retry', 'cleared', 'crashed'] as const) {
      expect(forkOutlineShown({ ...overview, phase }), phase).toBe(false);
    }
  });

  it('hides off the overview (the close-up or a chase), or with the camera within its reach', () => {
    expect(forkOutlineShown({ ...overview, overview: false })).toBe(false);
    expect(forkOutlineShown({ ...overview, cameraDistance: 4 })).toBe(false);
  });

  it('hides once the tree is down, or with no width', () => {
    expect(forkOutlineShown({ ...overview, standing: false })).toBe(false);
    expect(forkOutlineShown({ ...overview, width: 0 })).toBe(false);
  });
});
