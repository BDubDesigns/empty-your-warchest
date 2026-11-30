import { describe, expect, it } from 'vitest';
import { Game, newGameState } from '../src/core';
import {
  clearingPar,
  clearingParPlan,
  boulderRules,
  generateClearing,
  startParRun,
  tutorialPlan,
  type ClearingPlan,
  type ParRun,
} from '../src/stations/woodcutting';
import { data, testLogger } from './helpers';

const woodcutting = data.woodcutting;
const FRAME = 1 / 30;
/** Working out par for dozens of clearings is slow work, more so beside the other test files. */
const SLOW = 60_000;

function parRun(plan: ClearingPlan): ParRun {
  const run = startParRun(plan, woodcutting);
  if (!run) throw new Error('No par run');
  return run;
}

/** Plays it frame by frame to the end (a long cap, so a stuck run fails rather than hangs). */
function playThrough(run: ParRun): void {
  for (let frame = 0; frame < 100_000 && !run.done; frame++) run.tick(FRAME);
}

/** The clearing as it is now: what stands, and where every boulder is. */
function state(run: ParRun) {
  const { round } = run;
  return {
    standing: [...round.standing].sort(),
    boulders: round.clearing.boulders.map(({ id, x, y }) => ({ id, x, y })),
    logs: round.logs,
    felled: round.felled,
  };
}

const plans = [1, 10, 15, 20, 40].flatMap((level) =>
  Array.from({ length: 8 }, (_, index) => generateClearing(woodcutting, 101 + index * 37, level)),
);

describe('the par plan', () => {
  it(
    'banks exactly par, the same par as before it was recorded',
    () => {
      const rules = boulderRules(woodcutting);
      for (const plan of plans) {
        const { clearing } = plan;
        const recorded = clearingParPlan(
          clearing,
          woodcutting.chainExponent,
          woodcutting.generator.aimSamples,
          rules,
        );
        expect(recorded.par).toBe(plan.par);
        expect(
          clearingPar(clearing, woodcutting.chainExponent, woodcutting.generator.aimSamples, rules),
        ).toBe(plan.par);
        expect(plan.parRun).toEqual(recorded.shots);
        expect(recorded.shots.reduce((sum, shot) => sum + shot.logs, 0)).toBe(plan.par);
      }
    },
    SLOW,
  );

  it("isn't offered on a tutorial", () => {
    const plan = tutorialPlan(woodcutting, woodcutting.tutorials[0]?.id ?? '');
    expect(plan.parRun).toBeUndefined();
    expect(startParRun(plan, woodcutting)).toBeUndefined();
  });
});

describe('ParRun', () => {
  it(
    "plays par's shots in order, banking par, on many clearings",
    () => {
      for (const plan of plans) {
        const run = parRun(plan);
        const felled: string[] = [];
        for (let frame = 0; frame < 100_000 && !run.done; frame++) {
          const phase = run.round.phase;
          if (phase.kind === 'aim' && felled.at(-1) !== phase.tree) felled.push(phase.tree);
          run.tick(FRAME);
        }
        expect(run.done).toBe(true);
        expect(felled).toEqual(plan.parRun?.map((shot) => shot.tree));
        expect(run.logs).toBe(plan.par);
        // Nothing it left standing can do anything but reach the cabin, as par says.
        expect(run.round.crashed).toBe(false);
      }
    },
    SLOW,
  );

  it(
    'skipping each shot leaves the clearing exactly as playing it through',
    () => {
      for (const plan of plans) {
        const played = parRun(plan);
        const skipped = parRun(plan);
        const playedAfter: ReturnType<typeof state>[] = [];
        let shot = played.shotNumber;
        for (let frame = 0; frame < 100_000 && !played.done; frame++) {
          played.tick(FRAME);
          if (played.stage === 'gap' && playedAfter.length < shot) playedAfter.push(state(played));
          shot = played.shotNumber;
        }
        const skippedAfter: ReturnType<typeof state>[] = [];
        // Skip some shots mid-fall, the rest before they fall.
        skipped.tick(woodcutting.parRun.aimSeconds + FRAME * 3);
        while (!skipped.done) {
          skipped.skip();
          skippedAfter.push(state(skipped));
        }
        expect(skippedAfter).toEqual(playedAfter);
        expect(skipped.logs).toBe(plan.par);
      }
    },
    SLOW,
  );

  it('cycles its speed 1×, 2×, 3×, 0.5× and back, from data', () => {
    const run = parRun(plans[0] as ClearingPlan);
    expect(woodcutting.parRun.speeds).toEqual([1, 2, 3, 0.5]);
    const seen = [run.speed];
    for (let tap = 0; tap < 4; tap++) seen.push(run.cycleSpeed());
    expect(seen).toEqual([1, 2, 3, 0.5, 1]);
    // Round time runs at the speed.
    run.cycleSpeed();
    run.cycleSpeed();
    const before = run.round.now;
    run.tick(0.1);
    expect(run.round.now - before).toBeCloseTo(0.3);
  });

  it('stands still while paused', () => {
    const run = parRun(plans[0] as ClearingPlan);
    run.tick(woodcutting.parRun.aimSeconds + 0.2);
    expect(run.stage).toBe('falling');
    expect(run.togglePause()).toBe(true);
    const before = state(run);
    const now = run.round.now;
    for (let frame = 0; frame < 300; frame++) run.tick(FRAME);
    expect(run.round.now).toBe(now);
    expect(state(run)).toEqual(before);
    expect(run.togglePause()).toBe(false);
    run.tick(FRAME);
    expect(run.round.now).toBeGreaterThan(now);
  });

  it(
    'banks nothing: the game and its save are untouched',
    () => {
      const { logger, sink } = testLogger();
      const game = new Game(data, newGameState(data, 0), logger);
      const before = JSON.stringify(game.snapshot());
      for (const plan of plans.slice(0, 6)) playThrough(parRun(plan));
      expect(JSON.stringify(game.snapshot())).toBe(before);
      // Its round doesn't log as a real one.
      expect(sink.events.filter((event) => event.type.startsWith('woodcutting.'))).toEqual([]);
    },
    SLOW,
  );
});
