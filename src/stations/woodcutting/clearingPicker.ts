import type { EventLogger, Game } from '../../core';
import { byId, type WoodcuttingTutorial } from '../../data';
import { generateClearing, tutorialPlan, type ClearingPlan } from './logic/generate';
import { logUnlocks, woodcuttingSkill } from './logic/unlocks';

/** What the next round should play instead of the usual pick; set from the debug menu. */
export type ClearingRequest =
  { kind: 'seed'; seed: number } | { kind: 'tutorial'; tutorial: string };

/**
 * Decides each round's clearing: a guided tutorial when one is due (the first round ever, and the
 * first at the level that unlocks the cabin and boulders), and a new random one every other round.
 * The debug menu can ask for a given seed (to replay a layout) or a tutorial.
 */
export class ClearingPicker {
  readonly #game: Game;
  readonly #logger: EventLogger;
  readonly #newSeed: () => number;
  readonly #listeners = new Set<() => void>();
  #request: ClearingRequest | undefined;
  #current: ClearingPlan | undefined;

  constructor(
    game: Game,
    logger: EventLogger,
    newSeed: () => number = () => (Math.random() * 2 ** 32) >>> 0,
  ) {
    this.#game = game;
    this.#logger = logger;
    this.#newSeed = newSeed;
  }

  /** The clearing being played (or played last), if any. */
  get current(): ClearingPlan | undefined {
    return this.#current;
  }

  get request(): ClearingRequest | undefined {
    return this.#request;
  }

  /** Plays this next round instead (once). */
  requestNext(request: ClearingRequest): void {
    this.#request = request;
    this.#changed();
  }

  /**
   * The tutorial due now, if any: the first one, in data order, the woodcutting level has reached
   * and that hasn't been finished. It plays again until it is.
   */
  get dueTutorial(): WoodcuttingTutorial | undefined {
    const { woodcutting } = this.#game.data;
    const level = this.#game.level(woodcuttingSkill(this.#game.data));
    return woodcutting.tutorials.find(
      (tutorial) => tutorial.level <= level && !this.#game.hasDone(tutorial.done),
    );
  }

  /** The clearing for a new round. */
  next(): ClearingPlan {
    const woodcutting = this.#game.data.woodcutting;
    const request = this.#request;
    this.#request = undefined;
    const tutorial =
      request?.kind === 'tutorial'
        ? byId(woodcutting.tutorials, request.tutorial)
        : request === undefined
          ? this.dueTutorial
          : undefined;
    this.#current = tutorial
      ? tutorialPlan(woodcutting, tutorial.id)
      : generateClearing(
          woodcutting,
          request?.kind === 'seed' ? request.seed : this.#newSeed(),
          this.#game.level(woodcuttingSkill(this.#game.data)),
        );
    this.#changed();
    return this.#current;
  }

  /**
   * A tutorial's last lesson passed: it's done from now on, and its XP reward is given (once, the
   * first time: replaying it from the debug menu gives nothing). Returns the XP given.
   */
  completeTutorial(tutorial: WoodcuttingTutorial): number {
    const game = this.#game;
    const first = !game.hasDone(tutorial.done);
    game.markDone(tutorial.done);
    const xp = first ? tutorial.xp : 0;
    const skill = woodcuttingSkill(game.data);
    const before = game.level(skill);
    if (xp > 0) game.addXp(skill, xp);
    this.#logger.log('woodcutting.tutorialReward', { tutorial: tutorial.id, xp, first });
    logUnlocks(this.#logger, game.data.woodcutting, before, game.level(skill));
    return xp;
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}
