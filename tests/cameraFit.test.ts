import { describe, expect, it } from 'vitest';
import { fitToBand } from '../src/app/cameraFit';
import { loadGameData } from '../src/data';

const view = { zoom: 1, lift: 0, height: 600 };

describe('fitToBand', () => {
  it('centres a subject that fits, without stepping back', () => {
    // 100 px tall at 200–300, in a band 100–400: centre 250 against 250 is already there.
    expect(fitToBand(200, 300, { top: 100, bottom: 400 }, view, 2)).toEqual({ lift: 0, zoom: 1 });
    // Higher than the middle: the view lifts by the gap (a share of the height).
    const fit = fitToBand(300, 400, { top: 100, bottom: 400 }, view, 2);
    expect(fit?.zoom).toBe(1);
    expect(fit?.lift).toBeCloseTo(100 / 600);
  });

  it('steps back to fit a tall subject, but never past the most', () => {
    expect(fitToBand(100, 400, { top: 100, bottom: 250 }, view, 3)?.zoom).toBeCloseTo(2);
    expect(fitToBand(100, 400, { top: 100, bottom: 250 }, view, 1.5)?.zoom).toBe(1.5);
  });

  it('keeps the back of a subject that still will not fit clear of what is above', () => {
    const fit = fitToBand(150, 450, { top: 100, bottom: 250 }, view, 1);
    expect(fit?.lift).toBeCloseTo(50 / 600);
  });

  it('works from where the view is now, so it does not overshoot', () => {
    // Already stepped back 2×, and the subject now fits the band exactly: stay there.
    expect(fitToBand(100, 250, { top: 100, bottom: 250 }, { ...view, zoom: 2 }, 3)?.zoom).toBe(2);
  });

  it('gives up on a band too short to fit anything', () => {
    expect(fitToBand(0, 10, { top: 100, bottom: 130 }, view, 2)).toBeUndefined();
    expect(fitToBand(0, 10, { top: 100, bottom: 130 }, view, 2, 20)).toBeDefined();
  });
});

describe('the brewing frame data', () => {
  it('may step back at least as far as the plain view', () => {
    const { frame } = loadGameData().brewing;
    expect(frame.maxStepBack).toBeGreaterThanOrEqual(1);
    expect(frame.minBand).toBeGreaterThanOrEqual(0);
  });
});
