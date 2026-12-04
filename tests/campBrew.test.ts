import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { bubbleAt, steamAt } from '../src/camp3d/logic/brew';

const data = loadGameData();
const brew = data.camp.brew;

describe("the camp cauldron's brew", () => {
  it('sits in the pot, under its rim', () => {
    const building = data.camp.buildings.find((one) => one.id === 'cauldron_fire');
    const pot = building?.props.find((piece) => piece.node === 'Cauldron');
    const brewIn = building?.brew;
    if (!pot || !brewIn) throw new Error('The cauldron has no pot or brew');
    // The kit's cauldron is 0.81 m tall and 0.44 m inside near the top.
    const scale = pot.scale;
    const rim = pot.at[1] + 0.81 * scale;
    expect(brewIn.at[1]).toBeLessThan(rim);
    expect(brewIn.at[1]).toBeGreaterThan(rim - 0.25);
    expect(brewIn.radius).toBeLessThanOrEqual(0.44 * scale);
  });

  it('keeps every bubble on the surface, and pops it before it comes up again', () => {
    const radius = 0.62;
    for (let index = 0; index < brew.bubbles.count; index++) {
      let popped = false;
      for (let t = 0; t < 10; t += 0.05) {
        const [x, z, size] = bubbleAt(t, index, brew.bubbles, radius);
        expect(Math.hypot(x, z) + size / 2).toBeLessThanOrEqual(radius);
        expect(size).toBeGreaterThanOrEqual(0);
        expect(size).toBeLessThanOrEqual(brew.bubbles.size);
        if (size === 0) popped = true;
      }
      expect(popped).toBe(true);
    }
  });

  it('lets the steam rise and fade in and out', () => {
    for (let index = 0; index < brew.steam.count; index++) {
      for (let t = 0; t < 10; t += 0.1) {
        const puff = steamAt(t, index, brew.steam);
        expect(puff.at[1]).toBeGreaterThanOrEqual(0);
        expect(puff.at[1]).toBeLessThanOrEqual(brew.steam.rise);
        expect(puff.fade).toBeGreaterThanOrEqual(0);
        expect(puff.fade).toBeLessThanOrEqual(1);
      }
    }
    expect(brew.steam.low).toBeLessThanOrEqual(brew.steam.count);
  });
});
