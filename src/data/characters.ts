import type { GameDataInput } from './schema';

// The siege's guards (five looks) and its captain, from the Quaternius Source kits
// (tools/characters/build.py), shown in Debug → Character preview too. Each model is only a look:
// the siege sizes it to its rules' box. Looks here are first guesses, tuned by eye from the preview.

/** A guard's look: its GLB on each tier, its colour maps, and the guards' triangle budget. */
function guard(id: string, name: string, maps: string[]) {
  return {
    id,
    name,
    files: {
      high: `models/characters/${id}-high.glb`,
      low: `models/characters/${id}-low.glb`,
    },
    maps,
    triangles: { high: 5000, low: 2500 },
    turn: 0,
  };
}

/** A camp worker's look: its GLB on each tier, on the workers' and the heads' maps. */
function worker(id: string, name: string) {
  return {
    id,
    name,
    files: {
      high: `models/characters/${id}-high.glb`,
      low: `models/characters/${id}-low.glb`,
    },
    maps: ['workers', 'heads'],
    triangles: { high: 3000, low: 1500 },
    turn: 0,
  };
}

export const characters = {
  clipFile: 'models/characters/clips.glb',
  // From the Universal Animation Library (1 and 2), without root motion: they play in place.
  clips: [
    { id: 'idle', label: 'Idle', play: 'loop' },
    { id: 'walk', label: 'Walk', play: 'loop' },
    { id: 'run', label: 'Run', play: 'loop' },
    { id: 'cower', label: 'Cower', play: 'loop' },
    // Leaning on a rail and calling out: a guard raising the alarm, the captain at his window.
    { id: 'alarm', label: 'Alarm', play: 'loop' },
    { id: 'lean', label: 'Lean', play: 'loop' },
    // Leaning into a load and walking it on: your men pushing the siege's machine into place.
    { id: 'push', label: 'Push', play: 'loop' },
    { id: 'hit', label: 'Hit', play: 'once' },
    { id: 'die', label: 'Die', play: 'hold' },
    // The castle camp's workers at their stations (C1c-2b), and those with none standing by.
    { id: 'chop', label: 'Chop', play: 'loop' },
    { id: 'split', label: 'Split', play: 'loop' },
    { id: 'harvest', label: 'Harvest', play: 'loop' },
    { id: 'kneel_work', label: 'Kneel and work', play: 'loop' },
    { id: 'bench_work', label: 'Work at a bench', play: 'loop' },
    { id: 'fold_arms', label: 'Arms folded', play: 'loop' },
    { id: 'look_around', label: 'Look around', play: 'loop' },
  ],
  idleClip: 'idle',
  fadeSeconds: 0.2,
  models: [
    // The guards' five looks, all on the knight's two guard maps (the red colourway and the dark
    // one), the bare head on the heads' map besides. The man's tabard (red, a gold cross) over his
    // arm and leg armour, a closed armet, spiked pauldrons and the red scarf.
    guard('guard', 'Guard (armet)', ['guard']),
    // The dark tabard, the horned helmet, round pauldrons, no scarf.
    guard('guard_horns', 'Guard (horns)', ['guard_dark']),
    // The red tabard, bare headed (brown buzzed hair and a beard), round pauldrons, the scarf.
    guard('guard_bare', 'Guard (bare head)', ['guard', 'heads']),
    // The woman's outfit: the dark tabard, a closed armet, spiked pauldrons, the scarf.
    guard('guard_woman', 'Guard (woman, armet)', ['guard_dark']),
    // The woman's steel plate (in the red colourway), the horned helmet, round pauldrons.
    guard('guard_woman_plate', 'Guard (woman, plate)', ['guard']),
    // The knight's full plate in gold (that colourway his alone), bare headed: grey hair, a beard.
    {
      id: 'captain',
      name: 'Captain',
      files: {
        high: 'models/characters/captain-high.glb',
        low: 'models/characters/captain-low.glb',
      },
      maps: ['captain', 'heads'],
      triangles: { high: 8000, low: 5000 },
      turn: 0,
    },
    // The camp's workers (C1c-2b): the peasant outfit in its three colourways (one shared map),
    // bare headed. Small on the camp's screen, so a lighter budget than the guards'.
    worker('worker', 'Worker (brown, beard)'),
    worker('worker_2', 'Worker (grey hair)'),
    worker('worker_3', 'Worker (clean shaven)'),
  ],
  // What the camp's workers hold at their work (each station's work names its tools). Every
  // tools.glb tool sits in a fist the same way: the grip in the hole of the curled fingers, the
  // handle along the hand's z (the head over the index finger), the edge out along the fingers
  // (the way a hammer grip points a blade). tools/characters/HOLDING.md says how it was measured.
  tools: [
    {
      id: 'axe',
      name: 'Axe',
      file: 'models/characters/tools.glb',
      node: 'axe',
      map: 'props',
      bone: 'hand_r',
      at: [-0.03, 0.095, 0],
      turn: [-90, 0, -180],
    },
    // The archery's bow (no string: that station draws its own), carried upright in the left
    // hand at his side: the grip in the fist, the limbs along the hand's y (up past the wrist, down
    // past the fingers), its tips curving out from the palm (away from his leg). Through the fist's
    // hole (the hand's z), as the axe goes, it lay across the front of his legs: an arm hanging at
    // rest holds that hole side to side. A real bow is longer than the archery's 1 m model.
    {
      id: 'bow',
      name: 'Bow',
      file: 'models/quaternius/bow_wooden.glb',
      node: 'bow',
      bone: 'hand_l',
      at: [0.03, 0.095, 0],
      turn: [-180, 0, -90],
      scale: 1.2,
    },
  ],
  // The camp's workers wear these, in turn.
  workers: ['worker', 'worker_2', 'worker_3'],
  // The siege's guards wear these (each guard's look picked from the round's seed).
  guards: ['guard', 'guard_horns', 'guard_bare', 'guard_woman', 'guard_woman_plate'],
  // The knight's body through the idle clip (the build measures it; every look the same, as the
  // woman's outfit is scaled to the man's hip height), without what only decorates it (horns,
  // pauldrons, scarf, hair): across his trunk, arms and head; his height to the armet's top; deep.
  body: [0.73, 1.81, 0.56],
  tiers: {
    // About 9 MB of colour maps for the siege: the two guard maps at 512 (guards are only seen
    // from about 9 m or further), the captain's at 1024 (the follow shot sees him close), and the
    // heads'. The camp's workers' map (512) adds 1.3 MB, and the tools' (512) 1.3 MB; each screen
    // loads only its own characters (the siege its guards and captain, the camp its workers and
    // their tools), so never all at once.
    high: {
      textureSizes: {
        guard: 512,
        guard_dark: 512,
        captain: 1024,
        heads: 512,
        workers: 512,
        props: 512,
      },
      shadows: true,
      maxTextureMB: 12.5,
    },
    // About 4.3 MB, and no shadow map (as the siege's and the castle's Low).
    low: {
      textureSizes: {
        guard: 512,
        guard_dark: 512,
        captain: 512,
        heads: 256,
        workers: 256,
        props: 256,
      },
      shadows: false,
      // Plus the workers' and the tools' maps at 256 (0.33 MB each), loaded only in the camp.
      maxTextureMB: 5,
    },
  },
  // The kit's skeleton without its twelve leaf bones (finger and toe tips).
  maxBones: 53,
  preview: {
    spacing: 1.1,
    ground: 40,
    orbit: {
      target: [0, 1, 0],
      yaw: 20,
      pitch: { start: 8, min: -5, max: 80 },
      distance: { start: 6.5, min: 1.2, max: 24 },
    },
    fov: 45,
    dragDegrees: 240,
    zoomStep: 1.12,
    // About as many guards as the siege shows at once.
    // The guards' looks in turn.
    crowd: {
      count: 12,
      columns: 3,
      spacing: 1.5,
      distance: 15,
      pitch: 22,
      clips: ['idle', 'walk', 'run', 'cower', 'alarm', 'lean'],
    },
    frames: 60,
    colors: {
      sky: '#a9c6dc',
      ground: '#5f6b45',
      skyLight: '#eef4ff',
      groundLight: '#4a5a32',
      sun: '#fff0d8',
    },
    light: {
      hemisphere: 1.35,
      sun: 2,
      from: [4, 8, 6],
      shadowMap: { size: 1024, halfWidth: 6, far: 30, bias: -0.0005 },
    },
  },
} satisfies GameDataInput['characters'];
