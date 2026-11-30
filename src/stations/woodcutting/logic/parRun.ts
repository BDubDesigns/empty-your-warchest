import { EventLogger, type EventSink } from '../../../core';
import type { GameData, WoodcuttingParRun } from '../../../data';
import type { ClearingPlan, ParShot } from './generate';
import { WoodcuttingRound, type RoundEvent } from './round';

/** Where the par run's own round logs go: nowhere (its play would read as a real round's). */
const DISCARD: EventSink = {
  append: () => Promise.resolve(),
  readAll: () => Promise.resolve([]),
};

/** Where the par run is: showing a shot's aim, its chain falling, the beat after, or done. */
export type ParRunStage = 'aim' | 'falling' | 'gap' | 'done';

/**
 * The par run: par's shots (see `clearingParPlan`) played on a round of their own, for watching
 * only. Its round banks nothing anywhere (its `bank` hook only counts); this drives it, shot by
 * shot, at the chosen speed, and can pause it or skip to the next shot. No rendering here.
 */
export class ParRun {
  readonly round: WoodcuttingRound;
  readonly shots: readonly ParShot[];
  stage: ParRunStage = 'aim';
  paused = false;
  #rules: WoodcuttingParRun;
  #speedIndex = 0;
  /** Which shot is up (0-based): the one aiming or falling, or the next after the gap. */
  #index = 0;
  /** Round time the stage started. */
  #since: number;

  constructor(round: WoodcuttingRound, shots: readonly ParShot[], rules: WoodcuttingParRun) {
    this.round = round;
    this.shots = shots;
    this.#rules = rules;
    this.#since = round.now;
    this.#aim();
  }

  /** How fast it plays now (1 is the round's own fall timing). */
  get speed(): number {
    return this.#rules.speeds[this.#speedIndex] ?? 1;
  }

  /** The next speed in the cycle (back to the first after the last). Returns the new speed. */
  cycleSpeed(): number {
    this.#speedIndex = (this.#speedIndex + 1) % this.#rules.speeds.length;
    return this.speed;
  }

  /** The shot up now, 1-based (the last one once it's done). */
  get shotNumber(): number {
    return Math.min(this.#index + 1, this.shots.length);
  }

  get done(): boolean {
    return this.stage === 'done';
  }

  /** Logs the par run has banked so far (its own count: nothing reaches the warchest). */
  get logs(): number {
    return this.round.logs;
  }

  /** Pauses or plays it. Returns whether it's paused now. */
  togglePause(): boolean {
    if (!this.done) this.paused = !this.paused;
    return this.paused;
  }

  /** Real seconds pass: the round's time moves on at the chosen speed (none while paused). */
  tick(dt: number): void {
    if (this.paused || this.done) return;
    this.round.tick(dt * this.speed);
    this.#advance();
  }

  /**
   * Skip to the next tree: the current shot's chain is down at once (where the rules put it, not
   * where the animation was), and the next shot's aim shows.
   */
  skip(): void {
    if (this.done) return;
    if (this.stage === 'aim') this.#fell();
    if (this.stage === 'falling') this.round.finishChain();
    this.#next();
  }

  #advance(): void {
    const round = this.round;
    const since = round.now - this.#since;
    if (this.stage === 'aim' && since >= this.#rules.aimSeconds) this.#fell();
    else if (this.stage === 'falling' && round.phase.kind !== 'falling') this.#enter('gap');
    else if (this.stage === 'gap' && since >= this.#rules.gapSeconds) this.#next();
  }

  #fell(): void {
    const shot = this.shots[this.#index];
    if (!shot) {
      this.#enter('done');
      return;
    }
    this.round.fellAt(shot.tree, shot.angle);
    this.#enter(this.round.phase.kind === 'falling' ? 'falling' : 'gap');
  }

  /** On to the next shot, or done after the last. */
  #next(): void {
    this.#index++;
    this.#aim();
  }

  #aim(): void {
    const shot = this.shots[this.#index];
    if (!shot) {
      this.paused = false;
      this.#enter('done');
      return;
    }
    this.round.showAim(shot.tree, shot.angle);
    this.#enter('aim');
  }

  #enter(stage: ParRunStage): void {
    this.stage = stage;
    this.#since = this.round.now;
  }
}

/**
 * The par run for a round's clearing, or undefined when it has none (a tutorial). It starts from
 * the clearing as the round did, every tree standing and the boulders where they began, with the
 * data's own feel (not live tuning or fast fall), the same as par was worked out with. Its bank
 * only counts: nothing reaches the warchest, the XP or the save, and nothing is foraged.
 */
export function startParRun(
  plan: ClearingPlan,
  woodcutting: GameData['woodcutting'],
  onEvent?: (event: RoundEvent) => void,
): ParRun | undefined {
  if (!plan.parRun || plan.tutorial) return undefined;
  const round = new WoodcuttingRound(
    plan.clearing,
    {
      logger: new EventLogger(DISCARD, { now: () => 0 }, 'par-run'),
      feel: () => woodcutting.feel,
      chainExponent: woodcutting.chainExponent,
      bank: (batches) => batches,
      ...(onEvent && { onEvent }),
      view: 'parRun',
    },
    plan.seed ?? 0,
  );
  return new ParRun(round, plan.parRun, woodcutting.parRun);
}
