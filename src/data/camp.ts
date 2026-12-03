import type { GameDataInput } from './schema';

// The camp. `chest` is the Phaser camp's (beside the War tent). The rest is the castle camp (Castle
// Camp & Raids, C1a): a palisade round six plots, five of them with today's inside stations as
// buildings and one empty, the keep at the back, the gate in front, and the path out to the tree
// line, the hunting stand and the farm. Metres; the gate faces +z, toward the camera. Built from the
// same Quaternius kits as the siege's castle (tools/camp/build.py). Sizes and places are first
// guesses, tuned by eye on a phone.

export const camp = {
  // Beside the War tent (the Fletcher's bench took its place by the Hunting stand), over the farm.
  chest: { x: 0.73, y: 0.715 },

  kit: 'models/camp/kit.glb',
  models: {
    stump: 'models/kenney/stump_round.glb',
    axe: 'models/kenney/tool-axe.glb',
  },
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
      props: [{ node: 'Banner_1', at: [-2.6, 5.2, 2.15], decor: true }],
    },
    {
      // The workbench (Splitting): a plank shed, its bench out front.
      id: 'carpenters_shed',
      name: "Carpenter's shed",
      station: 'workbench',
      kind: 'house',
      walls: 'plank',
      modules: [2, 2],
      storeys: 1,
      facades: { front: ['d-'], back: ['--'], left: ['-w'], right: ['w-'] },
      roof: { node: 'Roof_RoundTiles_4x4', overhang: 0.35 },
      props: [
        { node: 'Workbench', at: [0.4, 0, 2.9] },
        { node: 'Workbench_Vice', at: [0.4, 0, 2.9] },
        { node: 'Crate_Wooden', at: [-2.4, 0, 2.7], turn: 15, decor: true },
      ],
      // The staves the workers split, by the bench.
      heap: [2.3, 0, 2.7],
    },
    {
      // The cauldron (Alchemy): a plaster hut with a chimney, the pot out front.
      id: 'alchemists_hut',
      name: "Alchemist's hut",
      station: 'cauldron',
      kind: 'house',
      walls: 'plaster',
      modules: [2, 2],
      storeys: 1,
      facades: { front: ['-d'], back: ['--'], left: ['t-'], right: ['-t'] },
      roof: { node: 'Roof_RoundTiles_4x4', overhang: 0.35 },
      props: [
        { node: 'Cauldron', at: [-1, 0, 2.9] },
        { node: 'Barrel', at: [2.3, 0, 2.6], decor: true },
        { node: 'Prop_Chimney', at: [1.2, 2.2, -1.1], decor: true },
      ],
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
        { node: 'Table_Large', at: [0, 0, 2.9] },
        { node: 'Barrel_Holder', at: [-2.5, 0, 1.2], turn: 90, decor: true },
        { node: 'Bag', at: [2.4, 0, 2.6], decor: true },
      ],
      // The fletched arrows, on the table's free side (the barrel holder's on Low too).
      heap: [-2, 0, 3],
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
    },
  ],
  keep: { building: 'keep', at: [0, -10] },
  // Three rows of two, the lane up the middle to the keep: the palisade's six (Castle Camp &
  // Raids: walls make room), the front right one empty for now.
  plots: [
    { id: 'back_left', at: [-7, -8], size: [6, 7], building: 'carpenters_shed' },
    { id: 'back_right', at: [7, -8], size: [6, 7], building: 'alchemists_hut' },
    { id: 'middle_left', at: [-7, 0.5], size: [6, 7], building: 'fletchers_hut' },
    { id: 'middle_right', at: [7, 0.5], size: [6, 7], building: 'war_tent' },
    { id: 'front_left', at: [-6.5, 9], size: [6, 6], building: 'fire_pit' },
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
      at: [-7, 25],
      tap: [6, 6, 5],
      // Up the left of the path, from beside the gate to past the hunting stand.
      woods: { at: [-11, 28], size: [12, 18], clear: 3.2 },
      props: [
        { model: 'stump', height: 0.6 },
        { model: 'axe', at: [0.1, 0.6, 0], turn: 30, height: 0.9 },
      ],
      heap: [1.8, 0, 0.9],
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
      ],
      // The day's birds and feathers, under the stand away from the ladder.
      heap: [-2.1, 0, 1.2],
    },
    {
      id: 'farm',
      name: 'Farm',
      station: 'farm',
      kind: 'fields',
      at: [-7, 40],
      tap: [10, 8, 3],
      size: [9, 6],
      rows: 6,
      fence: { node: 'Prop_WoodenFence_Single', every: 2.06, out: 0.6 },
      props: [
        { node: 'Dummy', at: [3, 0, -1], turn: -20 },
        { node: 'Bucket_Wooden_1', at: [5.3, 0, 2.5], decor: true },
      ],
      // The harvest, in front of the field's fence, clear of the path.
      heap: [3.3, 0, 4.3],
    },
  ],
  camera: {
    fov: 30,
    pitch: 55,
    fit: [28, 30],
    start: [0, 7],
    // Inside the walls: the outside stations are the gate's view now (C1c-2).
    pan: { min: [-8, -6], max: [8, 9] },
    tapPx: 12,
    snapPx: 40,
    glide: 0.04,
    // In to a quarter of the distance: a building nearly fills a phone's width.
    zoom: { min: 0.25, ease: 12, wheel: 0.15, loosen: 1 },
    // Past the walls (C1c-2): the tree line, the hunting stand and the farm. Guesses, by eye.
    outside: { start: [0, 28], pan: { min: [-6, 24], max: [6, 38] } },
    // Within the 1–2 s Brandon took (Nov 29), at the quick end: a tap skips it anyway.
    fly: { seconds: 1.2 },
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
  scene: {
    sky: '#a9c6dc',
    skyLight: '#eef4ff',
    groundLight: '#4a5a32',
    hemisphere: 1.35,
    sun: { color: '#fff0d8', intensity: 2, from: [30, 55, 40] },
    shadowMap: { size: 2048, halfWidth: 40, bias: -0.0005 },
    fog: [110, 260],
    ground: 240,
    trees: { seed: 7, near: 24, far: 70, height: [6, 10] },
    timber: { material: 'MI_WoodTrim', tile: 3, band: [0.02, 0.27] },
    earth: '#6b5136',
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
    },
  },
} satisfies GameDataInput['camp'];
