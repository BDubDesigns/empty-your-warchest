import { describe, expect, it } from 'vitest';
import {
  Game,
  ManualClock,
  MemoryStore,
  SaveStore,
  WorkClock,
  canRewater,
  growMinutes,
  growSpeed,
  growth,
  harvestOf,
  isRipe,
  newGameState,
  nextRipe,
  plotCount,
  roundStars,
  seedsPerHole,
  seedsToPlant,
  stageOf,
  type GameState,
  type LogEvent,
  type Planting,
} from '../src/core';
import { parseGameData, type Farming } from '../src/data';
import {
  Cover,
  Dig,
  MoistureGrid,
  PlotRound,
  RewaterRound,
  Sweep,
  kernelAt,
  type PlotRoundResult,
} from '../src/stations/farming';
import { plotLayout, plotsCrossed } from '../src/stations/farming/logic/layout';
import { data, editableRawData, testLogger } from './helpers';

const MINUTE = 60_000;
const rules: Farming = data.farming;
const feel = rules.feel;
const woad = rules.crops.find((crop) => crop.id === 'woad');
const sunflower = rules.crops.find((crop) => crop.id === 'sunflower');
if (!woad || !sunflower) throw new Error('No woad or sunflower in the data');

/** A new game with `items` in the warchest and the farm at `level`. */
function newGame(items: Record<string, number> = {}, level = 1, now = 0) {
  const state: GameState = newGameState(data, now);
  state.inventory = Object.entries(items).map(([item, count]) => ({ item, count }));
  const { logger, sink } = recorder();
  const game = new Game(data, state, logger);
  if (level > 1) game.setLevel('farming', level);
  return { game, logger, sink };
}

/** A logger, and every event it logs as it's logged (the sink stores them in the background). */
function recorder() {
  const { logger } = testLogger();
  const sink: LogEvent[] = [];
  logger.onLog((event) => sink.push(event));
  return { logger, sink };
}

const events = (sink: readonly LogEvent[], type: string) =>
  sink.filter((event) => event.type === type);

/** A round at plot 0 of woad with `seeds`, its result recorded when it ends. */
function round(seeds = 1, seed: string | number = 'test') {
  const { logger, sink } = recorder();
  const results: PlotRoundResult[] = [];
  const play = new PlotRound(rules, feel, { plot: 0, crop: woad as never, seeds }, seed, {
    logger,
    level: 1,
    record: (result) => results.push(result),
  });
  return { play, sink, results };
}

/** Holds the finger down with the current tool until `until(size)`, in small steps. */
function digWhile(play: PlotRound, until: (size: number) => boolean) {
  play.hold(true);
  for (let step = 0; step < 20_000 && !until(play.dig.size); step++) play.tick(1 / 120);
  play.hold(false);
}

/** Digs to the middle of the band: the shovel most of the way, the spade to finish. */
function digToBand(play: PlotRound) {
  const { dig } = play;
  digWhile(play, (size) => size >= dig.low - 0.02);
  play.setTool('spade');
  digWhile(play, (size) => size >= dig.target);
}

/** Pushes every heap in from the rim to the middle, until it's covered. */
function coverAll(play: PlotRound) {
  const cover = play.cover;
  if (!cover) throw new Error('Not covering');
  const covering = () => play.phase === 'cover';
  for (let pass = 0; pass < 10 && covering(); pass++) {
    for (let heap = 0; heap < cover.heaps.length && covering(); heap++) {
      const angle = cover.angleOf(heap);
      const out = cover.hole * 2;
      play.push(
        { x: Math.cos(angle) * out, z: Math.sin(angle) * out },
        { x: Math.cos(angle) * cover.hole * 0.2, z: Math.sin(angle) * cover.hole * 0.2 },
      );
    }
  }
}

/**
 * Sweeps the can over a mound of `radius` in rows `gap` m apart at `speed` m/s (back and forth,
 * the can pouring all the way): an even, careful watering.
 */
function sweepRows(
  aim: (spout: { x: number; z: number } | undefined, pouring: boolean) => void,
  tick: (dt: number) => void,
  radius: number,
  speed: number,
  gap: number,
) {
  const dt = 1 / 120;
  let direction = 1;
  for (let z = -radius + gap / 2; z <= radius; z += gap) {
    const half = Math.sqrt(Math.max(radius * radius - z * z, 0));
    for (let x = -half; x <= half; x += speed * dt) {
      aim({ x: x * direction, z }, true);
      tick(dt);
    }
    direction = -direction;
  }
  aim(undefined, false);
  tick(dt);
}

describe('plots and seeds', () => {
  it('opens 4 plots at level 1, more with Farming level', () => {
    expect(plotCount(rules, 1)).toBe(4);
    expect(plotCount(rules, 9)).toBe(4);
    expect(plotCount(rules, 10)).toBe(6);
    expect(plotCount(rules, 99)).toBe(8);
    const { game } = newGame({}, 10);
    expect(game.plots).toBe(6);
  });

  it('puts 1 seed in a hole at 1, 2 at 5, 3 at 10, 4 at 20 and 5 at 30, capped by the seeds had', () => {
    expect([1, 4, 5, 9, 10, 19, 20, 29, 30, 99].map((level) => seedsPerHole(rules, level))).toEqual(
      [1, 1, 2, 2, 3, 3, 4, 4, 5, 5],
    );
    expect(seedsToPlant(rules, 30, 3)).toBe(3);
    expect(seedsToPlant(rules, 30, 9)).toBe(5);
    expect(seedsToPlant(rules, 10, 0)).toBe(0);
    const { game } = newGame({ woad_seed: 7 }, 20);
    expect(game.seedsFor('woad')).toBe(4);
  });

  it('gives a starter pack of seeds once, when a crop opens', () => {
    const { game, sink } = newGame();
    expect(game.starterSeeds()).toEqual([
      { item: 'woad_seed', count: woad.starter },
      { item: 'sunflower_seed', count: sunflower.starter },
    ]);
    expect(game.starterSeeds()).toEqual([]);
    expect(events(sink, 'farming.starter')).toHaveLength(2);
  });

  it('plants an empty open plot with as many seeds as a hole takes, and logs it', () => {
    const { game, sink } = newGame({ woad_seed: 5, sunflower_seed: 1 }, 10);
    expect(game.plant(0, 'woad', 0, { stars: 3, by: 'player' })).toMatchObject({ seeds: 3 });
    expect(game.inventory.count('woad_seed')).toBe(2);
    // Fewer seeds left than a hole takes: all of them.
    expect(game.plant(1, 'woad', 0, { stars: 1, by: 'player' })?.seeds).toBe(2);
    // Taken, out of seeds, or not open yet.
    expect(game.plant(0, 'sunflower', 0, { stars: 1, by: 'player' })).toBeUndefined();
    expect(game.plant(2, 'woad', 0, { stars: 1, by: 'player' })).toBeUndefined();
    expect(game.plant(6, 'sunflower', 0, { stars: 1, by: 'player' })).toBeUndefined();
    expect(events(sink, 'farming.plant')[0]?.data).toEqual({
      plot: 0,
      crop: 'woad',
      at: 0,
      seeds: 3,
      stars: 3,
      by: 'player',
      growMinutes: Math.round((woad.growMinutes / rules.growSpeed.three) * 100) / 100,
      seedsLeft: 2,
    });
  });

  it('skips: plants straight away at 1 star with the most seeds, and logs the skip', () => {
    const { game, sink } = newGame({ sunflower_seed: 9 }, 5);
    const planting = game.skip(2, 'sunflower', 4);
    expect(planting).toEqual({
      crop: 'sunflower',
      plantedAt: 4,
      seeds: 2,
      stars: rules.worker.stars,
      by: 'skip',
    });
    expect(game.inventory.count('sunflower_seed')).toBe(7);
    expect(events(sink, 'farming.skip')[0]?.data).toEqual({
      plot: 2,
      crop: 'sunflower',
      seeds: 2,
    });
  });

  it('finds the plots a swipe crosses, in order, even a fast one', () => {
    const { spots } = plotLayout(rules.looks, 4);
    const [first, second, , fourth] = spots;
    if (!first || !second || !fourth) throw new Error('No plots');
    expect(plotsCrossed(spots, rules.looks.plotSize, first, second)).toEqual([0, 1]);
    expect(plotsCrossed(spots, rules.looks.plotSize, first, fourth)).toEqual([0, 3]);
    expect(plotsCrossed(spots, rules.looks.plotSize, { x: 50, z: 50 }, { x: 51, z: 50 })).toEqual(
      [],
    );
  });
});

describe('digging', () => {
  const target = 0.26;

  it('digs at a steady clip while held: the shovel fast, the spade slow', () => {
    const dig = new Dig(rules.dig, feel, target);
    dig.tick(1);
    expect(dig.size).toBe(0);
    dig.hold(true);
    dig.tick(1);
    expect(dig.size).toBeCloseTo(feel.shovelRate);
    dig.setTool('spade');
    dig.tick(1);
    expect(dig.size).toBeCloseTo(feel.shovelRate + feel.spadeRate);
    expect(feel.spadeRate).toBeLessThan(feel.shovelRate / 2);
    dig.hold(false);
    dig.tick(1);
    expect(dig.size).toBeCloseTo(feel.shovelRate + feel.spadeRate);
    // Two holds: the shovel's, and the spade's after the switch.
    expect(dig.holds.map((hold) => hold.tool)).toEqual(['shovel', 'spade']);
    expect(dig.switches).toBe(1);
  });

  it('reads the hole against its ring: under, in the band, or dug past it', () => {
    const states: string[] = [];
    const dig = new Dig(rules.dig, feel, target, (event) => {
      if (event.type === 'state') states.push(event.state);
    });
    expect(dig.low).toBeCloseTo(target - rules.dig.band);
    expect(dig.high).toBeCloseTo(target + rules.dig.band);
    dig.hold(true);
    for (let step = 0; step < 2000 && dig.size < dig.high + 0.01; step++) dig.tick(1 / 60);
    expect(states).toEqual(['band', 'over']);
    expect(dig.state).toBe('over');
  });

  it('can only be dug so far, and the seeds go in from part of the target', () => {
    const dig = new Dig(rules.dig, feel, target);
    expect(dig.canPlant).toBe(false);
    dig.hold(true);
    dig.tick((target * rules.dig.minToPlant) / feel.shovelRate + 0.01);
    expect(dig.canPlant).toBe(true);
    dig.tick(60);
    expect(dig.size).toBe(rules.dig.most);
  });

  it('kicks dirt back with the boot to a little under the right size, never further', () => {
    const kicks: number[] = [];
    let floor = 0;
    const dig = new Dig(rules.dig, feel, target, (event) => {
      if (event.type === 'kick') kicks.push(event.size);
      if (event.type === 'floor') floor++;
    });
    dig.hold(true);
    dig.tick(0.45 / feel.shovelRate);
    expect(dig.state).toBe('over');
    dig.setTool('boot');
    dig.tick(30);
    expect(dig.size).toBeCloseTo(target - rules.dig.kickUnder);
    expect(dig.size).toBeLessThan(dig.low);
    expect(dig.state).toBe('under');
    expect(kicks.length).toBeGreaterThan(0);
    expect(floor).toBeGreaterThan(0);
    // A bit has to be dug out again: the spade takes it back into the band.
    dig.setTool('spade');
    dig.tick((rules.dig.kickUnder - rules.dig.band / 2) / feel.spadeRate);
    expect(dig.state).toBe('band');
    // At the floor, the boot does nothing.
    const small = new Dig(rules.dig, feel, target);
    small.setTool('boot');
    small.hold(true);
    small.tick(5);
    expect(small.size).toBe(0);
  });
});

describe('a round at a plot', () => {
  it('picks the hole size from the seed: the same seed, the same ring', () => {
    const a = round(1, 'plot:0@12').play;
    const b = round(1, 'plot:0@12').play;
    const c = round(1, 'plot:0@13').play;
    expect(a.dig.target).toBe(b.dig.target);
    expect(a.dig.target).not.toBe(c.dig.target);
    for (const play of [a, b, c]) {
      expect(play.dig.target).toBeGreaterThanOrEqual(rules.dig.target.min);
      expect(play.dig.target).toBeLessThanOrEqual(rules.dig.target.max);
    }
  });

  it('digs, sows, covers and waters, in that order, for 3 stars, and logs each step', () => {
    const { play, sink, results } = round(3);
    expect(play.finishDig()).toBe(false);
    digToBand(play);
    expect(play.dropSeed()).toBe(false);
    expect(play.finishDig()).toBe(true);
    expect(play.phase).toBe('sow');
    play.dropSeed();
    play.dropSeed();
    expect(play.phase).toBe('sow');
    play.dropSeed();
    expect(play.phase).toBe('cover');
    // Covering is needed to finish: no watering yet.
    expect(play.finishWater()).toBe(false);
    coverAll(play);
    expect(play.phase).toBe('water');
    const sweep = play.sweep;
    if (!sweep) throw new Error('No sweep');
    expect(play.finishWater()).toBe(false);
    sweepRows(
      (spout, on) => {
        play.aim(spout, on);
      },
      (dt) => {
        play.tick(dt);
      },
      play.moundRadius,
      0.8,
      sweep.grid.cell * 2,
    );
    expect(play.finishWater()).toBe(true);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ seeds: 3, stars: 3, reason: 'done' });
    expect(results[0]?.water?.good).toBe(true);
    for (const type of [
      'farming.roundStart',
      'farming.dig',
      'farming.tool',
      'farming.hole',
      'farming.sow',
      'farming.cover',
      'farming.water',
      'farming.stars',
    ]) {
      expect(events(sink, type).length, type).toBeGreaterThan(0);
    }
    expect(events(sink, 'farming.roundStart')[0]?.data?.feel).toEqual(feel);
    expect(events(sink, 'farming.hole')[0]?.data).toMatchObject({ inBand: true });
    expect(events(sink, 'farming.stars')[0]?.data).toMatchObject({
      stars: 3,
      hole: true,
      water: true,
    });
  });

  it('gives a star for the hole and one for the watering, each on its own', () => {
    expect(roundStars(false, false)).toBe(1);
    expect(roundStars(true, false)).toBe(2);
    expect(roundStars(false, true)).toBe(2);
    expect(roundStars(true, true)).toBe(3);
    // Overdug and left that way, then a careless watering: 1 star, still planted.
    const { play, results } = round(1);
    digWhile(play, (size) => size > play.dig.high + 0.02);
    play.finishDig();
    play.dropSeed();
    coverAll(play);
    // Lingering on a few spots: puddles there, dry between them.
    const out = play.moundRadius * 0.55;
    for (const [x, z] of [
      [0, 0],
      [out, 0],
      [-out, 0],
      [0, out],
      [0, -out],
    ] as const) {
      play.aim({ x, z }, true);
      for (let step = 0; step < 60; step++) play.tick(1 / 60);
    }
    const sweep = play.sweep;
    if (!sweep) throw new Error('No sweep');
    expect(sweep.ready).toBe(true);
    play.finishWater();
    expect(results[0]).toMatchObject({ stars: 1, seeds: 1 });
    expect(results[0]?.hole.inBand).toBe(false);
    expect(results[0]?.water?.good).toBe(false);
    expect(results[0]?.water?.puddles).toBeGreaterThan(0);
    expect(results[0]?.water?.dry).toBeGreaterThan(0);
  });

  it('plants with the stars so far when left once the seeds are in; nothing before', () => {
    const early = round(2);
    digToBand(early.play);
    early.play.exit();
    expect(early.results).toEqual([]);
    const late = round(2);
    digToBand(late.play);
    late.play.finishDig();
    late.play.dropSeed();
    late.play.dropSeed();
    late.play.exit();
    expect(late.results[0]).toMatchObject({ seeds: 2, stars: 2, reason: 'leave' });
    expect(events(late.sink, 'farming.stars')[0]?.data).toMatchObject({ leftAt: 'cover' });
  });

  it('moves the pile in as it is pushed: a wedge at a time, inward strokes only', () => {
    const cover = new Cover(rules.cover, 0.25, feel.pushPerMetre);
    expect(cover.filled).toBe(0);
    // Outward, or from far off the pile: nothing.
    expect(cover.push({ x: 0.1, z: 0 }, { x: 0.4, z: 0 })).toBe(0);
    expect(cover.push({ x: 5, z: 0 }, { x: 4, z: 0 })).toBe(0);
    const moved = cover.push({ x: 0.4, z: 0 }, { x: 0.35, z: 0 });
    expect(moved).toBeGreaterThan(0);
    // The heap it was over gives the most; the ones beside it a share.
    const [first, second] = cover.heaps;
    const last = cover.heaps[cover.heaps.length - 1];
    expect(first).toBeLessThan(second ?? 1);
    expect(second).toBeCloseTo(last ?? 0);
    expect(second).toBeLessThan(1);
    expect(cover.heaps[3]).toBe(1);
    expect(cover.covered).toBe(false);
  });
});

describe('watering: sweep the soil', () => {
  const radius = 0.4;

  it('counts the cells in the mound, and soaks the spout spot most, its rings less', () => {
    const grid = new MoistureGrid(rules.water, radius);
    expect(grid.size % 2).toBe(1);
    expect(grid.size * grid.cell).toBeCloseTo(radius * 2, 0);
    expect(grid.count).toBeGreaterThan(grid.size * grid.size * 0.7);
    expect(grid.count).toBeLessThan(grid.size * grid.size);
    // A bigger mound has more cells, the same size.
    expect(new MoistureGrid(rules.water, radius * 1.5).count).toBeGreaterThan(grid.count * 1.8);
    const middle = (grid.size - 1) / 2;
    grid.soak(0, 0, 1);
    expect(grid.get(middle, middle)).toBeCloseTo(rules.water.kernel[0] ?? 0);
    expect(grid.get(middle + 1, middle)).toBeCloseTo(rules.water.kernel[1] ?? 0);
    expect(grid.get(middle, middle + 2)).toBeCloseTo(rules.water.kernel[2] ?? 0);
    expect(grid.get(middle + 4, middle)).toBe(0);
    // Eased between rings.
    expect(kernelAt([1, 0.5], 0.5)).toBeCloseTo(0.75);
    expect(kernelAt([1, 0.5], 2)).toBe(0);
  });

  it('puddles a spot lingered on, and leaves a missed one dry', () => {
    const puddles: number[] = [];
    const sweep = new Sweep(rules.water, feel, radius, (event) => {
      if (event.type === 'puddle') puddles.push(event.cell);
    });
    sweep.aim({ x: -radius * 0.5, z: 0 }, true);
    for (let step = 0; step < 120; step++) sweep.tick(1 / 60);
    const stats = sweep.grid.stats();
    expect(stats.puddles).toBeGreaterThan(0);
    expect(puddles.length).toBe(stats.puddles);
    expect(stats.dry).toBeGreaterThan(stats.cells / 2);
    expect(sweep.grid.sample(radius * 0.7, 0)).toBe(0);
    // Lifting the finger stops the can.
    sweep.aim({ x: 0, z: 0 }, false);
    const before = sweep.poured;
    sweep.tick(1);
    expect(sweep.poured).toBe(before);
  });

  it('is good from an even sweep in about 5 to 10 seconds, forgiving a few puddles', () => {
    const sweep = new Sweep(rules.water, feel, radius);
    sweepRows(
      (spout, on) => {
        sweep.aim(spout, on);
      },
      (dt) => {
        sweep.tick(dt);
      },
      radius,
      0.8,
      sweep.grid.cell * 2,
    );
    const result = sweep.finish();
    expect(result.good).toBe(true);
    expect(result.seconds).toBeGreaterThan(3);
    expect(result.seconds).toBeLessThan(10);
    // A sweep too quick to soak in is not.
    const quick = new Sweep(rules.water, feel, radius);
    sweepRows(
      (spout, on) => {
        quick.aim(spout, on);
      },
      (dt) => {
        quick.tick(dt);
      },
      radius,
      4,
      quick.grid.cell * 2,
    );
    expect(quick.finish().good).toBe(false);
  });

  it('plays out the same for the same moves (no randomness in the soil)', () => {
    const run = () => {
      const sweep = new Sweep(rules.water, feel, radius);
      for (let step = 0; step < 200; step++) {
        sweep.aim({ x: Math.sin(step / 20) * radius, z: Math.cos(step / 13) * radius * 0.7 }, true);
        sweep.tick(1 / 60);
      }
      return [...sweep.grid.cells];
    };
    expect(run()).toEqual(run());
  });
});

describe('growth and harvest', () => {
  const planted = (stars: number, extra: Partial<Planting> = {}): Planting => ({
    crop: 'woad',
    plantedAt: 5,
    seeds: 2,
    stars,
    by: 'player',
    ...extra,
  });

  it('grows 15% faster at 2 stars and 25% faster at 3', () => {
    expect(growSpeed(rules, 1)).toBe(1);
    expect(growSpeed(rules, 2)).toBeCloseTo(1.15);
    expect(growSpeed(rules, 3)).toBeCloseTo(1.25);
    expect(growMinutes(rules, planted(1))).toBe(woad.growMinutes);
    expect(growMinutes(rules, planted(2))).toBeCloseTo(woad.growMinutes / 1.15);
    expect(growMinutes(rules, planted(3))).toBeCloseTo(woad.growMinutes / 1.25);
    const at = 5 + woad.growMinutes / 1.25;
    expect(isRipe(rules, planted(3), at)).toBe(true);
    expect(isRipe(rules, planted(2), at)).toBe(false);
    expect(isRipe(rules, planted(1), at)).toBe(false);
  });

  it('grows on the farm clock through its stages, and a ripe crop waits (nothing dies)', () => {
    const planting = planted(1);
    expect(growth(rules, planting, 5)).toBe(0);
    expect(growth(rules, planting, 5 + woad.growMinutes / 2)).toBeCloseTo(0.5);
    expect(growth(rules, planting, 5 + woad.growMinutes * 100)).toBe(1);
    const { stages } = rules.looks;
    expect(stageOf(stages, 0)).toBe('seed');
    expect(stageOf(stages, stages.sprout)).toBe('sprout');
    expect(stageOf(stages, stages.young)).toBe('young');
    expect(stageOf(stages, stages.grown)).toBe('grown');
    expect(stageOf(stages, 1)).toBe('ripe');
  });

  it('gives a crop a seed, and re-watering adds one, however many seeds', () => {
    const perWoad = woad.growMinutes * rules.xpPerGrowMinute;
    expect(harvestOf(rules, 0, planted(1))).toMatchObject({ count: 2, xp: 2 * perWoad });
    expect(harvestOf(rules, 0, planted(3, { seeds: 5, rewatered: true }))).toMatchObject({
      count: 5 + rules.rewater.bonus,
      rewatered: true,
    });
    expect(harvestOf(rules, 0, planted(1, { seeds: 1, rewatered: true })).count).toBe(2);
  });

  it('says when the first open plot is ripe: 0 if one is, nothing if none is planted', () => {
    const farm = { minutes: 0, plots: [{}, { planting: planted(1) }, { planting: planted(3) }] };
    expect(nextRipe(rules, { minutes: 0, plots: [{}] }, 4, 0)).toBeUndefined();
    // The 3-star planting ripens first; a plot past the open ones doesn't count.
    expect(nextRipe(rules, farm, 4, 5)).toBeCloseTo(woad.growMinutes / rules.growSpeed.three);
    expect(nextRipe(rules, farm, 2, 5)).toBeCloseTo(woad.growMinutes);
    expect(nextRipe(rules, farm, 4, 5 + woad.growMinutes * 2)).toBe(0);
  });

  it("pays XP an item from the crop's own grow minutes, so 3 stars never pay less a seed", () => {
    expect(rules.xpPerGrowMinute).toBe(8);
    expect(woad.growMinutes * rules.xpPerGrowMinute).toBe(80);
    const one = harvestOf(rules, 0, planted(1, { seeds: 1 }));
    const three = harvestOf(rules, 0, planted(3, { seeds: 1 }));
    expect(three.xp).toBe(one.xp);
    // The re-watering's bonus item counts as an item.
    expect(harvestOf(rules, 0, planted(3, { seeds: 1, rewatered: true })).xp).toBe(2 * one.xp);
  });

  it('offers a re-water from half its growing until ripe, once', () => {
    const planting = planted(1);
    const half = 5 + woad.growMinutes * rules.rewater.after;
    expect(canRewater(rules, planting, half - 0.1)).toBe(false);
    expect(canRewater(rules, planting, half)).toBe(true);
    expect(canRewater(rules, planting, 5 + woad.growMinutes)).toBe(false);
    expect(canRewater(rules, { ...planting, rewatered: true }, half)).toBe(false);
    const { game, sink } = newGame({ woad_seed: 1 });
    game.plant(0, 'woad', 0, { stars: 1, by: 'player' });
    expect(game.rewater(0, 1)).toBe(false);
    expect(game.rewater(0, woad.growMinutes * 0.6)).toBe(true);
    expect(game.rewater(0, woad.growMinutes * 0.7)).toBe(false);
    expect(events(sink, 'farming.rewater')).toHaveLength(1);
    expect(game.harvest(0, woad.growMinutes)?.count).toBe(1 + rules.rewater.bonus);
  });

  it('re-waters with the same sweep: finishing it counts, leaving first does not', () => {
    const { logger, sink } = recorder();
    const recorded: number[] = [];
    const hooks = { logger, level: 1, record: () => recorded.push(1) };
    const left = new RewaterRound(rules, feel, { plot: 1, crop: 'woad', radius: 0.4 }, hooks);
    expect(left.finish()).toBe(false);
    left.exit();
    const done = new RewaterRound(rules, feel, { plot: 1, crop: 'woad', radius: 0.4 }, hooks);
    sweepRows(
      (spout, on) => {
        done.aim(spout, on);
      },
      (dt) => {
        done.tick(dt);
      },
      0.4,
      0.8,
      done.sweep.grid.cell * 2,
    );
    expect(done.finish()).toBe(true);
    expect(recorded).toHaveLength(1);
    expect(events(sink, 'farming.water').map((event) => event.data?.kind)).toEqual([
      'rewater',
      'rewater',
    ]);
    expect(events(sink, 'farming.roundStart')[0]?.data).toMatchObject({ kind: 'rewater' });
  });

  it('grows on real time, while away too, up to the shared away cap', () => {
    const clock = new ManualClock(0);
    const { game, sink } = newGame({ woad_seed: 1, sunflower_seed: 1 });
    const work = new WorkClock(game, clock.now());
    game.plant(0, 'sunflower', 0, { stars: 1, by: 'player' });
    game.plant(1, 'woad', 0, { stars: 3, by: 'player' });
    clock.advance(4 * MINUTE);
    const now = () => game.farm.minutes + work.owedAt(clock.now());
    expect(now()).toBeCloseTo(4);
    work.hidden(clock.now());
    clock.advance(120 * MINUTE);
    work.visible(clock.now());
    expect(now()).toBeCloseTo(4 + data.workers.awayCapMinutes);
    work.bank(clock.now());
    expect(game.farm.minutes).toBeCloseTo(4 + data.workers.awayCapMinutes);
    const ripe = events(sink, 'farming.ripe').map((event) => event.data?.plot);
    expect(ripe.sort()).toEqual([0, 1]);
  });

  it('harvests a ripe plot into the warchest with its XP, and logs it; not an unripe one', () => {
    const { game, sink } = newGame({ woad_seed: 9, sunflower_seed: 1 }, 10);
    game.plant(0, 'woad', 0, { stars: 2, by: 'player' });
    game.plant(1, 'sunflower', 0, { stars: 1, by: 'player' });
    expect(game.harvest(0, sunflower.growMinutes)).toBeUndefined();
    expect(game.harvest(1, sunflower.growMinutes)).toMatchObject({
      item: 'sunflower_petals',
      count: 1,
    });
    expect(game.xp('farming')).toBeGreaterThanOrEqual(
      sunflower.growMinutes * rules.xpPerGrowMinute,
    );
    expect(game.farm.plots[1]).toEqual({});
    expect(game.harvest(0, woad.growMinutes / 1.15)?.count).toBe(3);
    expect(game.inventory.count('woad')).toBe(3);
    // Harvests give crops, not seeds.
    expect(game.inventory.count('woad_seed')).toBe(6);
    expect(events(sink, 'farming.harvest').map((event) => event.data?.crop)).toEqual([
      'sunflower',
      'woad',
    ]);
  });
});

describe('farm workers, one a plot', () => {
  it('go on plots one by one while there are free workers, and count as the farm crew', () => {
    const { game, sink } = newGame();
    expect(game.crew('farm')).toBe(0);
    // The starting crew is out at the other stations: free one up.
    game.assignWorker('tree_line', -1);
    expect(game.freeWorkers).toBe(1);
    expect(game.setPlotWorker(2, true)).toBe(true);
    expect(game.crew('farm')).toBe(1);
    expect(game.freeWorkers).toBe(0);
    expect(game.setPlotWorker(3, true)).toBe(false);
    expect(game.setPlotWorker(9, true)).toBe(false);
    // The camp's − / + never moves the farm's workers.
    game.assignWorker('farm', -1);
    expect(game.crew('farm')).toBe(1);
    expect(game.setPlotWorker(2, false)).toBe(true);
    expect(game.freeWorkers).toBe(1);
    expect(events(sink, 'farming.worker').map((event) => event.data?.on)).toEqual([true, false]);
  });

  it('replant the pinned crop when the plot is empty, the most seeds allowed, at 1 star', () => {
    const { game, sink } = newGame({ woad_seed: 5 }, 5);
    game.assignWorker('tree_line', -1);
    game.setPlotWorker(0, true);
    // No crop pinned: nothing to plant.
    game.work(1);
    expect(game.farm.plots[0]?.planting).toBeUndefined();
    game.pin(0, 'woad');
    expect(events(sink, 'farming.pin')[0]?.data).toEqual({ plot: 0, crop: 'woad' });
    game.work(1);
    expect(game.farm.plots[0]?.planting).toMatchObject({
      crop: 'woad',
      seeds: 2,
      stars: rules.worker.stars,
      by: 'worker',
    });
    expect(game.inventory.count('woad_seed')).toBe(3);
    expect(events(sink, 'farming.tend')[0]?.data).toMatchObject({
      planted: [{ plot: 0, crop: 'woad', seeds: 2 }],
    });
  });

  it('harvest it when ripe onto the farm pile, with its XP, and replant', () => {
    const { game } = newGame({ woad_seed: 2 });
    game.assignWorker('tree_line', -1);
    game.pin(1, 'woad');
    game.setPlotWorker(1, true);
    // A crop the player planted there is harvested too, when it's ripe.
    game.plant(1, 'woad', 0, { stars: 1, by: 'player' });
    game.work(woad.growMinutes + 1);
    expect(game.pile('farm')).toEqual([{ item: 'woad', count: 1 }]);
    expect(game.pileXp('farm')).toBe(woad.growMinutes * rules.xpPerGrowMinute);
    expect(game.farm.plots[1]?.planting?.by).toBe('worker');
    expect(game.inventory.count('woad_seed')).toBe(0);
    // Out of seeds: the plot waits empty after the next harvest.
    game.work(woad.growMinutes + 1);
    expect(game.pile('farm')).toEqual([{ item: 'woad', count: 2 }]);
    expect(game.farm.plots[1]?.planting).toBeUndefined();
    const work = game.work(1);
    expect(work.farm?.short).toBe('woad_seed');
    // Workers never re-water.
    expect(game.collect('farm').items).toEqual([{ item: 'woad', count: 2 }]);
  });

  it('keep the minimum of seeds back, and only tend their own plots', () => {
    const { game } = newGame({ sunflower_seed: 6 }, 10);
    game.setMinimum('sunflower_seed', 5);
    game.assignWorker('tree_line', -1);
    game.pin(0, 'sunflower');
    game.pin(1, 'sunflower');
    game.setPlotWorker(0, true);
    game.work(1);
    expect(game.farm.plots[0]?.planting?.seeds).toBe(1);
    expect(game.farm.plots[1]?.planting).toBeUndefined();
    expect(game.inventory.count('sunflower_seed')).toBe(5);
  });

  it('move the farm clock on even with no one there', () => {
    const { game } = newGame();
    game.work(3);
    expect(game.farm.minutes).toBe(3);
  });
});

describe('saving the farm', () => {
  it('keeps the plots, pins, workers and the clock', () => {
    const { game } = newGame({ woad_seed: 1 });
    game.assignWorker('tree_line', -1);
    game.plant(2, 'woad', 3, { stars: 2, by: 'player' });
    game.pin(1, 'sunflower');
    game.setPlotWorker(1, true);
    game.work(1);
    const store = new MemoryStore();
    const saves = new SaveStore(store, data, new ManualClock(0));
    saves.save(game.snapshot());
    const loaded = saves.load();
    expect(loaded.status).toBe('loaded');
    expect(loaded.state.farm).toEqual({
      minutes: 1,
      plots: [
        {},
        { pin: 'sunflower', worker: true },
        { planting: { crop: 'woad', plantedAt: 3, seeds: 1, stars: 2, by: 'player' } },
      ],
    });
    const again = new Game(data, loaded.state, testLogger().logger);
    expect(again.crew('farm')).toBe(1);
  });

  it('discards a save with an old farm (no migrations), or a crop the data no longer has', () => {
    const { game } = newGame({ woad_seed: 1 });
    game.plant(0, 'woad', 0, { stars: 1, by: 'player' });
    const store = new MemoryStore();
    const saves = new SaveStore(store, data, new ManualClock(0));
    const snapshot = game.snapshot();
    const plot = snapshot.farm.plots[0];
    if (plot?.planting) plot.planting.crop = 'turnip';
    saves.save(snapshot);
    expect(saves.load().status).toBe('discarded');
    const old = game.snapshot() as unknown as { farm: { plots: Record<string, unknown>[] } };
    old.farm.plots[0] = { planting: { crop: 'woad', plantedAt: 0 }, last: 'woad' };
    saves.save(old as unknown as GameState);
    expect(saves.load().status).toBe('discarded');
  });

  it('gives back farm workers beyond what you have, from the last plot', () => {
    const { game } = newGame();
    game.assignWorker('tree_line', -1);
    game.setPlotWorker(0, true);
    const state = game.snapshot();
    state.farm.plots[3] = { worker: true };
    const fitted = new Game(data, state, testLogger().logger);
    expect(fitted.crew('farm')).toBe(1);
    expect(fitted.farm.plots[0]?.worker).toBe(true);
    expect(fitted.farm.plots[3]?.worker).toBeUndefined();
  });
});

describe('farming data', () => {
  const invalid = (edit: (raw: ReturnType<typeof editableRawData>) => void, message: string) => {
    const raw = editableRawData();
    edit(raw);
    expect(() => parseGameData(raw)).toThrow(message);
  };

  it("checks each crop's seed and harvest are real items, the seed from a bird", () => {
    invalid((raw) => {
      const crop = raw.farming.crops[0];
      if (crop) crop.seed = 'turnip_seed';
    }, 'Unknown item "turnip_seed"');
    invalid((raw) => {
      const crop = raw.farming.crops[0];
      if (crop) crop.item = 'turnip';
    }, 'Unknown item "turnip"');
    invalid((raw) => {
      const crop = raw.farming.crops[0];
      if (crop) crop.seed = 'feather';
    }, 'No bird drops "feather"');
  });

  it('checks the plots, seeds, dig, watering and stars make sense', () => {
    invalid((raw) => {
      raw.farming.plots = [{ level: 2, count: 4 }];
    }, 'The first plots must be open from level 1');
    invalid((raw) => {
      raw.farming.seedsPerHole = [
        { level: 1, count: 2 },
        { level: 5, count: 1 },
      ];
    }, 'Seeds a hole must grow');
    invalid((raw) => {
      raw.farming.dig.kickUnder = raw.farming.dig.band / 2;
    }, 'The boot must leave the hole under its band');
    invalid((raw) => {
      raw.farming.dig.most = raw.farming.dig.target.max;
    }, 'Leave room to dig past the band');
    invalid((raw) => {
      raw.farming.water.band = { low: 0.5, high: 0.9 };
    }, 'The band must hold an even wetting');
    invalid((raw) => {
      raw.farming.water.cell = 1;
    }, 'at least 3 cells across');
    invalid((raw) => {
      raw.farming.growSpeed = { one: 1, two: 1.3, three: 1.2 };
    }, 'more stars must not be slower');
    invalid((raw) => {
      const job = raw.workers.jobs.find((entry) => 'plots' in entry);
      if (job && 'plots' in job) job.plots = 'tree_line';
    }, 'Must be the farm');
  });
});
