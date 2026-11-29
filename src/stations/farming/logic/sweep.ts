import type { Farming, FarmingFeel } from '../../../data';
import { MoistureGrid, type MoistureStats } from './moisture';
import type { PlotPoint } from './cover';

/** How a watering went. */
export interface SweepResult extends MoistureStats {
  /** Good: enough of the mound ended in the wet band. */
  good: boolean;
  seconds: number;
  /** Seconds the can was pouring, what it soaked into the mound, and what spilled off it. */
  pouring: number;
  poured: number;
  spilled: number;
}

/** Things a view plays effects for while watering. */
export type SweepEvent =
  | { type: 'pour' }
  | { type: 'stop' }
  /** A cell went past the puddle line. */
  | { type: 'puddle'; cell: number }
  /** Enough of the mound is wet to finish. */
  | { type: 'ready' };

/**
 * Watering a mound ("sweep the soil"), without any rendering: the can pours `pourRate` a second
 * while the finger's down, soaking the cells round its spout (MoistureGrid), so lingering puddles a
 * spot and a missed one stays dry. It's good when `good` of the mound ends in the wet band. The
 * player finishes it once `doneAt` of the mound is wet at all.
 */
export class Sweep {
  readonly rules: Farming['water'];
  readonly grid: MoistureGrid;
  readonly pourRate: number;
  now = 0;
  pouring = 0;
  poured = 0;
  spilled = 0;
  result: SweepResult | undefined;
  #spout: PlotPoint | undefined;
  #on = false;
  #wasPouring = false;
  #ready = false;
  readonly #onEvent: ((event: SweepEvent) => void) | undefined;

  constructor(
    rules: Farming['water'],
    feel: FarmingFeel,
    radius: number,
    onEvent?: (event: SweepEvent) => void,
  ) {
    this.rules = rules;
    this.grid = new MoistureGrid(rules, radius);
    this.pourRate = feel.pourRate;
    this.#onEvent = onEvent;
  }

  /** Where the spout is (from the mound's middle, m; undefined off the field), and if it's pouring. */
  aim(spout: PlotPoint | undefined, pouring: boolean): void {
    if (this.result) return;
    this.#spout = spout;
    this.#on = pouring;
  }

  /** The can is pouring right now. */
  get isPouring(): boolean {
    return !this.result && this.#on && this.#spout !== undefined;
  }

  get spout(): PlotPoint | undefined {
    return this.#spout;
  }

  /** Whether enough of the mound is wet to finish. */
  get ready(): boolean {
    return this.grid.stats().coverage >= this.rules.doneAt - 1e-9;
  }

  tick(dt: number): void {
    if (this.result) return;
    const step = Math.max(dt, 0);
    this.now += step;
    const pouring = this.isPouring;
    if (pouring !== this.#wasPouring) {
      this.#wasPouring = pouring;
      this.#onEvent?.({ type: pouring ? 'pour' : 'stop' });
    }
    const spout = this.#spout;
    if (!pouring || !spout) return;
    const amount = this.pourRate * step;
    this.pouring += step;
    const { soaked, puddled } = this.grid.soak(spout.x, spout.z, amount);
    this.poured += soaked;
    // What the kernel would have put down, had the mound been under all of it.
    this.spilled += Math.max(amount * kernelSum(this.rules.kernel) - soaked, 0);
    for (const cell of puddled) this.#onEvent?.({ type: 'puddle', cell });
    if (!this.#ready && this.ready) {
      this.#ready = true;
      this.#onEvent?.({ type: 'ready' });
    }
  }

  /** Ends the watering as it stands. */
  finish(): SweepResult {
    if (this.result) return this.result;
    const stats = this.grid.stats();
    this.result = {
      ...stats,
      good: stats.share >= this.rules.good - 1e-9,
      seconds: this.now,
      pouring: this.pouring,
      poured: this.poured,
      spilled: this.spilled,
    };
    return this.result;
  }
}

/** The kernel's total over a full spot: the centre cell, and each ring's cells (about 2π·ring). */
function kernelSum(kernel: readonly number[]): number {
  return kernel.reduce(
    (sum, weight, ring) => sum + weight * (ring === 0 ? 1 : Math.PI * 2 * ring),
    0,
  );
}
