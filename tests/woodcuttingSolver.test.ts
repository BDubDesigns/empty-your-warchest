import { describe, expect, it } from 'vitest';
import type { Clearing, WoodcuttingSolver } from '../src/data';
import {
  boulderRules,
  chainLogs,
  generateClearing,
  hitsCabin,
  resolveFall,
  seedForage,
  solveBestShot,
  WoodcuttingRound,
  type BestShot,
  type RoundEvent,
  type SolveState,
} from '../src/stations/woodcutting';
import { firstClearing } from './firstClearing';
import { data, testLogger } from './helpers';

const wc = data.woodcutting;
const solver = wc.solver;
const rules = boulderRules(wc);
const DEG = Math.PI / 180;
const HAZARDS = wc.unlocks.find((unlock) => unlock.hazards)?.level ?? 1;
const FORKS = wc.unlocks.find((unlock) => unlock.forks)?.level ?? 1;

const all = (clearing: Clearing) => new Set(clearing.trees.map((tree) => tree.id));

function stateOf(clearing: Clearing): SolveState {
  return { clearing, standing: all(clearing), rules, chainExponent: wc.chainExponent };
}

/** What felling at `angle` gets by the round's rules: logs, or -1 into the cabin. */
function worth(state: SolveState, tree: string, angle: number): number {
  const chain = resolveFall(state.clearing, state.standing, tree, angle, state.rules);
  return hitsCabin(chain) ? -1 : chainLogs(chain.steps.length, state.chainExponent);
}

/** The best any shot holds across the hold, every aim tried at the solver's finest step. */
function bruteForce(state: SolveState, numbers: WoodcuttingSolver): number {
  const fine = Math.round(360 / numbers.aimStep) * numbers.refineSplit;
  const hold = Math.round((numbers.hold / 360) * fine);
  let best = -Infinity;
  for (const tree of state.clearing.trees) {
    const worths = Array.from({ length: fine }, (_, index) =>
      worth(state, tree.id, (index / fine) * Math.PI * 2),
    );
    for (let start = 0; start < fine; start++) {
      let held = Infinity;
      for (let k = 0; k <= hold; k++) held = Math.min(held, worths[(start + k) % fine] ?? -1);
      best = Math.max(best, held);
    }
  }
  return best;
}

function expectHolds(state: SolveState, shot: BestShot) {
  // Every aim the solver can tell apart (its finest step) across the hold round the shot.
  const fine = solver.aimStep / solver.refineSplit;
  const steps = Math.floor(solver.hold / 2 / fine);
  for (let k = -steps; k <= steps; k++) {
    expect(worth(state, shot.tree, shot.angle + k * fine * DEG)).toBeGreaterThanOrEqual(shot.held);
  }
  const chain = resolveFall(state.clearing, state.standing, shot.tree, shot.angle, state.rules);
  expect(hitsCabin(chain)).toBe(false);
  expect(chain.steps).toHaveLength(shot.trees);
  expect(shot.logs).toBe(chainLogs(shot.trees, wc.chainExponent));
  expect(shot.logs).toBeGreaterThanOrEqual(shot.held);
}

describe('solveBestShot', () => {
  it('finds the a1–a4 diagonal on the old first clearing, aimed to hold', () => {
    const state = stateOf(firstClearing);
    const shot = solveBestShot(state, solver);
    expect(shot).toBeDefined();
    if (!shot) return;
    expect(shot.trees).toBeGreaterThanOrEqual(4);
    expectHolds(state, shot);
  });

  it('matches trying every aim, on generated clearings at every unlock', () => {
    for (const [level, seed] of [
      [1, 11],
      [HAZARDS, 12],
      [FORKS, 13],
      [40, 14],
    ] as const) {
      const state = stateOf(generateClearing(wc, seed, level).clearing);
      const shot = solveBestShot(state, solver);
      expect(shot, `level ${String(level)}`).toBeDefined();
      if (!shot) continue;
      expectHolds(state, shot);
      expect(shot.held, `level ${String(level)}`).toBe(bruteForce(state, solver));
      expect(shot.evaluations).toBeLessThanOrEqual(solver.maxEvaluations);
    }
  });

  it('is deterministic: the same clearing gives the same shot', () => {
    const state = stateOf(generateClearing(wc, 5, HAZARDS).clearing);
    expect(solveBestShot(state, solver)).toEqual(solveBestShot(state, solver));
  });

  it('never picks a chain into the cabin over a shorter one that banks', () => {
    // A line of 4 runs into the cabin; a line of 2 elsewhere banks.
    const clearing: Clearing = {
      id: 'cabin-test',
      width: 500,
      height: 500,
      canopyRadius: 20,
      trunkRadius: 5,
      canopyStart: 0,
      trees: [
        { id: 'a1', x: 50, y: 60, height: 60 },
        { id: 'a2', x: 110, y: 60, height: 60 },
        { id: 'a3', x: 170, y: 60, height: 60 },
        { id: 'a4', x: 230, y: 60, height: 60 },
        { id: 'b1', x: 60, y: 400, height: 60 },
        { id: 'b2', x: 120, y: 400, height: 60 },
      ],
      boulders: [],
      cabin: { x: 330, y: 60, width: 60, depth: 60, height: 40 },
    };
    const state = stateOf(clearing);
    // The long line really does crash.
    expect(worth(state, 'a1', 0)).toBe(-1);
    const shot = solveBestShot(state, solver);
    expect(shot?.cabin).toBe(false);
    expect(shot?.logs).toBeGreaterThan(0);
    if (shot) expectHolds(state, shot);
  });

  it('with only lone trees left, fells one clear of the cabin', () => {
    const clearing: Clearing = {
      id: 'lone-test',
      width: 500,
      height: 500,
      canopyRadius: 20,
      trunkRadius: 5,
      canopyStart: 0,
      trees: [
        { id: 'a', x: 100, y: 100, height: 60 },
        { id: 'b', x: 400, y: 400, height: 60 },
      ],
      boulders: [],
      cabin: { x: 160, y: 100, width: 40, depth: 40, height: 40 },
    };
    const state = stateOf(clearing);
    const shot = solveBestShot(state, solver);
    expect(shot).toMatchObject({ trees: 1, logs: 1, cabin: false });
    if (shot) expectHolds(state, shot);
    expect(solveBestShot({ ...state, standing: new Set() }, solver)).toBeUndefined();
  });

  it('breaks a tie on logs by what the chain forages', () => {
    const plan = generateClearing(wc, 21, 5);
    const forage = seedForage(plan.clearing, wc.forage, 21);
    const state: SolveState = {
      ...stateOf(plan.clearing),
      forage: { forage, rules: wc.forage, paid: new Set() },
    };
    const shot = solveBestShot(state, solver);
    const plain = solveBestShot(stateOf(plan.clearing), solver);
    expect(shot?.held).toBe(plain?.held);
    expect(shot?.drops ?? 0).toBeGreaterThanOrEqual(0);
    // Already-foraged things pay nothing again.
    const paid = new Set([
      ...[...forage.trees.keys()].map((id) => `tree:${id}`),
      ...[...forage.boulders.keys()].map((id) => `boulder:${id}`),
      ...forage.patches.map((patch) => `patch:${patch.id}`),
    ]);
    const paidState: SolveState = { ...state, forage: { forage, rules: wc.forage, paid } };
    expect(solveBestShot(paidState, solver)?.drops).toBe(0);
  });

  it('stays within its budget, and still answers when the budget is tiny', () => {
    const state = stateOf(generateClearing(wc, 9, 40).clearing);
    const shot = solveBestShot(state, { ...solver, maxEvaluations: 50 });
    expect(shot).toBeDefined();
    expect(shot?.evaluations).toBeLessThanOrEqual(50);
  });
});

function setup(clearing: Clearing = firstClearing, seed = 7) {
  const { logger, sink } = testLogger();
  const events: RoundEvent[] = [];
  let banked = 0;
  const round = new WoodcuttingRound(
    clearing,
    {
      logger,
      feel: () => wc.feel,
      chainExponent: wc.chainExponent,
      bank: (batches) => {
        banked += batches;
        return batches;
      },
      onEvent: (event) => events.push(event),
      view: 'test',
      stars: { par: 20, ...wc.stars, bonus: wc.starBonus },
    },
    seed,
  );
  return { round, sink, logger, events, banked: () => banked };
}

/** Chops at full pull, on the yellow every time, until the tree falls, then lets it all land. */
function chopAndLand(round: WoodcuttingRound) {
  round.chop();
  while (round.phase.kind === 'chop') {
    const phase = round.phase;
    round.grab();
    round.setPull(1);
    round.tick(phase.target / wc.feel.meterSpeed);
    round.releaseAxe();
    round.tick(wc.feel.swingSeconds);
  }
  for (let i = 0; i < 400 && round.phase.kind === 'falling'; i++) round.tick(0.05);
}

describe('WoodcuttingRound 💡 and starting over', () => {
  it('the 💡 aims the best shot, which then banks what it said, with no star bonus', async () => {
    const { round, sink, logger, events } = setup();
    const shot = round.bestShot(solver);
    expect(shot).toBeDefined();
    if (!shot) return;
    // Solved once per board.
    expect(round.bestShot(solver)).toBe(shot);
    round.reveal(shot);
    expect(round.revealed).toBe(true);
    expect(round.phase).toMatchObject({ kind: 'aim', tree: shot.tree, angle: shot.angle });
    expect(round.canChop).toBe(true);
    expect(events).toContainEqual({ type: 'reveal', shot });
    await logger.flush();
    expect(sink.events.some((event) => event.type === 'woodcutting.reveal')).toBe(true);
    chopAndLand(round);
    expect(round.logs).toBe(shot.logs);
    expect(round.stars).toBeGreaterThan(0);
    expect(round.starBonus).toBe(0);
    // A new board: a new shot (or none).
    expect(round.bestShot(solver)).not.toBe(shot);
  });

  it('the opening shot is the clearing as it started, whatever has fallen since', () => {
    const { round } = setup();
    const opening = round.openingShot(solver);
    const shot = round.bestShot(solver);
    expect(opening).toEqual(shot);
    if (!shot) return;
    round.reveal(shot);
    chopAndLand(round);
    expect(round.openingShot(solver)).toEqual(opening);
  });

  it('starting over stands every tree back up, from the same seed, and says what it had banked', async () => {
    const plan = generateClearing(wc, 31, HAZARDS);
    const { round, sink, logger, events } = setup(plan.clearing, 99);
    expect(round.phase.kind).toBe('pick');
    const shot = round.bestShot(solver);
    if (!shot) throw new Error('No shot');
    round.reveal(shot);
    chopAndLand(round);
    const logs = round.logs;
    expect(logs).toBeGreaterThan(0);
    expect(round.canRestart).toBe(true);
    const banked = round.restart();
    expect(banked).toEqual({ logs, bonusLogs: 0, drops: [], felled: shot.trees });
    expect(events).toContainEqual({ type: 'restart', banked });
    expect(round.logs).toBe(0);
    expect(round.felled).toBe(0);
    expect(round.stars).toBe(0);
    expect(round.standing).toEqual(all(plan.clearing));
    expect(round.clearing).toBe(round.startClearing);
    expect(round.phase.kind).toBe('pick');
    // The 💡 stays used: the clearing's been shown.
    expect(round.revealed).toBe(true);
    await logger.flush();
    const ends = sink.events.filter((event) => event.type === 'woodcutting.roundEnd');
    expect(ends.at(-1)?.data).toMatchObject({ reason: 'restart' });
    expect(sink.events.filter((event) => event.type === 'woodcutting.roundStart')).toHaveLength(2);
    // The same shot again does the same.
    expect(round.bestShot(solver)).toEqual(shot);
  });

  it('neither the 💡 nor starting over while a chain is falling', () => {
    const { round } = setup();
    const shot = round.bestShot(solver);
    if (!shot) throw new Error('No shot');
    round.reveal(shot);
    round.chop();
    while (round.phase.kind === 'chop') {
      const phase = round.phase;
      round.grab();
      round.setPull(1);
      round.tick(phase.target / wc.feel.meterSpeed);
      round.releaseAxe();
      round.tick(wc.feel.swingSeconds);
    }
    expect(round.phase.kind).toBe('falling');
    expect(round.canRestart).toBe(false);
    expect(round.restart()).toBeUndefined();
    expect(round.canReveal).toBe(false);
  });
});
