import { describe, expect, it } from 'vitest';
import {
  boulderRules,
  generateClearing,
  seedForage,
  solveBestShot,
  type SolveState,
} from '../src/stations/woodcutting';
import { data } from './helpers';

/**
 * How long the 💡 solver takes on generated clearings at every unlock level (and the biggest
 * clearings, level 40), next to generating the clearing itself (which already runs on the phone
 * at every round start). Off in CI (timings there mean nothing); run it from the repo root with
 *   WOOD_BENCH=1 npx vitest run tests/woodcuttingSolverBench.test.ts
 */
const wc = data.woodcutting;
const SEEDS = 60;

const percentile = (sorted: number[], share: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;

describe.runIf(process.env.WOOD_BENCH)('woodcutting solver bench', () => {
  it('times a solve at every unlock level', () => {
    const rows: string[] = [
      'level trees  solve median / p95 / max ms  evaluations max  generate median ms',
    ];
    for (const level of [1, 5, 10, 15, 30, 40]) {
      const generated: number[] = [];
      const states: SolveState[] = [];
      for (let seed = 1; seed <= SEEDS; seed++) {
        const t0 = performance.now();
        const plan = generateClearing(wc, seed * 7919, level);
        generated.push(performance.now() - t0);
        states.push({
          clearing: plan.clearing,
          standing: new Set(plan.clearing.trees.map((tree) => tree.id)),
          rules: boulderRules(wc),
          chainExponent: wc.chainExponent,
          ...(plan.forage && {
            forage: {
              forage: seedForage(plan.clearing, wc.forage, seed),
              rules: wc.forage,
              paid: new Set<string>(),
            },
          }),
        });
      }
      // Warm the JIT first, as a phone has by the time anyone taps the 💡.
      for (const state of states.slice(0, 10)) solveBestShot(state, wc.solver);
      const times: number[] = [];
      let evaluations = 0;
      for (const state of states) {
        const t0 = performance.now();
        const shot = solveBestShot(state, wc.solver);
        times.push(performance.now() - t0);
        evaluations = Math.max(evaluations, shot?.evaluations ?? 0);
        expect(shot).toBeDefined();
      }
      times.sort((a, b) => a - b);
      generated.sort((a, b) => a - b);
      const trees = states.map((state) => state.clearing.trees.length);
      rows.push(
        [
          String(level).padStart(5),
          `${String(Math.min(...trees))}-${String(Math.max(...trees))}`.padStart(6),
          `${percentile(times, 0.5).toFixed(1)} / ${percentile(times, 0.95).toFixed(1)} / ${(times[times.length - 1] ?? 0).toFixed(1)}`.padStart(
            27,
          ),
          String(evaluations).padStart(16),
          percentile(generated, 0.5).toFixed(0).padStart(19),
        ].join(' '),
      );
    }
    process.stdout.write(`${rows.join('\n')}\n`);
  }, 600_000);
});
