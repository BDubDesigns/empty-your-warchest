import { roundStars, Rng, type EventLogger } from '../../../core';
import type { Crop, Farming, FarmingFeel } from '../../../data';
import { Cover, type PlotPoint } from './cover';
import { Dig, type DigEvent, type DigTool } from './dig';
import { Sweep, type SweepEvent, type SweepResult } from './sweep';

/** Where a round at a plot is: digging, dropping the seeds in, covering them, watering, or done. */
export type RoundPhase = 'dig' | 'sow' | 'cover' | 'water' | 'done';

export type RoundEndReason = 'done' | 'leave';

/** How a round at a plot went. */
export interface PlotRoundResult {
  plot: number;
  crop: string;
  /** Seeds that went in (0 if it was left before any did: nothing is planted). */
  seeds: number;
  stars: number;
  hole: { size: number; target: number; inBand: boolean };
  water: SweepResult | undefined;
  seconds: number;
  reason: RoundEndReason;
}

/** Things a view plays effects for. */
export type RoundEvent =
  | DigEvent
  | SweepEvent
  | { type: 'phase'; phase: RoundPhase }
  | { type: 'seed'; index: number }
  | { type: 'push'; heap: number; amount: number }
  | ({ type: 'end' } & PlotRoundResult);

export interface RoundHooks {
  logger: EventLogger;
  /** The Farming level, for the logs. */
  level: number;
  /** Plants the plot (when seeds went in), with the round's stars. */
  record: (result: PlotRoundResult) => void;
  onEvent?: (event: RoundEvent) => void;
}

/**
 * One round at one plot (Farming 2.0), without any rendering: dig the hole to its ring (a target
 * picked by the seeded RNG), drop the seeds in, swipe the dug dirt back over them, and sweep the
 * can over the mound. Stars: 1 for planting at all, one more for a hole that ended in its band,
 * one more for a good watering. The same inputs at the same times play out the same.
 */
export class PlotRound {
  readonly rules: Farming;
  /** The feel, fixed for the round (sliders apply from the next one). */
  readonly feel: FarmingFeel;
  readonly plot: number;
  readonly crop: Crop;
  /** Seeds that go in (the most a hole takes at this level, or all there are). */
  readonly seeds: number;
  readonly dig: Dig;
  phase: RoundPhase = 'dig';
  /** Seeds dropped in so far. */
  sown = 0;
  cover: Cover | undefined;
  sweep: Sweep | undefined;
  result: PlotRoundResult | undefined;
  /** Seconds into the round. */
  now = 0;
  readonly #hooks: RoundHooks;
  #phaseAt = 0;

  constructor(
    rules: Farming,
    feel: FarmingFeel,
    plot: { plot: number; crop: Crop; seeds: number },
    seed: number | string,
    hooks: RoundHooks,
  ) {
    this.rules = rules;
    this.feel = { ...feel };
    this.plot = plot.plot;
    this.crop = plot.crop;
    this.seeds = plot.seeds;
    this.#hooks = hooks;
    const { target } = rules.dig;
    const size = new Rng(seed).range(target.min, target.max);
    this.dig = new Dig(rules.dig, this.feel, size, (event) => {
      hooks.onEvent?.(event);
      if (event.type === 'kick') return;
      if (event.type === 'state') {
        hooks.logger.log('farming.holeState', {
          plot: this.plot,
          state: event.state,
          size: round3(event.size),
          tool: this.dig.tool,
          at: round3(this.now),
        });
      }
    });
    hooks.logger.log('farming.roundStart', {
      kind: 'plant',
      level: hooks.level,
      plot: this.plot,
      crop: this.crop.id,
      seeds: this.seeds,
      target: round3(this.dig.target),
      band: [round3(this.dig.low), round3(this.dig.high)],
      floor: round3(this.dig.floor),
      feel: this.feel,
    });
  }

  /** The mound's radius once covered (m): `moundScale` times the hole's. */
  get moundRadius(): number {
    return (
      Math.max(this.dig.size, this.dig.target * this.rules.dig.minToPlant) *
      this.rules.water.moundScale
    );
  }

  // Digging

  setTool(tool: DigTool): void {
    if (this.phase !== 'dig' || !this.dig.setTool(tool)) return;
    this.#hooks.logger.log('farming.tool', {
      plot: this.plot,
      tool,
      size: round3(this.dig.size),
      at: round3(this.now),
    });
  }

  /** The finger's down on the soil (digging, kicking back, or pouring) or up. */
  hold(on: boolean): void {
    if (this.phase !== 'dig') return;
    if (on === this.dig.holding) return;
    this.dig.hold(on);
    const hold = !on ? this.dig.lastHold : undefined;
    if (!hold) return;
    this.#hooks.logger.log(hold.tool === 'boot' ? 'farming.kick' : 'farming.dig', {
      plot: this.plot,
      tool: hold.tool,
      at: round3(hold.at),
      seconds: round3(hold.seconds),
      from: round3(hold.from),
      to: round3(hold.to),
      state: this.dig.state,
    });
  }

  /** Done digging: the hole's result stands and the seeds go in next. False if it's too small. */
  finishDig(): boolean {
    if (this.phase !== 'dig' || !this.dig.canPlant) return false;
    this.hold(false);
    const { dig } = this;
    this.#hooks.logger.log('farming.hole', {
      plot: this.plot,
      size: round3(dig.size),
      target: round3(dig.target),
      error: round3(dig.size - dig.target),
      inBand: dig.state === 'band',
      state: dig.state,
      seconds: round3(this.now - this.#phaseAt),
      holds: dig.holds.length,
      kicks: dig.holds.filter((hold) => hold.tool === 'boot').length,
      switches: dig.switches,
      shovelSeconds: round3(toolSeconds(dig, 'shovel')),
      spadeSeconds: round3(toolSeconds(dig, 'spade')),
      bootSeconds: round3(toolSeconds(dig, 'boot')),
    });
    this.#to('sow');
    return true;
  }

  // Sowing

  /** Drops the next seed in; the last one moves on to covering. */
  dropSeed(): boolean {
    if (this.phase !== 'sow' || this.sown >= this.seeds) return false;
    this.#hooks.onEvent?.({ type: 'seed', index: this.sown });
    this.sown++;
    if (this.sown >= this.seeds) {
      this.#hooks.logger.log('farming.sow', {
        plot: this.plot,
        crop: this.crop.id,
        seeds: this.sown,
        seconds: round3(this.now - this.#phaseAt),
      });
      this.cover = new Cover(this.rules.cover, this.dig.size, this.feel.pushPerMetre);
      this.#to('cover');
    }
    return true;
  }

  // Covering

  /** The finger moved over the plot (m from the hole's middle): pushes dirt in. */
  push(from: PlotPoint, to: PlotPoint): number {
    const cover = this.cover;
    if (this.phase !== 'cover' || !cover) return 0;
    const heap = cover.heapAt(from);
    const moved = cover.push(from, to);
    if (moved > 0) this.#hooks.onEvent?.({ type: 'push', heap, amount: moved });
    if (cover.covered) {
      this.#hooks.logger.log('farming.cover', {
        plot: this.plot,
        filled: round3(cover.filled),
        pushes: cover.pushes,
        seconds: round3(this.now - this.#phaseAt),
      });
      this.sweep = new Sweep(this.rules.water, this.feel, this.moundRadius, (event) => {
        this.#hooks.onEvent?.(event);
      });
      this.#to('water');
    }
    return moved;
  }

  // Watering

  /** Where the can's spout is (m from the mound's middle), and whether it's pouring. */
  aim(spout: PlotPoint | undefined, pouring: boolean): void {
    if (this.phase === 'water') this.sweep?.aim(spout, pouring);
  }

  /** Done watering (once enough is wet): the round ends and the plot's planted. */
  finishWater(): boolean {
    if (this.phase !== 'water' || !this.sweep?.ready) return false;
    this.#end('done');
    return true;
  }

  /** Runs the round on by `dt` seconds. */
  tick(dt: number): void {
    if (this.phase === 'done') return;
    const step = Math.max(dt, 0);
    this.now += step;
    if (this.phase === 'dig') this.dig.tick(step);
    if (this.phase === 'water') this.sweep?.tick(step);
  }

  /**
   * Leaving mid-round: once seeds are in, the plot is planted with the stars earned so far (the
   * hole's; the watering's only if it was finished). Before that, nothing is planted or spent.
   */
  exit(): void {
    this.#end('leave');
  }

  #to(phase: RoundPhase): void {
    this.phase = phase;
    this.#phaseAt = this.now;
    this.#hooks.onEvent?.({ type: 'phase', phase });
  }

  #end(reason: RoundEndReason): void {
    if (this.phase === 'done') return;
    const leftAt = this.phase;
    this.hold(false);
    const water = this.phase === 'water' && reason === 'done' ? this.sweep?.finish() : undefined;
    const inBand = this.dig.state === 'band' && leftAt !== 'dig';
    const stars = roundStars(inBand, water?.good === true);
    const seeds = leftAt === 'dig' ? 0 : this.sown;
    const result: PlotRoundResult = {
      plot: this.plot,
      crop: this.crop.id,
      seeds,
      stars,
      hole: { size: this.dig.size, target: this.dig.target, inBand },
      water,
      seconds: this.now,
      reason,
    };
    this.result = result;
    this.phase = 'done';
    if (water) {
      this.#hooks.logger.log('farming.water', {
        kind: 'plant',
        plot: this.plot,
        ...waterLog(water),
      });
    }
    this.#hooks.logger.log('farming.stars', {
      plot: this.plot,
      crop: this.crop.id,
      stars: seeds > 0 ? stars : 0,
      hole: inBand,
      water: water?.good ?? false,
      seeds,
      seconds: round3(this.now),
      reason,
      leftAt,
    });
    if (seeds > 0) this.#hooks.record(result);
    this.#hooks.onEvent?.({ type: 'end', ...result });
  }
}

/** How a re-watering went. */
export interface RewaterResult {
  plot: number;
  water: SweepResult;
  reason: RoundEndReason;
}

export interface RewaterHooks {
  logger: EventLogger;
  level: number;
  /** Records the re-watering (only when it was finished). */
  record: (result: RewaterResult) => void;
  onEvent?: (event: SweepEvent | ({ type: 'end' } & RewaterResult)) => void;
}

/**
 * Re-watering a growing plot (optional, past half its growing): the same sweep over its mound.
 * Finishing it (once enough is wet) adds the data's bonus crop; leaving first adds nothing.
 */
export class RewaterRound {
  readonly rules: Farming;
  readonly feel: FarmingFeel;
  readonly plot: number;
  readonly sweep: Sweep;
  result: RewaterResult | undefined;
  readonly #hooks: RewaterHooks;

  constructor(
    rules: Farming,
    feel: FarmingFeel,
    plot: { plot: number; crop: string; radius: number },
    hooks: RewaterHooks,
  ) {
    this.rules = rules;
    this.feel = { ...feel };
    this.plot = plot.plot;
    this.#hooks = hooks;
    this.sweep = new Sweep(rules.water, this.feel, plot.radius, (event) => {
      hooks.onEvent?.(event);
    });
    hooks.logger.log('farming.roundStart', {
      kind: 'rewater',
      level: hooks.level,
      plot: plot.plot,
      crop: plot.crop,
      radius: round3(plot.radius),
      feel: this.feel,
    });
  }

  get phase(): 'water' | 'done' {
    return this.result ? 'done' : 'water';
  }

  aim(spout: PlotPoint | undefined, pouring: boolean): void {
    this.sweep.aim(spout, pouring);
  }

  tick(dt: number): void {
    this.sweep.tick(dt);
  }

  finish(): boolean {
    if (this.result || !this.sweep.ready) return false;
    this.#end('done');
    return true;
  }

  exit(): void {
    if (!this.result) this.#end('leave');
  }

  #end(reason: RoundEndReason): void {
    const water = this.sweep.finish();
    const result: RewaterResult = { plot: this.plot, water, reason };
    this.result = result;
    this.#hooks.logger.log('farming.water', {
      kind: 'rewater',
      plot: this.plot,
      reason,
      ...waterLog(water),
    });
    if (reason === 'done') this.#hooks.record(result);
    this.#hooks.onEvent?.({ type: 'end', ...result });
  }
}

/** A watering's numbers for the log. */
function waterLog(water: SweepResult) {
  return {
    good: water.good,
    share: round3(water.share),
    coverage: round3(water.coverage),
    cells: water.cells,
    inBand: water.inBand,
    dry: water.dry,
    soaked: water.soaked,
    puddles: water.puddles,
    seconds: round3(water.seconds),
    pouring: round3(water.pouring),
    poured: round3(water.poured),
    spilled: round3(water.spilled),
  };
}

function toolSeconds(dig: Dig, tool: DigTool): number {
  return dig.holds
    .filter((hold) => hold.tool === tool)
    .reduce((sum, hold) => sum + hold.seconds, 0);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
