import { digTools, type Farming, type FarmingFeel } from '../../../data';

export type DigTool = (typeof digTools)[number];

/** The hole against its ring: short of the band, in it, or dug past it. */
export type HoleState = 'under' | 'band' | 'over';

/** Things a view plays effects for while digging. */
export type DigEvent =
  | { type: 'scoop'; tool: DigTool; size: number }
  | { type: 'kick'; size: number }
  /** The hole's state changed (into its band, or past it, or back under). */
  | { type: 'state'; state: HoleState; size: number }
  /** The boot can't kick any more back: the hole's at its floor. */
  | { type: 'floor'; size: number };

/** One stretch of holding the finger down with one tool. */
export interface DigHold {
  tool: DigTool;
  at: number;
  seconds: number;
  from: number;
  to: number;
}

/**
 * Digging one hole, without any rendering. The hole's `target` radius has a band round it; the
 * player holds a finger down to dig at a steady clip, the shovel fast and the hand spade slow, or
 * with the boot to kick dirt back in, which only ever fills it to `kickUnder` under the target (a
 * bit must be dug out again). The dirt dug out is the pile round the rim: as big as the hole.
 */
export class Dig {
  readonly rules: Farming['dig'];
  readonly feel: FarmingFeel;
  readonly target: number;
  readonly low: number;
  readonly high: number;
  /** The boot fills the hole back to here, no further. */
  readonly floor: number;
  /** The hole's radius now (m). */
  size = 0;
  tool: DigTool = 'shovel';
  /** Seconds of digging, all told. */
  now = 0;
  readonly holds: DigHold[] = [];
  /** Kicks back with the boot, and tool switches. */
  kicks = 0;
  switches = 0;
  #holding = false;
  #hold: DigHold | undefined;
  #scoopIn = 0;
  readonly #onEvent: ((event: DigEvent) => void) | undefined;

  constructor(
    rules: Farming['dig'],
    feel: FarmingFeel,
    target: number,
    onEvent?: (event: DigEvent) => void,
  ) {
    this.rules = rules;
    this.feel = feel;
    this.target = target;
    this.low = target - rules.band;
    this.high = target + rules.band;
    this.floor = Math.max(target - rules.kickUnder, 0);
    this.#onEvent = onEvent;
  }

  get state(): HoleState {
    return holeState(this.size, this.low, this.high);
  }

  /** Whether the seeds can go in: the hole's at least `minToPlant` of its target. */
  get canPlant(): boolean {
    return this.size >= this.target * this.rules.minToPlant - 1e-9;
  }

  /** The dug dirt round the rim, as a share of the most it could be (for the pile's height). */
  get pile(): number {
    return this.size / this.rules.most;
  }

  get holding(): boolean {
    return this.#holding;
  }

  /** Picks a tool (the current hold ends; holding on carries on with the new tool). */
  setTool(tool: DigTool): boolean {
    if (tool === this.tool) return false;
    const holding = this.#holding;
    this.hold(false);
    this.tool = tool;
    this.switches++;
    this.hold(holding);
    return true;
  }

  /** The finger's down (digging or kicking) or up. */
  hold(on: boolean): void {
    if (on === this.#holding) return;
    this.#holding = on;
    if (on) {
      this.#hold = { tool: this.tool, at: this.now, seconds: 0, from: this.size, to: this.size };
      // The first scoop comes a moment after the finger goes down.
      this.#scoopIn = this.feel.scoopSeconds * 0.5;
      return;
    }
    const hold = this.#hold;
    this.#hold = undefined;
    if (!hold) return;
    hold.to = this.size;
    hold.seconds = this.now - hold.at;
    this.holds.push(hold);
  }

  /** The last hold, just ended (for the log). */
  get lastHold(): DigHold | undefined {
    return this.holds[this.holds.length - 1];
  }

  /** Runs time on by `dt` seconds: the hole grows (or the boot fills it) while held. */
  tick(dt: number): void {
    const step = Math.max(dt, 0);
    this.now += step;
    if (!this.#holding) return;
    const before = this.size;
    const state = this.state;
    if (this.tool === 'boot') {
      if (this.size > this.floor) {
        this.size = Math.max(this.size - this.feel.bootRate * step, this.floor);
        if (this.size <= this.floor + 1e-9) this.#onEvent?.({ type: 'floor', size: this.size });
      }
    } else {
      const rate = this.tool === 'shovel' ? this.feel.shovelRate : this.feel.spadeRate;
      this.size = Math.min(this.size + rate * step, this.rules.most);
    }
    if (this.size !== before) {
      this.#scoopIn -= step;
      if (this.#scoopIn <= 0) {
        this.#scoopIn += this.feel.scoopSeconds;
        if (this.tool === 'boot') {
          this.kicks++;
          this.#onEvent?.({ type: 'kick', size: this.size });
        } else {
          this.#onEvent?.({ type: 'scoop', tool: this.tool, size: this.size });
        }
      }
    }
    if (this.#hold) this.#hold.to = this.size;
    const after = this.state;
    if (after !== state) this.#onEvent?.({ type: 'state', state: after, size: this.size });
  }
}

/** A hole's radius against its band. */
export function holeState(size: number, low: number, high: number): HoleState {
  if (size < low - 1e-9) return 'under';
  return size > high + 1e-9 ? 'over' : 'band';
}
