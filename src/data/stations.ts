import type { GameDataInput } from './schema';

// `camp` places the station in the camp: x and y as fractions of the portrait screen. Five rows
// since the farm (the castle camp replaces this layout later). `icon` and `makes` are on the castle
// camp's signs: what each station is for, without going in.
export const stations = [
  {
    id: 'tree_line',
    name: 'Tree line',
    skill: 'woodcutting',
    mechanic: 'woodcutting3d',
    camp: { x: 0.27, y: 0.16 },
    icon: '🪓',
    makes: 'Logs',
  },
  {
    id: 'workbench',
    // Splitting logs on a stump (Brandon, Dec 1: the name matches what you do there).
    name: 'Chopping block',
    skill: 'splitting',
    mechanic: 'splitting',
    camp: { x: 0.27, y: 0.345 },
    icon: '🪵',
    makes: 'Logs → staves',
  },
  {
    id: 'fire_pit',
    name: 'Fire pit',
    skill: 'firemaking',
    mechanic: 'firemaking',
    camp: { x: 0.73, y: 0.345 },
    icon: '🔥',
    makes: 'Staves → spears',
  },
  {
    // Top right, across from the Tree line (M9). The camp scrolls one day; it stays in data.
    id: 'cauldron',
    name: 'Cauldron',
    skill: 'alchemy',
    mechanic: 'brewing',
    camp: { x: 0.73, y: 0.16 },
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
    camp: { x: 0.27, y: 0.53 },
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
    camp: { x: 0.73, y: 0.53 },
    icon: '🪶',
    makes: 'Staves, feathers → arrows',
  },
  {
    id: 'war_tent',
    name: 'War tent',
    skill: 'command',
    mechanic: 'siege',
    camp: { x: 0.27, y: 0.715 },
    icon: '⚔️',
    makes: 'Spears → sieges',
  },
  {
    // A fifth row under the War tent, for now: the castle camp will give it the fields.
    id: 'farm',
    name: 'Farm',
    skill: 'farming',
    mechanic: 'farming',
    camp: { x: 0.27, y: 0.9 },
    icon: '🌾',
    makes: 'Seeds → crops',
  },
] satisfies GameDataInput['stations'];
