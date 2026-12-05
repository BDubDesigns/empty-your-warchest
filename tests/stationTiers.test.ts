import { describe, expect, it } from 'vitest';
import {
  Game,
  ManualClock,
  MemoryStore,
  SaveStore,
  SAVE_VERSION,
  fitTiers,
  newGameState,
  slotsAt,
  tiersOf,
  topTier,
  upgradeCheck,
  type GameState,
} from '../src/core';
import { campPlanFor, planKey } from '../src/camp3d/logic/plan';
import { campUpgrade } from '../src/camp3d/logic/card';
import { assemblyEnd, assemblyStarts, stepPose } from '../src/camp3d/logic/assemble';
import { GameDataError, layoutCamp } from '../src/data';
import { XpCurve } from '../src/core/xp';
import { data, dataWith, testLogger } from './helpers';

// Station tiers (C2a): the inside stations start at tier 1 and go up a tier at a time from the
// camp's card, paying the next tier's cost once the station's skill is at its level. A tier sets
// the workers a station takes and its building.

const curve = new XpCurve(data.tuning.xpCurve);
const workbenchTier2 = tiersOf(data, 'workbench')[1];
if (!workbenchTier2) throw new Error('The workbench has no tier 2 in data');

/** A new game with `items` in the warchest and `levels` of skills. */
function newGame(items: Record<string, number> = {}, levels: Record<string, number> = {}) {
  const state: GameState = newGameState(data, 0);
  state.inventory = Object.entries(items).map(([item, count]) => ({ item, count }));
  for (const [skill, level] of Object.entries(levels))
    state.skills[skill] = curve.xpForLevel(level);
  const log = testLogger();
  return { game: new Game(data, state, log.logger), sink: log.sink, logger: log.logger, state };
}

/** Just enough to pay for the workbench's tier 2. */
const workbenchCost = Object.fromEntries(
  workbenchTier2.cost.map((stack) => [stack.item, stack.count]),
);

describe('station tiers in data', () => {
  it('give every inside station two tiers: one worker at tier 1, two at tier 2', () => {
    for (const station of ['workbench', 'cauldron', 'fletchers_bench', 'war_tent', 'fire_pit']) {
      expect(topTier(data, station)).toBe(2);
      expect(slotsAt(data, station, 1)).toBe(1);
      expect(slotsAt(data, station, 2)).toBe(2);
    }
  });

  it('leave the outside stations on the workers’ own cap until they get tiers', () => {
    for (const station of ['tree_line', 'hunting_stand', 'farm']) {
      expect(tiersOf(data, station)).toEqual([]);
      expect(slotsAt(data, station, 1)).toBe(data.workers.perStation);
    }
  });

  it("need the Chopping block's Splitting 10 for its tier 2 (Brandon's example)", () => {
    expect(workbenchTier2.level).toBe(10);
  });

  it('has each tier 2 cost something from the other stations, every cost of known items', () => {
    for (const entry of data.stationTiers) {
      const [first, second] = entry.tiers;
      expect(first?.cost).toEqual([]);
      expect(second?.cost.length).toBeGreaterThan(0);
    }
  });

  it('fails loudly on a tier whose building is another station’s, or a tier 1 that costs', () => {
    expect(() =>
      dataWith((raw) => {
        const tier = raw.stationTiers[0]?.tiers[1];
        if (tier) tier.building = 'fletchers_hut';
      }),
    ).toThrow("isn't workbench's");
    expect(() =>
      dataWith((raw) => {
        const tier = raw.stationTiers[0]?.tiers[0];
        if (tier) tier.cost = [{ item: 'log', count: 1 }];
      }),
    ).toThrow('Tier 1 is free');
    expect(() =>
      dataWith((raw) => {
        raw.stationTiers = raw.stationTiers.filter((entry) => entry.station !== 'cauldron');
      }),
    ).toThrow(GameDataError);
  });

  it('fails loudly on a tier with more slots than its building has work spots', () => {
    expect(() =>
      dataWith((raw) => {
        const tier = raw.stationTiers[0]?.tiers[1];
        if (tier) tier.slots = 3;
      }),
    ).toThrow('fewer work spots');
  });
});

describe('the upgrade check', () => {
  const have = (items: Record<string, number>) => (item: string) => items[item] ?? 0;

  it('is ok with the level reached and the cost in the warchest', () => {
    const check = upgradeCheck(data, 'workbench', 1, 10, have(workbenchCost));
    expect(check).toMatchObject({ from: 1, to: 2, skill: 'splitting', ok: true });
    expect(check?.level).toEqual({ need: 10, have: 10 });
  });

  it('waits for the level, however much is in the warchest', () => {
    const check = upgradeCheck(data, 'workbench', 1, 9, have({ log: 999, fletched_arrow: 999 }));
    expect(check?.ok).toBe(false);
  });

  it('waits for every item of the cost, saying what is had of each', () => {
    const short = { ...workbenchCost, log: (workbenchCost.log ?? 1) - 1 };
    const check = upgradeCheck(data, 'workbench', 1, 50, have(short));
    expect(check?.ok).toBe(false);
    expect(check?.cost.find((stack) => stack.item === 'log')).toEqual({
      item: 'log',
      need: workbenchCost.log,
      have: (workbenchCost.log ?? 1) - 1,
    });
  });

  it('has nothing past the top tier, nor for a station without tiers', () => {
    expect(upgradeCheck(data, 'workbench', 2, 99, have({}))).toBeUndefined();
    expect(upgradeCheck(data, 'tree_line', 1, 99, have({}))).toBeUndefined();
  });
});

describe('upgrading a station', () => {
  it('pays the cost from the warchest and moves it up a tier, at once, logged', async () => {
    const { game, sink, logger } = newGame({ ...workbenchCost, stave: 3 }, { splitting: 10 });
    expect(game.tier('workbench')).toBe(1);
    expect(game.slots('workbench')).toBe(1);
    const done = game.upgrade('workbench');
    expect(done?.to).toBe(2);
    expect(game.tier('workbench')).toBe(2);
    expect(game.slots('workbench')).toBe(2);
    for (const stack of workbenchTier2.cost) expect(game.inventory.count(stack.item)).toBe(0);
    expect(game.inventory.count('stave')).toBe(3);
    await logger.flush();
    const event = sink.events.find((one) => one.type === 'station.upgrade');
    expect(event?.data).toMatchObject({
      station: 'workbench',
      from: 1,
      to: 2,
      cost: workbenchTier2.cost.map(({ item, count }) => ({ item, count })),
    });
  });

  it("does nothing when it can't: the level, the cost, or the top tier", () => {
    const low = newGame(workbenchCost, { splitting: 9 });
    expect(low.game.upgrade('workbench')).toBeUndefined();
    expect(low.game.tier('workbench')).toBe(1);
    expect(low.game.inventory.count('log')).toBe(workbenchCost.log);
    const poor = newGame({}, { splitting: 10 });
    expect(poor.game.upgrade('workbench')).toBeUndefined();
    const top = newGame({ ...workbenchCost, log: 999 }, { splitting: 10 });
    top.game.upgrade('workbench');
    expect(top.game.upgrade('workbench')).toBeUndefined();
    expect(top.game.tier('workbench')).toBe(2);
    expect(low.sink.events.some((one) => one.type === 'station.upgrade')).toBe(false);
  });

  it("lets a second worker on at tier 2, never past the tier's slots", () => {
    const { game } = newGame({ ...workbenchCost }, { splitting: 10, command: 5 });
    // Command 5: a fourth worker, free.
    expect(game.freeWorkers).toBe(1);
    expect(game.canAddWorker('workbench')).toBe(false);
    game.assignWorker('workbench', 1);
    expect(game.crew('workbench')).toBe(1);
    game.upgrade('workbench');
    expect(game.canAddWorker('workbench')).toBe(true);
    game.assignWorker('workbench', 1);
    expect(game.crew('workbench')).toBe(2);
    expect(game.canAddWorker('workbench')).toBe(false);
  });

  it('keeps its tier through a save and a load', () => {
    const { game } = newGame(workbenchCost, { splitting: 10 });
    game.upgrade('workbench');
    const saves = new SaveStore(new MemoryStore(), data, new ManualClock(5));
    saves.save(game.snapshot());
    const loaded = saves.load();
    expect(loaded.status).toBe('loaded');
    expect(new Game(data, loaded.state, testLogger().logger).tier('workbench')).toBe(2);
  });
});

describe('fitting the crews to the tiers', () => {
  it("sends a crew past its station's slots back to the free workers on load, logged", async () => {
    // A save from before tiers: two at the workbench (the old flat cap), no tiers saved.
    const state = newGameState(data, 0);
    state.work.crew = { ...state.work.crew, workbench: 2, tree_line: 0 };
    const store = new MemoryStore();
    store.set(
      'warchest.save',
      JSON.stringify({
        version: SAVE_VERSION,
        savedAt: 1,
        state: { ...state, tiers: undefined },
      }),
    );
    const loaded = new SaveStore(store, data, new ManualClock(5)).load();
    expect(loaded.status).toBe('loaded');
    const { logger, sink } = testLogger();
    const game = new Game(data, loaded.state, logger);
    expect(game.tier('workbench')).toBe(1);
    expect(game.crew('workbench')).toBe(1);
    // Nothing lost: the one sent back is free.
    expect(game.freeWorkers).toBe(1);
    await logger.flush();
    expect(sink.events.find((one) => one.type === 'workers.fitDown')?.data).toMatchObject({
      station: 'workbench',
      from: 2,
      to: 1,
    });
  });

  it('fits a crew down when Debug sets a station a tier lower', () => {
    const { game } = newGame({}, { command: 5 });
    game.setTier('workbench', 2);
    game.assignWorker('workbench', 1);
    expect(game.crew('workbench')).toBe(2);
    game.setTier('workbench', 1);
    expect(game.tier('workbench')).toBe(1);
    expect(game.crew('workbench')).toBe(1);
    expect(game.freeWorkers).toBe(1);
  });

  it('puts every tiered station at tier 1 in a new game, or past what the data has', () => {
    expect(fitTiers(data)).toEqual({
      workbench: 1,
      cauldron: 1,
      fletchers_bench: 1,
      war_tent: 1,
      fire_pit: 1,
    });
    expect(fitTiers(data, { workbench: 7, fire_pit: 0, gone: 2 })).toMatchObject({
      workbench: 2,
      fire_pit: 1,
    });
  });
});

describe("the camp's plan by tier", () => {
  it("stands each station's building at its tier on its plot", () => {
    const first = campPlanFor(data);
    expect(first.back_left).toBe('chopping_shed');
    const second = campPlanFor(data, (station) => (station === 'workbench' ? 2 : 1));
    expect(second.back_left).toBe('woodshed');
    expect(second.middle_left).toBe('fletchers_shed');
    expect(planKey(first)).not.toBe(planKey(second));
    // The building's tap and sign go with it.
    const taps = layoutCamp(data.camp, second).taps.map((tap) => tap.name);
    expect(taps).toContain('Woodshed');
  });
});

describe("the card's upgrade", () => {
  it('lists the level and the cost, short ones marked, and says why it waits', () => {
    const check = upgradeCheck(data, 'workbench', 1, 3, (item) => (item === 'log' ? 12 : 99));
    const upgrade = campUpgrade(data, check, 1, true);
    expect(upgrade).toMatchObject({ heading: 'Upgrade to tier 2', button: true, can: false });
    expect(upgrade?.parts).toEqual([
      { text: 'Splitting 10', short: true },
      { text: `12/${String(workbenchCost.log)} logs`, short: true },
      { text: `✓ ${String(workbenchCost.fletched_arrow)} fletched arrows`, short: false },
    ]);
    expect(upgrade?.note).toBe('Needs Splitting 10 first, and more logs');
  });

  it('offers Upgrade once it can be paid, and says the top tier when there is none', () => {
    const check = upgradeCheck(data, 'workbench', 1, 10, () => 999);
    expect(campUpgrade(data, check, 1, true)).toMatchObject({ can: true });
    expect(campUpgrade(data, check, 1, true)?.note).toBeUndefined();
    expect(campUpgrade(data, undefined, 2, true)).toMatchObject({
      heading: 'Tier 2 · the top tier for now',
      button: false,
    });
    expect(campUpgrade(data, undefined, 1, false)).toBeUndefined();
  });
});

describe('a building going up', () => {
  const { build } = data.camp;

  it('starts its pieces in turn, the last landing when the build says, then holds', () => {
    const kinds = ['rise', 'rise', 'drop', 'appear', 'drop'] as const;
    const starts = assemblyStarts(kinds, build);
    expect(starts[0]).toBeCloseTo(build.delay);
    expect(starts[4]).toBeCloseTo(build.delay + build.seconds - build.piece);
    // The inside shows as the roof before it lands.
    expect(starts[3]).toBeCloseTo((starts[2] ?? 0) + build.piece);
    expect(assemblyEnd(kinds, build)).toBeCloseTo(build.delay + build.seconds + build.hold);
    // 2 to 3 s from the tap to the last piece down.
    expect(build.delay + build.seconds).toBeGreaterThanOrEqual(2);
    expect(build.delay + build.seconds).toBeLessThanOrEqual(3);
  });

  it('drops a piece from above, hidden until it starts, landing with a hop', () => {
    expect(stepPose('drop', -0.1, build)).toMatchObject({ shown: false, offset: 1 });
    expect(stepPose('drop', 0, build)).toMatchObject({ shown: true, offset: 1, landed: false });
    const landing = stepPose('drop', build.piece * 0.8, build);
    expect(landing.landed).toBe(true);
    expect(landing.offset).toBeGreaterThan(0);
    expect(landing.offset).toBeLessThanOrEqual(build.bounce);
    expect(stepPose('drop', build.piece * 2, build)).toEqual({
      shown: true,
      offset: 0,
      landed: true,
    });
  });

  it('raises a piece out of the ground, past its place a little, and settles it', () => {
    expect(stepPose('rise', 0, build).offset).toBeCloseTo(-1);
    const near = [0.6, 0.7, 0.8, 0.9].map((share) => stepPose('rise', build.piece * share, build));
    expect(Math.max(...near.map((pose) => pose.offset))).toBeGreaterThan(0);
    expect(stepPose('rise', build.piece, build)).toEqual({ shown: true, offset: 0, landed: true });
    expect(stepPose('appear', 0, build)).toEqual({ shown: true, offset: 0, landed: true });
  });
});
