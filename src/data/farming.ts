import type { GameDataInput } from './schema';

// The farm (Farming 2.0, Brandon, Nov 28: a round is one plot, dig, plant, cover, water). Every
// number is a first guess, meant to be tuned from playtest logs. Distances are metres.
export const farming = {
  // 4 plots to start, more with Farming level.
  plots: [
    { level: 1, count: 4 },
    { level: 10, count: 6 },
    { level: 25, count: 8 },
  ],
  // Brandon's: 1 seed a hole at 1, 2 at 5, 3 at 10, 4 at 20 and 5 at 30 (capped by the seeds had).
  seedsPerHole: [
    { level: 1, count: 1 },
    { level: 5, count: 2 },
    { level: 10, count: 3 },
    { level: 20, count: 4 },
    { level: 30, count: 5 },
  ],
  // Woad and sunflowers to start. Red caps in a shady log bed (from the crow's mushroom spores)
  // come later, with the moss bed. Each seed is a plant giving one of its crop.
  crops: [
    {
      // Blue leaves for Alchemy, the farm's only source of them.
      id: 'woad',
      name: 'Woad',
      seed: 'woad_seed',
      item: 'woad',
      level: 1,
      starter: 4,
      growMinutes: 10,
      yield: 1,
      icon: '🌿',
      look: {
        shape: 'rosette',
        leaf: '#4f7f7a',
        stem: '#3c6a52',
        flower: '#f0d23a',
        centre: '#f0d23a',
        height: 0.46,
      },
    },
    {
      // Quicker. Its petals are the yellow for Alchemy (no brew needs one yet).
      id: 'sunflower',
      name: 'Sunflower',
      seed: 'sunflower_seed',
      item: 'sunflower_petals',
      level: 1,
      starter: 4,
      growMinutes: 6,
      yield: 1,
      icon: '🌻',
      look: {
        shape: 'stalk',
        leaf: '#5d9a34',
        stem: '#6f9a3a',
        flower: '#f6c21c',
        centre: '#5a3a1c',
        height: 0.95,
      },
    },
  ],
  dig: {
    // A hole 0.2–0.32 m across its radius, ±3.5 cm to land in the band: about a second of the
    // shovel, three of the spade.
    target: { min: 0.2, max: 0.32 },
    band: 0.035,
    minToPlant: 0.5,
    most: 0.48,
    // The boot fills it back to 6 cm under the target: just under the band, a second of spade.
    kickUnder: 0.06,
  },
  cover: { sectors: 8, spread: 0.35, need: 0.85 },
  water: {
    // The mound is 1.6 times the hole: 9 to 13 cells of 7.5 cm across, the can wetting a spot 5
    // cells wide. Rows two cells apart at about 0.6–0.8 m/s water it evenly in 4–8 s; lingering
    // about a second puddles a spot.
    moundScale: 1.6,
    cell: 0.075,
    kernel: [1, 0.6, 0.22],
    band: { low: 0.55, high: 1.7 },
    puddle: 1.9,
    doneAt: 0.4,
    good: 0.7,
  },
  // Brandon's: 1 star is the normal pace, 2 grow 15% faster, 3 grow 25% faster.
  growSpeed: { one: 1, two: 1.15, three: 1.25 },
  // Brandon's, Nov 28: an item harvested pays 8 XP a minute its crop grows (woad 80, a sunflower
  // 48), near the other stations' 110 XP a minute of play.
  xpPerGrowMinute: 8,
  rewater: { after: 0.5, bonus: 1 },
  worker: { stars: 1 },
  looks: {
    plotSize: 1.5,
    plotGap: 0.42,
    columns: 2,
    bedHeight: 0.22,
    pitch: 56,
    roundPitch: 52,
    fov: 38,
    margin: 0.45,
    roundView: 1.25,
    stages: { sprout: 0.08, young: 0.35, grown: 0.7 },
    // Dry soil pale and crumbly; wet soil the photo darkened toward a deep brown (`wet` multiplies
    // it); a puddle shows the pale sky.
    soil: { dry: '#e8d8c2', wet: '#6a4c3a', dug: '#a27a58', puddle: '#a9bfcc' },
    soilLift: 1.3,
    wet: {
      texels: 48,
      blur: 2,
      scale: 2.5,
      specular: '#d8d2c8',
      gloss: 0.12,
      puddleGloss: 2,
      shine: { wet: 40, puddle: 160 },
      sky: 0.3,
      rim: 0.35,
      glint: 0.8,
      moundRim: 0.45,
    },
    // Big enough for its icon and a two- or three-digit seed count to read on a phone.
    sign: {
      post: 0.62,
      postWidth: 0.05,
      inset: { x: 0.3, z: 0.12 },
      board: { w: 0.56, h: 0.3, d: 0.035 },
      text: 0.55,
    },
    holeDepth: 0.6,
    pileHeight: 0.17,
    moundHeight: 0.15,
    treeDistance: { min: 11, max: 22 },
    treeHeight: { min: 4, max: 7 },
    seed: 23,
    tiers: {
      high: {
        pixelRatio: 2,
        shadows: true,
        grass: true,
        soilSegments: 64,
        trees: 18,
        drops: 36,
        clods: 90,
      },
      low: {
        pixelRatio: 1.5,
        shadows: false,
        grass: false,
        soilSegments: 32,
        trees: 8,
        drops: 14,
        clods: 36,
      },
    },
  },
  feel: {
    shovelRate: 0.075,
    spadeRate: 0.022,
    bootRate: 0.14,
    scoopSeconds: 0.32,
    pourRate: 4,
    liftPx: 70,
    pushPerMetre: 7,
    shakeStrength: 1,
    buzzScoopMs: 12,
    buzzKickMs: 16,
    buzzBandMs: 24,
    buzzSeedMs: 8,
    buzzPushMs: 6,
    buzzPuddleMs: 30,
    buzzHarvestMs: 14,
  },
} satisfies GameDataInput['farming'];
