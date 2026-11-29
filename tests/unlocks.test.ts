import { describe, expect, it } from 'vitest';
import {
  fastFallUnlocked,
  forestAt,
  generateClearing,
  logUnlocks,
  unlocksBetween,
  woodcuttingSkill,
} from '../src/stations/woodcutting';
import { data, dataWith, testLogger } from './helpers';

const woodcutting = data.woodcutting;

describe('woodcutting unlocks', () => {
  it('trains the skill of the felling recipe’s station', () => {
    expect(woodcuttingSkill(data)).toBe('woodcutting');
  });

  it('grows the forest as levels unlock it, later unlocks winning', () => {
    expect(forestAt(woodcutting, 1)).toEqual({
      trees: woodcutting.generator.trees,
      // No forked trees before they unlock.
      forkedShare: 0,
      hazards: false,
      forage: false,
    });
    expect(forestAt(woodcutting, 10).trees).toEqual({ min: 16, max: 20 });
    expect(forestAt(woodcutting, 35)).toEqual({
      trees: { min: 16, max: 20 },
      forkedShare: 0.2,
      hazards: true,
      forage: true,
    });
    expect(forestAt(woodcutting, 99).trees).toEqual({ min: 18, max: 22 });
  });

  it('has no forked trees in random clearings before level 15, and the generator’s share from it', () => {
    expect(forestAt(woodcutting, 14).forkedShare).toBe(0);
    expect(forestAt(woodcutting, 15).forkedShare).toBe(woodcutting.generator.forkedShare);
    for (let seed = 1; seed <= 12; seed++) {
      const trees = generateClearing(woodcutting, seed, 14).clearing.trees;
      expect(trees.some((tree) => tree.forks)).toBe(false);
    }
  });

  it('brings the cabin and boulders into random clearings from level 10, none before', () => {
    expect(forestAt(woodcutting, 9).hazards).toBe(false);
    expect(forestAt(woodcutting, 10).hazards).toBe(true);
    for (let seed = 1; seed <= 12; seed++) {
      const below = generateClearing(woodcutting, seed, 9).clearing;
      expect(below.cabin).toBeUndefined();
      expect(below.boulders).toEqual([]);
      const at = generateClearing(woodcutting, seed, 10).clearing;
      expect(at.cabin).toBeDefined();
      expect(at.boulders.length).toBeGreaterThanOrEqual(woodcutting.generator.boulders.count.min);
    }
    expect(
      unlocksBetween(woodcutting, 9, 10).some((unlock) => unlock.text === 'Cabins and boulders'),
    ).toBe(true);
  });

  it('logs each unlock reached', async () => {
    const { logger, sink } = testLogger();
    logUnlocks(logger, woodcutting, 9, 10);
    await logger.flush();
    expect(sink.events.filter((event) => event.type === 'woodcutting.unlock')).toHaveLength(2);
  });

  it('unlocks the fast-fall switch at its level', () => {
    expect(fastFallUnlocked(woodcutting, 19)).toBe(false);
    expect(fastFallUnlocked(woodcutting, 20)).toBe(true);
  });

  it('lists what a level-up unlocks', () => {
    expect(unlocksBetween(woodcutting, 9, 21).map((unlock) => unlock.level)).toEqual([
      10, 10, 15, 20,
    ]);
    expect(unlocksBetween(woodcutting, 10, 10)).toEqual([]);
  });

  it('makes bigger clearings at higher levels, the same for the same seed and level', () => {
    const counts = (level: number) =>
      Array.from({ length: 12 }, (_, seed) => generateClearing(woodcutting, seed + 1, level))
        .map((plan) => plan.clearing.trees.length)
        .reduce((sum, count) => sum + count, 0);
    expect(counts(40)).toBeGreaterThan(counts(1));
    expect(generateClearing(woodcutting, 5, 40)).toEqual(generateClearing(woodcutting, 5, 40));
  });

  it('rejects unlocks out of level order', () => {
    expect(() =>
      dataWith((raw) => {
        raw.woodcutting.unlocks = [...raw.woodcutting.unlocks].reverse();
      }),
    ).toThrow(/level order/);
  });
});
