import type { GameDataInput } from './schema';

// The inside stations' tiers (C2a, Brandon: M13 Build mode). Tier 1 is a small shed (or, for the
// stations in the open, the bare station), tier 2 the bigger wooden building the camp had before
// tiers; stone (after Mining) and metal (after Smithing) come later. Tier 1 takes one worker, tier 2
// two. The outside stations (the tree line, the hunting stand, the farm) get tiers later (C2d):
// they keep `workers.perStation`.
//
// Every cost and level is a first guess, to tune from the `station.upgrade` logs. Each tier 2 wants
// something from the stations round it, and every cost is about a session or two's making:
// a woodcutting round banks about 45 logs, a log splits into about 6 staves, a fire pit round
// hardens 6 to 18 spears, a hunt of 3 arrows brings 9 feathers, and the new game's quiver is 20
// arrows. Spears only in the War tent's, and fewer than a good fire pit round, so paying it never
// leaves you nothing to siege with.
export const stationTiers = [
  {
    station: 'workbench',
    tiers: [
      { building: 'chopping_shed', slots: 1 },
      {
        building: 'woodshed',
        slots: 2,
        // Brandon's example: the Chopping block's tier 2 needs Splitting 10.
        level: 10,
        cost: [
          { item: 'log', count: 30 },
          { item: 'fletched_arrow', count: 6 },
        ],
      },
    ],
  },
  {
    station: 'cauldron',
    tiers: [
      { building: 'cauldron_pot', slots: 1 },
      {
        building: 'cauldron_fire',
        slots: 2,
        // Brewing pays 75 XP a potion, so Alchemy climbs slowly: level 5 is about five brews.
        level: 5,
        cost: [
          { item: 'log', count: 20 },
          { item: 'stave', count: 10 },
        ],
      },
    ],
  },
  {
    station: 'fletchers_bench',
    tiers: [
      { building: 'fletchers_shed', slots: 1 },
      {
        building: 'fletchers_hut',
        slots: 2,
        level: 8,
        cost: [
          { item: 'stave', count: 12 },
          { item: 'feather', count: 18 },
        ],
      },
    ],
  },
  {
    station: 'war_tent',
    tiers: [
      { building: 'war_tent_small', slots: 1 },
      {
        building: 'war_tent',
        slots: 2,
        // Command comes from sieges, a couple of hundred XP each: level 5 is two or three.
        level: 5,
        cost: [
          { item: 'log', count: 20 },
          { item: 'spear', count: 10 },
          { item: 'feather', count: 9 },
        ],
      },
    ],
  },
  {
    station: 'fire_pit',
    tiers: [
      { building: 'fire_ring', slots: 1 },
      {
        building: 'fire_pit',
        slots: 2,
        level: 8,
        cost: [
          { item: 'log', count: 20 },
          { item: 'stave', count: 20 },
        ],
      },
    ],
  },
] satisfies GameDataInput['stationTiers'];
