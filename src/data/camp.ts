import type { GameDataInput } from './schema';

// The castle camp (Castle Camp & Raids, C1a): a palisade round six plots, five of them with today's
// inside stations as buildings and one empty, the keep at the back, the gate in front, and the path
// out to the tree line, the hunting stand and the farm. Metres; the gate faces +z, toward the
// camera. Built from the same Quaternius kits as the siege's castle (tools/camp/build.py). Sizes and
// places are first guesses, tuned by eye on a phone.

export const camp = {
  kit: 'models/camp/kit.glb',
  // Model files the camp places (none now: the stumps are drawn, and the workers carry the axes).
  models: {},
  // A plain wall module, a window and a door, for each wall family.
  wallKits: {
    plank: {
      letters: {
        '-': [{ node: 'Wall_WoodWear_Straight' }],
        w: [{ node: 'Wall_WoodWear_Window_Wide_Flat' }, { node: 'Window_Wide_Flat1' }],
        d: [
          { node: 'Wall_WoodWear_Door_Flat' },
          { node: 'Door_1_Flat', offset: [-0.52, 0, -0.05] },
        ],
      },
      corner: 'Corner_Exterior_Wood',
      gable: 'Roof_Front_Wood4',
    },
    plaster: {
      letters: {
        '-': [{ node: 'Wall_Plaster_Straight' }],
        t: [{ node: 'Wall_Plaster_Window_Thin_Round' }, { node: 'Window_Thin_Round1' }],
        d: [
          { node: 'Wall_Plaster_Door_Round' },
          { node: 'Door_4_Round', offset: [-0.52, 0, -0.05] },
        ],
      },
      corner: 'Corner_Exterior_Wood',
      gable: 'Roof_Front_Wood4',
    },
    // The siege castle's keep's.
    brick: {
      letters: {
        '-': [{ node: 'Wall_UnevenBrick_Straight' }],
        t: [{ node: 'Wall_UnevenBrick_Window_Thin_Round' }, { node: 'Window_Thin_Round1' }],
        w: [{ node: 'Wall_UnevenBrick_Window_Wide_Round' }, { node: 'Window_Wide_Round1' }],
        d: [
          { node: 'Wall_UnevenBrick_Door_Round' },
          { node: 'Door_4_Round', offset: [-0.52, 0, -0.05] },
        ],
      },
      corner: 'Corner_Exterior_Brick',
      gable: 'Roof_Front_Brick4',
    },
  },
  module: 2,
  storey: 3,

  buildings: [
    {
      id: 'keep',
      name: 'Keep',
      kind: 'house',
      walls: 'brick',
      modules: [3, 2],
      storeys: 2,
      facades: {
        front: ['-d-', 'twt'],
        back: ['---', 't-t'],
        left: ['--', 'tt'],
        right: ['--', 'tt'],
      },
      roof: { node: 'Roof_RoundTiles_4x6', turn: 90, overhang: 0.4 },
      props: [
        { node: 'Banner_1', at: [-2.6, 5.2, 2.15], decor: true },
        // Torches either side of the door, barrels by the wall.
        { node: 'Torch_Metal', at: [-1.3, 1.9, 2.15] },
        { node: 'Torch_Metal', at: [1.3, 1.9, 2.15] },
        { node: 'Barrel', at: [-2.4, 0, 2.6], decor: true },
        { node: 'Barrel_Dark', at: [-3.1, 0, 3.4], turn: 30, decor: true },
      ],
    },
    // Tier 1 of the inside stations (src/data/stationTiers.ts): a small plank shed under a board
    // lean-to roof for the workshops, the bare station for the ones in the open. Each keeps its
    // station's props, heap and work spots where tier 2 has them, so the camp reads the same.
    {
      // The Chopping block's shed: a door and a window under a lean-to, the stump on the lane side.
      id: 'chopping_shed',
      name: 'Chopping shed',
      station: 'workbench',
      kind: 'house',
      walls: 'plank',
      modules: [2, 1],
      storeys: 1,
      facades: { front: ['d-'], back: ['--'], left: ['-'], right: ['w'] },
      roof: { node: 'Roof_Wooden_2x1', overhang: 0.3, gables: false },
      props: [{ stump: 0.32, at: [2.7, 0, 1.4], height: 0.6 }],
      heap: [2.6, 0, 2.9],
      work: {
        clip: 'split',
        tools: ['axe'],
        spots: [
          [2.7, 2.3, 180],
          [2.7, 0.5, 0],
        ],
      },
    },
    {
      // The cauldron's first: the pot over its fire in the open and a barrel of water (Brandon,
      // Dec 2: the pot is tier 1; a building round it comes with the upgrades).
      id: 'cauldron_pot',
      name: 'Cauldron',
      station: 'cauldron',
      kind: 'open',
      size: [4, 2, 3],
      fire: { at: [0, 0, 0.6], scale: 0.25 },
      brew: { at: [0, 1.56, 0.6], radius: 0.58 },
      props: [
        { node: 'CampfireTripod', at: [0, 0, 0.6], scale: 1.7, turn: 180 },
        { node: 'Cauldron', at: [0, 0.52, 0.6], scale: 1.35 },
        { node: 'Barrel', at: [1.9, 0, 0.4] },
      ],
      heap: [1.8, 0, 2.5],
    },
    {
      // The fletcher's shed: a window and a door under a lean-to, the table of shafts out front.
      id: 'fletchers_shed',
      name: "Fletcher's shed",
      station: 'fletchers_bench',
      kind: 'house',
      walls: 'plank',
      modules: [2, 1],
      storeys: 1,
      facades: { front: ['wd'], back: ['--'], left: ['-'], right: ['-'] },
      roof: { node: 'Roof_Wooden_2x1', overhang: 0.3, gables: false },
      props: [
        { node: 'Table_Large', at: [-1.3, 0, 2.9] },
        { node: 'Pouch_Large', at: [-0.6, 0.81, 2.8], scale: 2 },
      ],
      heap: [2.4, 0, 3.3],
      work: {
        clip: 'bench_work',
        spots: [
          [-1.8, 4, 180],
          [-0.7, 4, 180],
        ],
      },
    },
    {
      // The War tent's first: a smaller tent and its weapon stand.
      id: 'war_tent_small',
      name: 'War tent',
      station: 'war_tent',
      kind: 'tent',
      size: [3.2, 3, 2.4],
      color: '#9a2f26',
      props: [{ node: 'WeaponStand', at: [1.4, 0, 2.3], turn: -10 }],
    },
    {
      // The fire pit's first: a smaller brazier (so a smaller fire) and a stool by it.
      id: 'fire_ring',
      name: 'Fire pit',
      station: 'fire_pit',
      kind: 'open',
      size: [3, 3, 1.2],
      fire: { at: [0, 0.75, 0.3], scale: 0.75 },
      props: [
        { node: 'FirePit', at: [0, 0, 0.3], scale: 1.2 },
        { node: 'Stool', at: [0, 0, -1.2] },
      ],
      heap: [1.9, 0, 1.5],
      work: {
        clip: 'kneel_work',
        spots: [
          [0.9, 1.3, -138],
          [-1, 1.2, 132],
        ],
      },
    },
    // Tier 2: the bigger wooden buildings (the camp's before tiers).
    {
      // The Chopping block (Splitting): a plank woodshed, the chopping stump out front and the logs
      // waiting to be split (Brandon, Dec 1: the shed matches splitting on a stump).
      id: 'woodshed',
      name: 'Woodshed',
      station: 'workbench',
      kind: 'house',
      walls: 'plank',
      modules: [2, 2],
      storeys: 1,
      facades: { front: ['d-'], back: ['--'], left: ['-w'], right: ['w-'] },
      roof: { node: 'Roof_RoundTiles_4x4', overhang: 0.35 },
      // The stump on the lane side, where the hut in front doesn't hide it.
      props: [
        { stump: 0.32, at: [2.7, 0, 1.4], height: 0.6 },
        { node: 'Crate_Wooden', at: [-2.6, 0, 2.5], turn: 15, decor: true },
      ],
      // The staves the workers split, by the stump.
      heap: [2.6, 0, 2.9],
      // Splitting on the stump, an overhead strike down into it: before it, and behind it (clear
      // of the keep's barrels).
      work: {
        clip: 'split',
        tools: ['axe'],
        spots: [
          [2.7, 2.3, 180],
          [2.7, 0.5, 0],
        ],
      },
    },
    {
      // The cauldron (Alchemy) at tier 2: the pot over a small fire in the open, as in the brewing
      // scene, a shelf of bottles and a barrel of water by it, and (Brandon, Dec 2: a building
      // round it comes with its upgrades) a lean-to over its table.
      id: 'cauldron_fire',
      name: 'Cauldron',
      station: 'cauldron',
      kind: 'open',
      size: [4, 2, 3],
      // Low enough to burn under the pot, not up through it.
      fire: { at: [0, 0, 0.6], scale: 0.25 },
      // A green brew filling the pot to just under its rim (Brandon, Dec 3: the empty pot read
      // as a bucket of flames): the kit's cauldron is 0.81 m tall, 0.44 m inside near the top.
      brew: { at: [0, 1.56, 0.6], radius: 0.58 },
      props: [
        // The pot hangs where the tripod's own kettle hung (cut away in the kit's build), its rim
        // at the chain's end (0.95 m up the tripod), and the tripod big enough that its legs
        // clear the pot (Brandon, Dec 3: they stood up through the brew).
        { node: 'CampfireTripod', at: [0, 0, 0.6], scale: 1.7, turn: 180 },
        { node: 'Cauldron', at: [0, 0.52, 0.6], scale: 1.35 },
        { node: 'Table_Large', at: [0, 0, -1.6], scale: 0.7 },
        // Potions in every colour (Brandon, Dec 3: the kit's shelf of bottles is all dark brown):
        // a plain shelf with three on top, and four on the table.
        { node: 'Shelf_Small', at: [-0.4, 0.57, -1.6], decor: true },
        { node: 'Potion_2', at: [-0.8, 1.2, -1.45], scale: 2 },
        { node: 'Potion_7', at: [-0.4, 1.2, -1.45], scale: 2 },
        { node: 'Potion_6', at: [-0.05, 1.2, -1.45], scale: 2 },
        { node: 'Potion_1', at: [0.5, 0.57, -1.5], scale: 2 },
        { node: 'Potion_3', at: [0.75, 0.57, -1.7], scale: 2 },
        { node: 'Potion_5', at: [0.35, 0.57, -1.8], scale: 2 },
        { node: 'Barrel', at: [1.9, 0, 0.4] },
        { node: 'Bucket_Metal', at: [-2.3, 0, 1.9], decor: true },
        // Tier 2's building round it (C2a): a board lean-to over the table on four log posts,
        // high at the front and low at the back, clear of the pot's steam.
        { stump: 0.08, at: [-1.6, 0, -1.3], height: 3.7 },
        { stump: 0.08, at: [1.6, 0, -1.3], height: 3.7 },
        { stump: 0.08, at: [-1.6, 0, -3.3], height: 2 },
        { stump: 0.08, at: [1.6, 0, -3.3], height: 2 },
        { node: 'Roof_Wooden_2x1', at: [0, 2.2, -1.2], turn: 180, scale: 1.5 },
      ],
      // Its potions, by the barrel (no workers brew yet, but every station has a spot).
      heap: [1.8, 0, 2.5],
    },
    {
      // The fletcher's bench (Fletching): a plank hut, a long table of shafts out front.
      id: 'fletchers_hut',
      name: "Fletcher's hut",
      station: 'fletchers_bench',
      kind: 'house',
      walls: 'plank',
      modules: [2, 2],
      storeys: 1,
      facades: { front: ['wd'], back: ['--'], left: ['--'], right: ['w-'] },
      roof: { node: 'Roof_RoundTiles_4x4', overhang: 0.35 },
      props: [
        // In front of the window, clear of the door (it had stood across it).
        { node: 'Table_Large', at: [-1.3, 0, 2.9] },
        // On the table: a pouch of feathers.
        { node: 'Pouch_Large', at: [-0.6, 0.81, 2.8], scale: 2 },
        { node: 'Barrel_Holder', at: [-2.5, 0, 1.2], turn: 90, decor: true },
        { node: 'Bag', at: [2.7, 0, 1.4], decor: true },
      ],
      // The fletched arrows, past the door on the lane side.
      heap: [2.4, 0, 3.3],
      // At the table, facing it.
      work: {
        clip: 'bench_work',
        spots: [
          [-1.8, 4, 180],
          [-0.7, 4, 180],
        ],
      },
    },
    {
      // The War tent (Command): a red canvas tent, the weapon stand and a banner by it.
      id: 'war_tent',
      name: 'War tent',
      station: 'war_tent',
      kind: 'tent',
      size: [4.4, 4, 3],
      color: '#9a2f26',
      props: [
        { node: 'WeaponStand', at: [1.6, 0, 2.7], turn: -10 },
        // The plans: a table with a map and scrolls on it, a shield against it.
        { node: 'Table_Large', at: [-0.6, 0, 3.1], scale: 0.6 },
        { node: 'Parchment', at: [-0.7, 0.49, 3.1], scale: 2.5 },
        { node: 'Scroll_1', at: [-0.1, 0.49, 3.2], turn: 30, scale: 2 },
        { node: 'Shield_Wooden', at: [-2, 0.31, 3.3], turn: 20 },
        { node: 'Banner_Vertical_1', at: [-2.4, 0, 2.2], decor: true },
      ],
    },
    {
      // The fire pit (Firemaking): in the open, benches round it.
      id: 'fire_pit',
      name: 'Fire pit',
      station: 'fire_pit',
      kind: 'open',
      size: [4, 4, 1.2],
      // In the brazier's basket (1.6 × its 1.1 m), on the logs.
      fire: { at: [0, 1, 0.3] },
      props: [
        { node: 'FirePit', at: [0, 0, 0.3], scale: 1.6 },
        { node: 'Bench', at: [0, 0, -1.6] },
        { node: 'Bench', at: [-2, 0, 0.6], turn: 70, decor: true },
      ],
      // The hardened spears, by the brazier on the lane side.
      heap: [1.9, 0, 1.5],
      // Kneeling at the brazier, tending the spears in it.
      work: {
        clip: 'kneel_work',
        spots: [
          [0.9, 1.3, -138],
          [-1, 1.2, 132],
        ],
      },
    },
  ],
  keep: { building: 'keep', at: [0, -10] },
  // The workers with no station: on the lane before the keep, arms folded or looking about.
  idle: {
    spots: [
      [1.4, -5.2, 200],
      [-1.5, -4.8, 160],
      [2.4, -3.4, -120],
      [-2.3, -3, 110],
    ],
    clips: ['fold_arms', 'look_around'],
  },
  // Three rows of two, the lane up the middle to the keep: the palisade's six (Castle Camp &
  // Raids: walls make room), the front right one empty for now. Each names its station's tier 1
  // building; the station's later tiers stand on the same plot (src/data/stationTiers.ts).
  plots: [
    { id: 'back_left', at: [-7, -8], size: [6, 7], building: 'chopping_shed' },
    { id: 'back_right', at: [7, -8], size: [6, 7], building: 'cauldron_pot' },
    { id: 'middle_left', at: [-7, 0.5], size: [6, 7], building: 'fletchers_shed' },
    { id: 'middle_right', at: [7, 0.5], size: [6, 7], building: 'war_tent_small' },
    { id: 'front_left', at: [-6.5, 9], size: [6, 6], building: 'fire_ring' },
    { id: 'front_right', at: [6.5, 9], size: [6, 6] },
  ],
  palisade: {
    middle: [0, 0],
    halfSize: [12.5, 15],
    corner: 5,
    seed: 11,
    stake: { radius: 0.17, height: 2.6, tip: 0.45, every: 0.36, sides: 7, vary: 0.12, lean: 3 },
    gate: {
      width: 4,
      tower: {
        walls: 'plank',
        modules: [1, 1],
        storeys: 2,
        facades: { front: ['-', 'w'], back: ['-', '-'], left: ['-', '-'], right: ['-', '-'] },
        roof: { node: 'Roof_Tower_RoundTiles', overhang: 0.35, gables: false },
      },
      leaf: { height: 2.8, thickness: 0.14 },
      beam: { at: 3.4, size: 0.35 },
      open: 70,
    },
  },
  paths: [
    {
      id: 'lane',
      width: 3,
      points: [
        [0, 15],
        [0, -8],
      ],
    },
    {
      id: 'out',
      width: 3,
      points: [
        [0, 15],
        [0, 21],
        [-2, 29],
        [-1, 37],
        [1, 44],
      ],
    },
  ],
  outside: [
    {
      id: 'tree_line',
      name: 'Tree line',
      station: 'tree_line',
      kind: 'forest',
      // At the woods' edge by the path, where you can see the woodcutters at work (Brandon, Dec 3:
      // in among the trees the canopies hid them).
      at: [-4.6, 26],
      tap: [6, 6, 5],
      // Up the left of the path, from beside the gate to past the hunting stand.
      woods: {
        at: [-11, 28],
        size: [12, 18],
        clear: 3.2,
        // The edge trees being felled, 8 m apart along the woods' edge by the path.
        fell: [
          [-0.9, 3.5],
          [-0.9, -4.7],
        ],
      },
      props: [{ stump: 0.3, at: [0.9, 0, 0.6], height: 0.55 }],
      heap: [0.6, 0, -1],
      // A woodcutter at each edge tree, outside the woods on its near side, swinging into it. No
      // tree stands in front of them (the view keeps that ground clear): a canopy hides what's
      // 1 to 7 m behind it from the camera.
      work: {
        clip: 'chop',
        tools: ['axe'],
        spots: [
          [-0.5, 4.2, -150],
          [-0.5, -4, -150],
        ],
      },
    },
    {
      id: 'hunting_stand',
      name: 'Hunting stand',
      station: 'hunting_stand',
      kind: 'stand',
      at: [8, 31],
      tap: [5, 5, 6],
      height: 3,
      size: [2.6, 2.6],
      // A gabled board roof over it (two lean-to halves) and its ladder.
      props: [
        { node: 'Ladder', at: [0, 0, 1.6] },
        { node: 'Roof_Wooden_2x1', at: [0, 4.3, 0], scale: 1.3 },
        { node: 'Roof_Wooden_2x1', at: [0, 4.3, 0], turn: 180, scale: 1.3 },
        // The day's catch: a bird cage (5k triangles: not on Low) and a coil of rope by the ladder.
        { node: 'Cage_Small', at: [1.8, 0, 1.4], decor: true },
        { node: 'Rope_1', at: [-0.9, 0, 1.9], decor: true },
      ],
      // The day's birds and feathers, under the stand away from the ladder.
      heap: [-2.1, 0, 1.2],
      // Lookouts by the stand, bows in hand, watching for the flock (Brandon, Dec 3: up on the
      // platform its walls hid him).
      work: {
        clip: 'look_around',
        spots: [
          [1.2, 2.5, 15],
          [-1.3, 2.7, -20],
        ],
        tools: ['bow'],
      },
    },
    {
      id: 'farm',
      name: 'Farm',
      station: 'farm',
      kind: 'fields',
      // The field's front middle: it grows back from here, a bed for each farm plot you have (4 at
      // the start, 6 and 8 with Farming levels), 1 m deep and 6 m across.
      at: [-7, 43],
      width: 6,
      bed: 1,
      beds: 4,
      tapHeight: 3,
      // A lane of bare earth inside the fence, where the workers stand (Brandon, Dec 3: they had
      // stood on the crops).
      fence: { node: 'Prop_WoodenFence_Single', every: 2.06, out: 1.4 },
      // In the field's middle, in the furrow between two lettuces (Brandon, Dec 5: it had stood in
      // one).
      scarecrow: { node: 'Dummy', turn: -20, across: 0.1 },
      props: [
        // The harvest: a crate of carrots and a hoe at the field's front, by its heap, and a wagon
        // on its far side (the path runs past its near one).
        { node: 'FarmCrate_Carrot', at: [1.6, 0, 2.2] },
        { node: 'Hoe_Steel', at: [0.6, 0.22, 2.3], turn: 90 },
        { node: 'Prop_Wagon', at: [-6.2, 0, -2], turn: 80, decor: true },
        { node: 'Bucket_Wooden_1', at: [5, 0, -0.5], decor: true },
      ],
      // The harvest, in front of the field's fence, clear of the path.
      heap: [3.3, 0, 2.1],
      // In the lane before the front bed, facing it.
      work: {
        clip: 'harvest',
        spots: [
          [-1.4, 0.75, 180],
          [1.3, 0.75, 180],
        ],
      },
    },
  ],
  camera: {
    fov: 30,
    pitch: 55,
    fit: [28, 30],
    start: [0, 7],
    pan: { min: [-8, -6], max: [8, 32] },
    tapPx: 12,
    snapPx: 40,
    glide: 0.04,
    // In to a quarter of the distance: a building nearly fills a phone's width.
    zoom: { min: 0.25, ease: 12, wheel: 0.15, loosen: 1 },
  },
  signs: { lift: 0.3 },
  // Collecting a pile (C1c): guesses, to tune on the phone. A flight from the tree line to the keep
  // (about 33 m) takes about 1.4 s; the farm's, 1.7 s.
  collect: {
    // On the Collect chip: a basket, gathering it up.
    icon: '🧺',
    roof: { open: 55, rise: 0.6, seconds: 0.3 },
    from: 0.6,
    flight: { seconds: 0.7, perMetre: 0.02, arc: 0.35, minArc: 3, spin: 1.5 },
    allStagger: 0.25,
    // By the keep's door, on the lane's right.
    chest: {
      base: 'Chest_Wood_Base',
      lid: 'Chest_Wood_Lid',
      at: [1.8, 0, 2.6],
      scale: 1.3,
      open: 70,
      bump: 0.12,
      bumpSeconds: 0.16,
    },
    heap: { per: 1, max: 10, row: 4, gap: 0.03 },
    // By item look (length, height, width).
    pieces: {
      round: { size: [0.9, 0.28, 0.28], color: '#8b5a2b' },
      split: { size: [1.1, 0.1, 0.15], color: '#d9b27c' },
      pointed: { size: [1.5, 0.08, 0.08], color: '#a07548' },
      bottle: { size: [0.22, 0.3, 0.22], color: '#6b4fb8' },
      tuft: { size: [0.3, 0.2, 0.3], color: '#5f8f33' },
      cap: { size: [0.26, 0.16, 0.26], color: '#c0392b' },
      heap: { size: [0.3, 0.14, 0.3], color: '#8d8d8d' },
      leaf: { size: [0.3, 0.06, 0.18], color: '#3b5ba5' },
      seed: { size: [0.14, 0.09, 0.09], color: '#3a3a2a' },
      pod: { size: [0.18, 0.11, 0.11], color: '#3c2f4a' },
      spores: { size: [0.2, 0.2, 0.2], color: '#c9b8a0' },
      feather: { size: [0.45, 0.04, 0.14], color: '#f2efe6' },
      arrow: { size: [0.9, 0.06, 0.06], color: '#b8895a' },
      shaft: { size: [0.9, 0.06, 0.06], color: '#d8b98a' },
      duster: { size: [0.9, 0.14, 0.14], color: '#e8dfcf' },
      petals: { size: [0.24, 0.05, 0.24], color: '#f2c21b' },
    },
    // Bigger than life, so a pour reads from the whole camp's view.
    flyScale: 2.5,
  },
  fire: {
    flames: 3,
    size: [1.3, 2.6],
    core: '#ffd56a',
    tip: '#e2471b',
    flicker: { speed: 2.2, amount: 0.18 },
    embers: { count: 24, rise: 3, life: 1.8, spread: 0.5, size: 0.07 },
    glow: { color: '#ff9a3c', size: 4, opacity: 0.45 },
    light: { color: '#ff9640', intensity: 8, distance: 9, flicker: 0.25, height: 1.2 },
  },
  brew: {
    color: '#5c9a2c',
    glow: 0.45,
    edge: '#2c4a16',
    // Turns of the surface's swirl a minute.
    swirl: 3,
    bubbles: { count: 7, size: 0.13, life: 1.3, reach: 0.75, color: '#9fd45a' },
    steam: {
      count: 6,
      low: 3,
      size: 0.9,
      rise: 2.2,
      life: 3.2,
      spread: 0.35,
      color: '#f4f6f0',
      opacity: 0.6,
    },
  },
  // Building a station's next tier: guesses, to tune on the phone. About 2.7 s from the tap to the
  // last piece down, then a beat to look at it. The knocks are the woodcutting screen's (CC0).
  build: {
    zoom: 0.45,
    ease: 4,
    delay: 0.3,
    seconds: 2.4,
    piece: 0.4,
    drop: 4,
    bounce: 0.12,
    hold: 0.5,
    buzzMs: 10,
    dust: {
      count: 4,
      low: 2,
      pool: 16,
      size: 1.3,
      life: 0.8,
      spread: 0.9,
      rise: 0.7,
      color: '#c9b393',
      opacity: 0.75,
    },
    sounds: {
      rise: ['audio/woodcutting/land-1.mp3', 'audio/woodcutting/land-2.mp3'],
      drop: ['audio/woodcutting/land-3.mp3', 'audio/woodcutting/chop-perfect.mp3'],
      hammer: [
        'audio/woodcutting/chop-2.mp3',
        'audio/woodcutting/chop-3.mp3',
        'audio/warchest/log-in-2.mp3',
      ],
      hammerEvery: 0.22,
      volume: 0.45,
    },
  },
  scene: {
    sky: '#a9c6dc',
    skyLight: '#eef4ff',
    groundLight: '#4a5a32',
    hemisphere: 1.35,
    sun: { color: '#fff0d8', intensity: 2, from: [30, 55, 40] },
    shadowMap: { size: 2048, halfWidth: 40, bias: -0.0005 },
    fog: [110, 260],
    ground: 240,
    // Kept 4 m from every outside station: about a canopy's reach (a tree stood in the farm).
    trees: { seed: 7, near: 24, far: 70, height: [6, 10], spotGap: 4 },
    timber: { material: 'MI_WoodTrim', tile: 3, band: [0.02, 0.27] },
    earth: '#a08468',
    crops: '#5f8f33',
  },
  tiers: {
    high: {
      shadows: true,
      textureSize: 512,
      textureSizes: {
        'T_UnevenBrick_BaseColor.jpg': 1024,
        'T_RoundTiles_BaseColor.jpg': 1024,
        'T_WoodTrim_BaseColor.jpg': 1024,
        'T_Plaster_BaseColor.jpg': 1024,
      },
      // The stress test's lighter copy of the Quaternius tree (2,200 triangles, not 3,500).
      trees: { model: 'bench/village-lite/CommonTree_3.glb', woods: 24, round: 30 },
      decor: true,
      fireLight: true,
      embers: true,
      pixelRatio: 2,
      antialias: true,
      workers: { perStation: 2, idle: 4 },
    },
    // No shadow map (the A15 lost half its 5% low fps to real shadows), smaller colour maps, fewer
    // trees and props.
    low: {
      shadows: false,
      textureSize: 256,
      textureSizes: {
        'T_RoundTiles_BaseColor.jpg': 512,
        'T_WoodTrim_BaseColor.jpg': 512,
      },
      // The same tree, fewer of them: Kenney's simple ones read as teal blobs from above.
      trees: { model: 'bench/village-lite/CommonTree_3.glb', woods: 14, round: 10 },
      decor: false,
      // The fire glows on its own (emissive), no light: a point light costs every lit pixel.
      fireLight: false,
      // One draw call of points.
      embers: true,
      pixelRatio: 1.5,
      antialias: true,
      // A skinned figure each: one at a station shows it's worked, one idle that hands are free.
      workers: { perStation: 1, idle: 1 },
    },
  },
} satisfies GameDataInput['camp'];
