import type { GameDataInput } from './schema';

// The hand-made tutorial clearings, the generator for every other round, and the feel. All
// numbers are first guesses, meant to be tuned on a phone.
export const woodcutting = {
  recipe: 'fell_tree',
  chainExponent: 2,
  comboCallouts: [
    { trees: 4, text: 'Nice!' },
    { trees: 5, text: 'Huge!' },
    { trees: 6, text: 'Paul Bunyan!' },
  ],
  // The tutorials' hand-made clearings (Brandon, Nov 28: authored, guided, with obvious chains).
  // Each lesson's trees stand well over a falling tree's reach (height + canopy + trunk, 125–135)
  // from every other lesson's, so no shot can do anything but the lesson (a unit test sweeps every
  // aim from every tree to prove it).
  clearings: [
    {
      id: 'tutorial_chains',
      width: 360,
      height: 640,
      canopyRadius: 28,
      trunkRadius: 7,
      canopyStart: 0.3,
      trees: [
        // A straight row of 3.
        { id: 'a1', x: 90, y: 80, height: 90 },
        { id: 'a2', x: 160, y: 80, height: 90 },
        { id: 'a3', x: 230, y: 80, height: 90 },
        // A row of 4 at a slight angle, spaced wider: an aim that's off grows at every knock
        // (about ±6° works), so it needs care.
        { id: 'b1', x: 40, y: 215, height: 90 },
        { id: 'b2', x: 132, y: 240, height: 90 },
        { id: 'b3', x: 224, y: 264, height: 90 },
        { id: 'b4', x: 315, y: 289, height: 90 },
        // A long row of 5, to show what a long chain is worth (5 × 5 logs).
        { id: 'c1', x: 40, y: 470, height: 90 },
        { id: 'c2', x: 110, y: 470, height: 90 },
        { id: 'c3', x: 180, y: 470, height: 90 },
        { id: 'c4', x: 250, y: 470, height: 90 },
        { id: 'c5', x: 320, y: 470, height: 90 },
      ],
    },
    {
      id: 'tutorial_forks',
      width: 360,
      height: 640,
      canopyRadius: 28,
      trunkRadius: 7,
      canopyStart: 0.3,
      trees: [
        // A forked tree: its two trunks fall 25° either side of the aim, each onto a row of 2.
        { id: 'g1', x: 180, y: 110, height: 100, forks: [-25, 25] },
        { id: 'g2', x: 210, y: 173, height: 90 },
        { id: 'g3', x: 237, y: 232, height: 90 },
        { id: 'g4', x: 150, y: 173, height: 90 },
        { id: 'g5', x: 123, y: 232, height: 90 },
        // Another, its rows fanning out to the right, with the cabin close on its clockwise side.
        { id: 'h1', x: 70, y: 450, height: 100, forks: [-25, 25] },
        { id: 'h2', x: 133, y: 420, height: 90 },
        { id: 'h3', x: 192, y: 393, height: 90 },
        { id: 'h4', x: 133, y: 480, height: 90 },
        { id: 'h5', x: 192, y: 507, height: 90 },
      ],
      cabin: { x: 100, y: 590, width: 96, depth: 64, height: 60 },
    },
    {
      id: 'tutorial_hazards',
      width: 360,
      height: 640,
      canopyRadius: 28,
      trunkRadius: 7,
      canopyStart: 0.3,
      trees: [
        // Too far to reach the row itself: it has to go through the boulder.
        { id: 'd1', x: 60, y: 130, height: 90 },
        { id: 'd2', x: 205, y: 130, height: 90 },
        { id: 'd3', x: 258, y: 130, height: 90 },
        // A row with the cabin right behind its first tree.
        { id: 'e1', x: 125, y: 520, height: 90 },
        { id: 'e2', x: 195, y: 520, height: 90 },
        { id: 'e3', x: 265, y: 520, height: 90 },
      ],
      // The boulder rolls at most a roll (260) from here: never near the cabin's row.
      boulders: [{ id: 'r1', x: 140, y: 130, radius: 20 }],
      cabin: { x: 44, y: 520, width: 64, depth: 96, height: 60 },
    },
    {
      id: 'tutorial_forage',
      width: 360,
      height: 640,
      canopyRadius: 28,
      trunkRadius: 7,
      canopyStart: 0.3,
      trees: [
        // A row of mossy trees.
        { id: 'f1', x: 90, y: 150, height: 90 },
        { id: 'f2', x: 160, y: 150, height: 90 },
        { id: 'f3', x: 230, y: 150, height: 90 },
        // A mushroom tree knocking the next onto a patch it can't reach itself.
        { id: 'm1', x: 100, y: 450, height: 90 },
        { id: 'm2', x: 170, y: 450, height: 90 },
      ],
      forage: {
        trees: [
          { tree: 'f1', moss: 2 },
          { tree: 'f2', moss: 1 },
          { tree: 'f3', moss: 2 },
          { tree: 'm1', mushrooms: 1 },
        ],
        patches: [{ id: 'p1', x: 250, y: 450 }],
      },
    },
  ],
  baseClearing: 'tutorial_chains',
  // Tutorial 1 opens the very first round, the moss and mushrooms one the first round at level 5,
  // the cabin and boulders one at 10, and the forked trees one at 15, each when what it teaches
  // unlocks. Aims are
  // degrees (0 right, 90 down the screen); `tolerance` is how close the aim must be for the guide
  // to say it's lined up (every aim that close works, see the tests). XP (Brandon, Nov 28: each
  // step a round or two after the last; a guess, to tune): a typical round banks about 45 logs
  // (225 XP). Tutorial 1 banks 50 logs and a 13-log star bonus (315 XP), + 50 = 365, level 4;
  // a round later 590, level 6 (5 needs 388). The moss tutorial banks 13 logs and a 3-log bonus
  // (80 XP), + 150 = 820, level 8; two rounds later 1,270, level 10 (needs 1,154; one is 1,045).
  tutorials: [
    {
      id: 'chains',
      name: 'Tutorial: Chains',
      banner: 'Chains',
      done: 'tutorial.woodcutting',
      level: 1,
      clearing: 'tutorial_chains',
      xp: 50,
      lessons: [
        {
          id: 'row',
          text: 'Fell the ringed tree along the row: each knocks over the next',
          tree: 'a1',
          aim: 0,
          tolerance: 8,
          trees: ['a1', 'a2', 'a3'],
        },
        {
          id: 'angled_row',
          text: 'Aim true and chop on yellow: a sloppy chop throws the aim off',
          tree: 'b1',
          aim: 15.7,
          tolerance: 3,
          trees: ['b1', 'b2', 'b3', 'b4'],
        },
        {
          id: 'long_row',
          text: 'The longer the chain, the richer the haul: fell all five',
          tree: 'c1',
          aim: 0,
          tolerance: 8,
          trees: ['c1', 'c2', 'c3', 'c4', 'c5'],
        },
      ],
    },
    {
      id: 'forage',
      name: 'Tutorial: Moss and Mushrooms',
      banner: 'Moss and Mushrooms',
      done: 'tutorial.woodcutting.forage',
      level: 5,
      clearing: 'tutorial_forage',
      xp: 150,
      lessons: [
        {
          id: 'moss',
          // {moss}, {redCaps} and {patch} are filled in from the forage rules (see lessonText).
          text: 'Each mossy tree drops {moss} for brewing: fell the row',
          tree: 'f1',
          aim: 0,
          tolerance: 8,
          trees: ['f1', 'f2', 'f3'],
        },
        {
          id: 'mushrooms',
          text: 'A mushroom tree drops {redCaps} and a patch yields {patch}: land a tree on it',
          tree: 'm1',
          aim: 0,
          tolerance: 8,
          trees: ['m1', 'm2'],
          patches: ['p1'],
        },
      ],
    },
    {
      id: 'hazards',
      name: 'Tutorial: Cabins and Boulders',
      banner: 'Cabins and Boulders',
      done: 'tutorial.woodcutting.hazards',
      level: 10,
      clearing: 'tutorial_hazards',
      xp: 0,
      lessons: [
        {
          id: 'boulder',
          text: 'Knock the boulder and it rolls on through the trees beyond',
          tree: 'd1',
          aim: 0,
          tolerance: 8,
          trees: ['d1', 'd2', 'd3'],
        },
        {
          id: 'cabin',
          text: 'Fell it clear of the cabin: a cabin hit caps the round at 1 star',
          tree: 'e1',
          aim: 0,
          tolerance: 8,
          trees: ['e1', 'e2', 'e3'],
        },
      ],
    },
    {
      id: 'forks',
      name: 'Tutorial: Forked Trees',
      banner: 'Forked Trees',
      done: 'tutorial.woodcutting.forks',
      level: 15,
      clearing: 'tutorial_forks',
      xp: 0,
      lessons: [
        {
          id: 'fork',
          text: 'A forked tree (×2) falls as two trunks: each knocks over its own row',
          tree: 'g1',
          aim: 90,
          tolerance: 8,
          trees: ['g1', 'g2', 'g3', 'g4', 'g5'],
        },
        {
          id: 'fork_cabin',
          text: 'Its trunks fall either side of the aim: keep both clear of the cabin',
          tree: 'h1',
          aim: 0,
          tolerance: 8,
          trees: ['h1', 'h2', 'h3', 'h4', 'h5'],
        },
      ],
    },
  ],
  // Long enough to see what went wrong; after a cabin hit, to watch it come down.
  tutorialRetry: { seconds: 1.6, cabinSeconds: 3.2 },
  // A tutorial's words around its lessons (Brandon, Nov 28: short, plain, a little old-timey).
  tutorialText: {
    lesson: 'Tutorial · Lesson {n} of {count}',
    linedUp: 'Lined up! Tap Chop',
    aim: 'pull back to match the arrow',
    retry: 'Not quite! Try again',
    cabinRetry: 'Cabin hit! Try again',
    reward: 'Lessons learned: +{xp} XP',
  },
  generator: {
    trees: { min: 14, max: 18 },
    height: { min: 90, max: 120 },
    heightStep: 5,
    spacing: 66,
    margin: 30,
    forkedShare: 0.12,
    forkSpread: { min: 20, max: 30 },
    minBestChain: 3,
    attempts: 40,
    aimSamples: 120,
    // About two trees wide, among the trees, where at least 4 can fall on it.
    cabin: { width: 96, depth: 64, height: 60, gap: 24, fenceGap: 50, reachTrees: 4 },
    // Big enough to read beside a tree: a little smaller than a canopy.
    boulders: { count: { min: 1, max: 3 }, radius: 20, gap: 26 },
  },
  // Par comes from trying every fall direction, so it finds chains people often miss: stars are
  // given well short of it.
  // A cabin hit makes it a 1-star round (no star bonus), however well it was going.
  stars: { two: 0.4, three: 0.7, cabinCap: 1 },
  starBonus: { two: 0.1, three: 0.25 },
  unlocks: [
    // Below 5 clearings are bare trees (Brandon, Nov 28): the moss tutorial teaches foraging.
    { level: 5, forage: true },
    // Below 10, no cabin or boulders either (Brandon, Nov 28): the cabin tutorial teaches them.
    { level: 10, hazards: true },
    { level: 10, trees: { min: 16, max: 20 } },
    // Forked trees are their own later mechanic (Brandon, Nov 28: with cabins they're frustrating
    // before you can aim well). When tree tiers come, this moves to the second wood.
    { level: 15, forks: true },
    { level: 20, fastFall: true },
    { level: 30, forkedShare: 0.2 },
    { level: 40, trees: { min: 18, max: 22 } },
  ],
  fastFall: { fallSeconds: 0.9, chainDelay: 0.12 },
  // Fell the rest (Brandon, Nov 28): at 3 stars, knock down what's left for 1 log a tree and end
  // the round, so the leftover singles needn't be chopped one by one.
  fellRest: { minStars: 3, logsPerTree: 1, angleTries: 16 },
  // The 💡 best shot (Brandon, Nov 29: if it's cheap): each tree every 4°, counted across 4° of
  // aim (a couple of nudges either way), the 16 best checked every half degree. 800–1,500
  // fellings a clearing: median 6–31 ms on a PC, so about 30–160 ms on a Galaxy A15 class phone
  // (more at higher levels), which is why it runs off the main thread. Never over 3,000.
  solver: { aimStep: 4, hold: 4, refineTop: 16, refineSplit: 8, maxEvaluations: 3000 },
  // Outside the fence: grass thick by the fence and thinning out, undergrowth, a wall of forest
  // (held back on the camera's side), and the woodcutter's track, woodpile and chopping block.
  // Foraging for brewing (M9, Brandon): 1 tree in 3 mossy (1–2 moss), 1 in 10 with mushrooms
  // (1 red cap), half the boulders mossy (1–2 moss, shed on the first hit), and 1–2 mushroom
  // patches a clearing worth 3 red caps each, once. Patches are a little smaller than a canopy.
  forage: {
    mossyTrees: { share: 1 / 3, item: 'moss', count: { min: 1, max: 2 } },
    mushroomTrees: { share: 0.1, item: 'red_cap', count: { min: 1, max: 1 } },
    mossyBoulders: { share: 0.5, item: 'moss', count: { min: 1, max: 2 } },
    patches: {
      count: { min: 1, max: 2 },
      item: 'red_cap',
      yield: 3,
      radius: 18,
      gap: 8,
      margin: 30,
      tries: 40,
    },
  },
  scenery: {
    seed: 11,
    plants: [
      {
        kind: 'grassTall',
        count: 900,
        height: { min: 18, max: 30 },
        reach: 330,
        bunch: 1.6,
        sway: 0.18,
      },
      {
        kind: 'grassShort',
        count: 1100,
        height: { min: 12, max: 20 },
        reach: 330,
        bunch: 1.3,
        sway: 0.15,
      },
      { kind: 'fern', count: 60, height: { min: 14, max: 22 }, reach: 300, bunch: 1.5, sway: 0.06 },
      {
        kind: 'plant',
        count: 30,
        height: { min: 12, max: 20 },
        reach: 300,
        bunch: 1.2,
        sway: 0.05,
      },
      { kind: 'bush', count: 24, height: { min: 20, max: 32 }, reach: 320, bunch: 1.1, sway: 0.02 },
      {
        kind: 'flowers',
        count: 40,
        height: { min: 8, max: 13 },
        reach: 220,
        bunch: 1.4,
        sway: 0.12,
      },
      { kind: 'rock', count: 14, height: { min: 10, max: 22 }, reach: 330, bunch: 1, sway: 0 },
      { kind: 'mushroom', count: 24, height: { min: 3, max: 5 }, reach: 200, bunch: 1.8, sway: 0 },
    ],
    sides: { far: 1, near: 1.6, left: 0.5, right: 0.5 },
    // A forest clearing worked by hand: grass with bare earth worn through in places.
    clearingWear: 0.45,
    windSpeed: 0.6,
    forest: {
      trees: 44,
      gap: 50,
      nearGap: 330,
      depth: 330,
      spacing: 55,
      height: { min: 100, max: 150 },
    },
    track: { x: 180, width: 46, length: 360 },
    woodpile: { x: 262, y: 700, rows: 4, length: 34, radius: 5 },
    block: { x: 112, y: 690, radius: 10, height: 12 },
    birds: { flock: { min: 5, max: 9 }, speed: 240, seconds: 3, chance: 0.35 },
  },
  feel: {
    meterSpeed: 1.1,
    timingWindow: 0.46,
    perfectWindow: 0.06,
    perfectWindowLight: 0.18,
    swingSeconds: 0.12,
    goodScatter: 8,
    glancingScatter: 20,
    chopPoints: 6,
    fullPullPoints: 3,
    perfectBonus: 1,
    fineAimStep: 1,
    fallSeconds: 1.5,
    fallEase: 2.5,
    chainDelay: 0.22,
    // About 2.4 tree heights, most of the clearing's width, over about 3 s; 80% kept per bounce.
    boulderRoll: 260,
    boulderSpeed: 180,
    boulderBounce: 0.8,
    shakeStrength: 1,
    hitStopMs: 70,
    buzzChopMs: 10,
    buzzPerfectMs: 22,
    buzzHitMs: 8,
    buzzLandMs: 12,
    buzzLandPerTreeMs: 4,
    buzzLandMaxMs: 30,
    // The cabin crash: a freeze, a punch in, then half a second at a third speed as it caves in;
    // the summary waits for the wreck to settle.
    crashHitStopMs: 90,
    crashShake: 0.45,
    crashPunch: 0.12,
    crashSlowMo: 0.35,
    crashSlowMoSeconds: 0.6,
    crashPush: 6,
    crashShove: 1.6,
    crashGravity: 14,
    crashFriction: 0.35,
    crashBounce: 0.1,
    crashRubble: 0.3,
    crashSagSeconds: 0.5,
    crashSettleSeconds: 2.6,
    buzzCrashMs: 70,
    buzzCrashPulses: 5,
    // Fell the rest: a quick ripple out from the middle, a tree every 0.07 s (all of them
    // started within 0.8 s), each down in 0.55 s (a chopped tree takes 1.5).
    fellRestGap: 0.07,
    fellRestSpread: 0.8,
    fellRestFallSeconds: 0.55,
    // Forked trees outlined in gold (Brandon, Nov 28: "a little rough to tell which one is a
    // double"): about 2 clearing units, a couple of pixels on a phone at the overview.
    forkOutlineWidth: 0.07,
    // A Y-shaped oak (Brandon, Nov 28): one trunk to 42% of the height, then two limbs.
    forkHeight: 0.42,
    // A forked pine is a twin-leader pine: one trunk to 60% of the height, then two leaders leaning
    // 20° apart while it stands (they swing out to their fall lines as it falls).
    pineForkHeight: 0.6,
    pineLean: 20,
  },
} satisfies GameDataInput['woodcutting'];
