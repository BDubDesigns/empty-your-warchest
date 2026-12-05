import { z } from 'zod';
import type { GameData } from '../data';
import type { Clock } from './clock';
import { checkFarm, copyFarm, newFarm } from './farm';
import { fitTiers } from './stationTiers';
import { startingCrew } from './workers';
import { Inventory } from './inventory';
import { newGameState, type GameState } from './state';
import type { KeyValueStore } from './storage';

/**
 * Bump when GameState's shape changes. There is no save migration before launch:
 * a save from another version, or one that no longer fits the data, is discarded.
 */
export const SAVE_VERSION = 1;
const SAVE_KEY = 'warchest.save';

// Farming 2.0 changed a planting's shape (seeds, stars, who planted it): an older farm with a crop
// in the ground doesn't fit, so that save is discarded (no migrations before launch).
const farmSchema = z.object({
  minutes: z.number().nonnegative(),
  plots: z.array(
    z.object({
      planting: z
        .object({
          crop: z.string(),
          plantedAt: z.number(),
          seeds: z.number().int().positive(),
          stars: z.number().int().min(1).max(3),
          by: z.enum(['player', 'skip', 'worker']),
          rewatered: z.boolean().optional(),
          ripe: z.boolean().optional(),
        })
        .optional(),
      pin: z.string().optional(),
      worker: z.boolean().optional(),
    }),
  ),
});

const saveFileSchema = z.object({
  version: z.number(),
  savedAt: z.number(),
  state: z.object({
    // A stack's old quality tier (removed in M5-0) is dropped on load, so tiers merge.
    inventory: z.array(z.object({ item: z.string(), count: z.number().int().positive() })),
    skills: z.record(z.string(), z.number().nonnegative()),
    lastSeenAt: z.number(),
    // Added after version 1 with a default, so earlier saves still load.
    done: z.array(z.string()).default([]),
    // Added in M6, the same way: a save without it gets the starting crew.
    work: z
      .object({
        crew: z.record(z.string(), z.number().int().nonnegative()),
        carry: z.record(z.string(), z.number().nonnegative()),
        minimums: z.record(z.string(), z.number().int().nonnegative()),
        piles: z
          .record(
            z.string(),
            z.array(z.object({ item: z.string(), count: z.number().int().nonnegative() })),
          )
          .default({}),
        xp: z.record(z.string(), z.number().nonnegative()).default({}),
      })
      .optional(),
    // Added with the farm, the same way: a save without it gets empty plots.
    farm: farmSchema.optional(),
    // Added with station tiers (C2a): a save without them has every station at tier 1, and a
    // station's crew past its tier's slots goes back to the free workers (the Game fits both).
    tiers: z.record(z.string(), z.number().int().positive()).default({}),
    // Added with the level-up reveal: a save without it has seen every level it's reached.
    revealed: z.record(z.string(), z.number().int().positive()).default({}),
    // Added with hints that fade: a save without it has played no rounds anywhere yet.
    hintRounds: z.record(z.string(), z.number().int().nonnegative()).default({}),
  }),
});

export type LoadResult =
  | { status: 'new'; state: GameState }
  | { status: 'loaded'; state: GameState }
  | { status: 'discarded'; state: GameState; reason: string };

/** One save slot. */
export class SaveStore {
  readonly #store: KeyValueStore;
  readonly #data: GameData;
  readonly #clock: Clock;

  constructor(store: KeyValueStore, data: GameData, clock: Clock) {
    this.#store = store;
    this.#data = data;
    this.#clock = clock;
  }

  load(): LoadResult {
    const raw = this.#store.get(SAVE_KEY);
    if (raw === null) return { status: 'new', state: this.#fresh() };
    try {
      return { status: 'loaded', state: this.#parse(raw) };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { status: 'discarded', state: this.#fresh(), reason };
    }
  }

  save(state: GameState): void {
    const file = { version: SAVE_VERSION, savedAt: this.#clock.now(), state };
    this.#store.set(SAVE_KEY, JSON.stringify(file));
  }

  /** Deletes the save and returns a fresh state. */
  reset(): GameState {
    this.#store.remove(SAVE_KEY);
    return this.#fresh();
  }

  #fresh(): GameState {
    return newGameState(this.#data, this.#clock.now());
  }

  #parse(raw: string): GameState {
    const file = saveFileSchema.parse(JSON.parse(raw));
    if (file.version !== SAVE_VERSION) {
      throw new Error(`Save is version ${file.version}; this build uses ${SAVE_VERSION}`);
    }
    // Throws on items that no longer exist in the data.
    const inventory = new Inventory(this.#data, file.state.inventory).stacks();

    // Workers' piles too.
    for (const pile of Object.values(file.state.work?.piles ?? {})) {
      for (const stack of pile) {
        if (!this.#data.items.some((item) => item.id === stack.item)) {
          throw new Error(`Save has a pile of "${stack.item}", which isn't an item`);
        }
      }
    }

    // A plot of a crop the data no longer has.
    const farm = copyFarm(file.state.farm ?? newFarm());
    checkFarm(this.#data, farm);

    const saved = Object.keys(file.state.skills).sort().join(',');
    const current = this.#data.skills
      .map((skill) => skill.id)
      .sort()
      .join(',');
    if (saved !== current) throw new Error(`Save has skills [${saved}]; the data has [${current}]`);

    return {
      inventory,
      skills: file.state.skills,
      lastSeenAt: file.state.lastSeenAt,
      work: file.state.work ?? {
        crew: startingCrew(this.#data),
        carry: {},
        minimums: {},
        piles: {},
        xp: {},
      },
      farm,
      tiers: fitTiers(this.#data, file.state.tiers),
      done: [...new Set(file.state.done)],
      revealed: file.state.revealed,
      hintRounds: file.state.hintRounds,
    };
  }
}
