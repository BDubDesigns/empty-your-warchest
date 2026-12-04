import type { GameDataInput } from './schema';

// The stations, each run by a mini game module (`mechanic`, src/stations/registry.ts) and placed in
// the castle camp by its building (src/data/camp.ts). `icon` and `makes` are on the camp's signs:
// what each station is for, without going in.
export const stations = [
  {
    id: 'tree_line',
    name: 'Tree line',
    skill: 'woodcutting',
    mechanic: 'woodcutting3d',
    icon: '🪓',
    makes: 'Logs',
  },
  {
    id: 'workbench',
    // Splitting logs on a stump (Brandon, Dec 1: the name matches what you do there).
    name: 'Chopping block',
    skill: 'splitting',
    mechanic: 'splitting',
    icon: '🪵',
    makes: 'Logs → staves',
  },
  {
    id: 'fire_pit',
    name: 'Fire pit',
    skill: 'firemaking',
    mechanic: 'firemaking',
    icon: '🔥',
    makes: 'Staves → spears',
  },
  {
    // Top right, across from the Tree line (M9). The camp scrolls one day; it stays in data.
    id: 'cauldron',
    name: 'Cauldron',
    skill: 'alchemy',
    mechanic: 'brewing',
    icon: '⚗️',
    makes: 'Sense potions',
  },
  {
    // At the forest edge (Archery): the left of the middle row, the chest moved over to the right
    // to make room.
    id: 'hunting_stand',
    name: 'Hunting stand',
    skill: 'archery',
    mechanic: 'archery',
    icon: '🎯',
    makes: 'Arrows → feathers, seeds',
  },
  {
    // Right beside the hunting stand (Brandon, Nov 27), where the chest was: the chest and the
    // War tent share the bottom row now.
    id: 'fletchers_bench',
    name: "Fletcher's bench",
    skill: 'fletching',
    mechanic: 'fletching',
    icon: '🪶',
    makes: 'Staves, feathers → arrows',
  },
  {
    id: 'war_tent',
    name: 'War tent',
    skill: 'command',
    mechanic: 'siege',
    icon: '⚔️',
    makes: 'Spears → sieges',
  },
  {
    // A fifth row under the War tent, for now: the castle camp will give it the fields.
    id: 'farm',
    name: 'Farm',
    skill: 'farming',
    mechanic: 'farming',
    icon: '🌾',
    makes: 'Seeds → crops',
  },
] satisfies GameDataInput['stations'];
