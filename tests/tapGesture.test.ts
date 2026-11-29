import { describe, expect, it } from 'vitest';
import { TapGesture } from '../src/core';
import { inBottomLeft } from '../src/debug/cornerTaps';
import { loadGameData } from '../src/data';

const rules = { taps: 5, windowMs: 1000 };

describe('TapGesture', () => {
  it('completes on the last of the taps, then starts over', () => {
    const gesture = new TapGesture(rules);
    const done = [0, 100, 200, 300, 400].map((time) => gesture.tap(time));
    expect(done).toEqual([false, false, false, false, true]);
    expect(gesture.tap(500)).toBe(false);
  });

  it('needs every tap inside the window', () => {
    const gesture = new TapGesture(rules);
    for (const time of [0, 300, 600, 900]) gesture.tap(time);
    // The first has aged out by now, so this is only the fourth in the window.
    expect(gesture.tap(1200)).toBe(false);
    expect(gesture.tap(1300)).toBe(true);
  });

  it('starts over when something else is tapped', () => {
    const gesture = new TapGesture(rules);
    for (const time of [0, 100, 200, 300]) gesture.tap(time);
    gesture.reset();
    expect(gesture.tap(400)).toBe(false);
  });
});

describe('inBottomLeft', () => {
  const box = { left: 0, bottom: 640 };
  it('counts only the corner square', () => {
    expect(inBottomLeft(10, 630, box, 72)).toBe(true);
    expect(inBottomLeft(72, 568, box, 72)).toBe(true);
    expect(inBottomLeft(73, 630, box, 72)).toBe(false);
    expect(inBottomLeft(10, 567, box, 72)).toBe(false);
    expect(inBottomLeft(300, 100, box, 72)).toBe(false);
  });

  it('follows a box that is not at the screen’s edge', () => {
    expect(inBottomLeft(60, 500, { left: 50, bottom: 520 }, 72)).toBe(true);
    expect(inBottomLeft(10, 500, { left: 50, bottom: 520 }, 72)).toBe(false);
  });
});

describe('the gesture data', () => {
  it('asks for a few taps, in a window and corner that can be hit', () => {
    const { taps, windowMs, cornerPx } = loadGameData().tuning.debugGesture;
    expect(taps).toBeGreaterThanOrEqual(3);
    expect(windowMs).toBeGreaterThan(taps * 100);
    expect(cornerPx).toBeGreaterThanOrEqual(44);
  });
});
