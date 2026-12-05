import type { GameDataInput } from './schema';

// The inside stations' tiers (C2a, Brandon: M13 Build mode). Tier 1 is a small shed (or, for the
// stations in the open, the bare station), tier 2 the bigger wooden building the camp had before
// tiers; stone (after Mining) and metal (after Smithing) come later. Tier 1 takes one worker, tier 2
// two. The outside stations (the tree line, the hunting stand, the farm) get tiers later (C2d):
// they keep `workers.perStation`.
//
// Every cost and level is a first guess, to tune from the `station.upgrade` logs (and again when the
// opening missions are designed). A wooden tier costs what it's built from, logs and staves
// (Brandon, Dec 5: arrows for a woodshed made no sense); stone and metal tiers will cost stone and
// iron. A station's own goods go in only where a builder would use them: the War tent's spears for
// its weapon rack (and, later, the hunting stand's arrows). Each is about a session or two's
// making: a woodcutting round banks about 45 logs and a log splits into about 6 staves. The
// spears are fewer than a good fire pit round (6 to 18), so paying never leaves you nothing to
// siege with.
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
          { item: 'stave', count: 10 },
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
          { item: 'log', count: 20 },
          { item: 'stave', count: 15 },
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
          { item: 'log', count: 15 },
          { item: 'stave', count: 15 },
          { item: 'spear', count: 10 },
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
          { item: 'log', count: 25 },
          { item: 'stave', count: 10 },
        ],
      },
    ],
  },
] satisfies GameDataInput['stationTiers'];
