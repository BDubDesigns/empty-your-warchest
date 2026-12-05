import { describe, expect, it } from 'vitest';
import {
  Inventory,
  ManualClock,
  MemoryStore,
  SAVE_VERSION,
  SaveStore,
  type GameState,
  type LoadResult,
} from '../src/core';
import { data, dataWith } from './helpers';

const state: GameState = {
  inventory: [
    { item: 'log', count: 7 },
    { item: 'spear', count: 5 },
  ],
  skills: {
    woodcutting: 1_154,
    splitting: 83,
    firemaking: 40,
    command: 0,
    alchemy: 0,
    archery: 0,
    fletching: 0,
    farming: 0,
  },
  lastSeenAt: 5_000,
  work: {
    crew: { tree_line: 1, workbench: 2, fire_pit: 0 },
    carry: { fell_tree: 0.5 },
    minimums: {},
    piles: { tree_line: [{ item: 'log', count: 3 }] },
    xp: { tree_line: 15 },
  },
  farm: {
    minutes: 42,
    plots: [
      { planting: { crop: 'woad', plantedAt: 40, seeds: 2, stars: 2, by: 'player' } },
      { pin: 'sunflower', worker: true },
    ],
  },
  tiers: { workbench: 2, cauldron: 1, fletchers_bench: 1, war_tent: 1, fire_pit: 1 },
  done: ['tutorial.woodcutting'],
  revealed: {
    woodcutting: 10,
    splitting: 2,
    firemaking: 1,
    command: 1,
    alchemy: 1,
    archery: 1,
    fletching: 1,
    farming: 1,
  },
  hintRounds: { woodcutting3d: 4, firemaking: 1 },
};

function discardReason(result: LoadResult): string {
  if (result.status !== 'discarded')
    throw new Error(`Expected a discarded save, got ${result.status}`);
  return result.reason;
}

function setup(source = data) {
  const store = new MemoryStore();
  const clock = new ManualClock(10_000);
  return { store, clock, saves: new SaveStore(store, source, clock) };
}

describe('save/load', () => {
  it('starts fresh when there is no save', () => {
    const { saves } = setup();
    const result = saves.load();
    expect(result.status).toBe('new');
    expect(result.state).toEqual({
      // The starting stock in data (a brewing kit).
      inventory: data.newGame.inventory,
      skills: {
        woodcutting: 0,
        splitting: 0,
        firemaking: 0,
        command: 0,
        alchemy: 0,
        archery: 0,
        fletching: 0,
        farming: 0,
      },
      lastSeenAt: 10_000,
      work: {
        crew: {
          tree_line: 1,
          workbench: 1,
          fire_pit: 1,
          hunting_stand: 0,
          fletchers_bench: 0,
        },
        carry: {},
        minimums: {},
        piles: {},
        xp: {},
      },
      farm: { minutes: 0, plots: [] },
      // Every inside station at tier 1.
      tiers: { workbench: 1, cauldron: 1, fletchers_bench: 1, war_tent: 1, fire_pit: 1 },
      done: [],
      revealed: {},
      hintRounds: {},
    });
  });

  it('loads a save from before station tiers with every station at tier 1', () => {
    const { store, saves } = setup();
    const older: Partial<GameState> = { ...state };
    delete older.tiers;
    store.set('warchest.save', JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: older }));
    const result = saves.load();
    expect(result.status).toBe('loaded');
    expect(result.state.tiers).toEqual({
      workbench: 1,
      cauldron: 1,
      fletchers_bench: 1,
      war_tent: 1,
      fire_pit: 1,
    });
  });

  it("fits a saved tier the data doesn't have: past the top to the top, an unknown station dropped", () => {
    const { store, saves } = setup();
    store.set(
      'warchest.save',
      JSON.stringify({
        version: SAVE_VERSION,
        savedAt: 1,
        state: { ...state, tiers: { workbench: 9, sawmill: 2 } },
      }),
    );
    const result = saves.load();
    expect(result.status).toBe('loaded');
    expect(result.state.tiers.workbench).toBe(2);
    expect(result.state.tiers).not.toHaveProperty('sawmill');
    expect(result.state.tiers.fire_pit).toBe(1);
  });

  it('loads a save from before hints faded as no rounds played anywhere', () => {
    const { store, saves } = setup();
    const older: Partial<GameState> = { ...state };
    delete older.hintRounds;
    store.set('warchest.save', JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: older }));
    expect(saves.load()).toEqual({ status: 'loaded', state: { ...state, hintRounds: {} } });
  });

  it('discards a save whose hint rounds do not fit', () => {
    const { store, saves } = setup();
    const bad = { ...state, hintRounds: { firemaking: -1 } };
    store.set('warchest.save', JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: bad }));
    expect(saves.load().status).toBe('discarded');
  });

  it('loads a save from before the level-up reveal as revealed up to its levels', () => {
    const { store, saves } = setup();
    const older: Partial<GameState> = { ...state };
    delete older.revealed;
    store.set('warchest.save', JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: older }));
    expect(saves.load()).toEqual({ status: 'loaded', state: { ...state, revealed: {} } });
  });

  it('loads a save from before one-time flags existed', () => {
    const { store, saves } = setup();
    const older: Partial<GameState> = { ...state };
    delete older.done;
    store.set('warchest.save', JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: older }));
    expect(saves.load()).toEqual({ status: 'loaded', state: { ...state, done: [] } });
  });

  it('merges the quality tiers of a save from before tiers were removed', () => {
    const { store, saves } = setup();
    const tiered = {
      ...state,
      inventory: [
        { item: 'spear', count: 2, quality: 'poor' },
        { item: 'spear', count: 3, quality: 'perfect' },
      ],
    };
    store.set(
      'warchest.save',
      JSON.stringify({ version: SAVE_VERSION, savedAt: 1, state: tiered }),
    );
    const result = saves.load();
    expect(result.status).toBe('loaded');
    expect(new Inventory(data, result.state.inventory).count('spear')).toBe(5);
  });

  it('round-trips the full state', () => {
    const { saves } = setup();
    saves.save(state);
    expect(saves.load()).toEqual({ status: 'loaded', state });
  });

  it('survives a second round trip unchanged', () => {
    const { store, saves } = setup();
    saves.save(state);
    const first = store.get('warchest.save');
    const loaded = saves.load();
    saves.save(loaded.state);
    expect(store.get('warchest.save')).toBe(first);
  });

  it('discards a corrupt save', () => {
    const { store, saves } = setup();
    store.set('warchest.save', '{not json');
    const result = saves.load();
    expect(result.status).toBe('discarded');
    expect(result.state.inventory).toEqual(data.newGame.inventory);
  });

  it('discards a save from another version', () => {
    const { store, saves } = setup();
    store.set('warchest.save', JSON.stringify({ version: SAVE_VERSION + 1, savedAt: 0, state }));
    const result = saves.load();
    expect(discardReason(result)).toContain('version');
  });

  it('discards a save that no longer fits the data', () => {
    const { store, saves } = setup();
    saves.save(state);
    // Spears become pikes everywhere in data, so the save's spears no longer exist.
    const changed = dataWith((raw) => {
      Object.assign(raw, JSON.parse(JSON.stringify(raw).replaceAll('"spear"', '"pike"')));
    });
    const withoutSpears = new SaveStore(store, changed, new ManualClock(0));
    expect(discardReason(withoutSpears.load())).toContain('spear');
  });

  it('discards a save when the skills in data change', () => {
    const { store, saves } = setup();
    saves.save(state);
    const withMining = dataWith((raw) => {
      raw.skills.push({ id: 'mining', name: 'Mining' });
    });
    const result = new SaveStore(store, withMining, new ManualClock(0)).load();
    expect(discardReason(result)).toContain('mining');
  });

  it('reset deletes the save', () => {
    const { store, saves } = setup();
    saves.save(state);
    saves.reset();
    expect(store.get('warchest.save')).toBeNull();
    expect(saves.load().status).toBe('new');
  });
});
