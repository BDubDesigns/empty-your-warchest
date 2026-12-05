import type { GameData } from '../data';
import { newFarm, type FarmState } from './farm';
import type { Stack } from './inventory';
import { fitTiers } from './stationTiers';
import { startingCrew, type WorkState } from './workers';

/** Everything that gets saved. */
export interface GameState {
  inventory: Stack[];
  /** Total XP per skill id. */
  skills: Record<string, number>;
  /** When the player was last in the game: time away counts from here. */
  lastSeenAt: number;
  /** The workers: where they are, what they're owed, and what they keep back. */
  work: WorkState;
  /** The farm's plots, and its clock (the workers' time banked so far). */
  farm: FarmState;
  /** Each inside station's tier, by station id (1 the first; a station missing is at tier 1). */
  tiers: Record<string, number>;
  /** One-time things the player has done, e.g. 'tutorial.woodcutting'. */
  done: string[];
  /**
   * The highest level of each skill whose level-up reveal has been shown (or passed with nothing
   * to show), by skill id. A skill missing here counts as revealed up to its level when loaded.
   */
  revealed: Record<string, number>;
  /**
   * Rounds started at each station, by its hint key (see core/hints.ts): a station's how-to hint
   * shows in full for its first few, then waits behind a ?.
   */
  hintRounds: Record<string, number>;
}

export function newGameState(data: GameData, now: number): GameState {
  return {
    inventory: data.newGame.inventory.map((stack) => ({ ...stack })),
    skills: Object.fromEntries(data.skills.map((skill) => [skill.id, 0])),
    lastSeenAt: now,
    work: { crew: startingCrew(data), carry: {}, minimums: {}, piles: {}, xp: {} },
    farm: newFarm(),
    tiers: fitTiers(data),
    done: [],
    revealed: {},
    hintRounds: {},
  };
}
