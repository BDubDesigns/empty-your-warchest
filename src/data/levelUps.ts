import type { GameDataInput } from './schema';

// What each skill's levels unlock, as the level-up reveal shows them, and how the reveal plays.
// The rules themselves stay with each station (woodcutting's unlocks, the fire pit's rack sizes,
// the bench's batch sizes …); a startup check makes sure every level where one changes has a line
// here, and every line here is a level where something changes. Wording is a first draft; the
// timings are first guesses, meant to be tuned on a phone.
export const levelUps = {
  unlocks: {
    woodcutting: [
      { level: 5, text: 'Moss and mushrooms to forage', icon: '🍄' },
      { level: 10, text: 'Cabins and boulders', icon: '🛖' },
      { level: 10, text: 'Bigger clearings: up to 20 trees', icon: '🌲' },
      { level: 15, text: 'Forked trees', icon: '🌳' },
      { level: 20, text: 'Fast fall: a switch for faster falling trees', icon: '⚡' },
      { level: 30, text: 'More forked trees', icon: '🌳' },
      { level: 40, text: 'Denser clearings: up to 22 trees', icon: '🌲' },
    ],
    splitting: [
      { level: 3, text: 'The 7-way head', icon: '🪓' },
      { level: 5, text: 'The 8-way head', icon: '🪓' },
      { level: 8, text: 'The 9-way head', icon: '🪓' },
      { level: 11, text: 'The 10-way head', icon: '🪓' },
      { level: 14, text: 'The 11-way head', icon: '🪓' },
      { level: 17, text: 'The 12-way head', icon: '🪓' },
      { level: 21, text: 'The 13-way head', icon: '🪓' },
      { level: 25, text: 'The 14-way head', icon: '🪓' },
      { level: 30, text: 'The 15-way head', icon: '🪓' },
      { level: 35, text: 'The 16-way head', icon: '🪓' },
    ],
    firemaking: [
      { level: 5, text: 'A bigger rack: 4 fires under 8 staves', icon: '🔥' },
      { level: 10, text: 'A bigger rack: 5 fires under 10 staves, 3 logs a fire', icon: '🔥' },
      { level: 15, text: 'A bigger rack: 6 fires under 12 staves', icon: '🔥' },
      { level: 20, text: 'A bigger rack: 7 fires under 14 staves', icon: '🔥' },
      { level: 25, text: 'A bigger rack: 8 fires under 16 staves', icon: '🔥' },
      { level: 30, text: 'The biggest rack: 9 fires under 18 staves', icon: '🔥' },
    ],
    // Nothing at the cauldron changes with Alchemy level yet.
    alchemy: [],
    archery: [
      { level: 10, text: 'Bigger flocks, with more jays and crows', icon: '🐦' },
      { level: 25, text: 'Bigger flocks again, and more crows', icon: '🐦‍⬛' },
    ],
    fletching: [
      { level: 5, text: 'A bigger bench: batches of up to 2 arrows', icon: '🏹' },
      { level: 10, text: 'A bigger bench: batches of up to 3 arrows', icon: '🏹' },
      { level: 15, text: 'A bigger bench: batches of up to 4 arrows', icon: '🏹' },
      { level: 20, text: 'A bigger bench: batches of up to 5 arrows', icon: '🏹' },
      { level: 30, text: 'The biggest bench: batches of up to 6 arrows', icon: '🏹' },
    ],
    // The crops all open at level 1 so far: a later crop gets its line here.
    farming: [
      { level: 5, text: 'Bigger holes: 2 seeds a hole', icon: '🌰' },
      { level: 10, text: '2 more plots: 6 to plant', icon: '🌱' },
      { level: 10, text: 'Bigger holes: 3 seeds a hole', icon: '🌰' },
      { level: 20, text: 'Bigger holes: 4 seeds a hole', icon: '🌰' },
      { level: 25, text: '2 more plots: 8 to plant', icon: '🌱' },
      { level: 30, text: 'The biggest holes: 5 seeds a hole', icon: '🌰' },
    ],
    // Command's are formulas, not lists: a worker, and a spear on the ballista's volley, every 5.
    command: [
      { every: 5, text: 'Another worker joins the camp', icon: '🧑‍🌾' },
      { every: 5, text: 'The ballista: one more spear a volley', icon: '🎯' },
    ],
  },
  reveal: {
    // Long enough for the round's card and its stars to pop in first.
    delay: 0.9,
    burst: 0.5,
    firstDrip: 0.55,
    // Brandon's "drip reveal": about 0.4 s apart.
    drip: 0.4,
    dripIn: 0.38,
    // Brandon's, Nov 29: each row, once in, bumps up with a few degrees' tilt (each the other way
    // to the last), then settles; 1.06 times keeps a full-width row inside the card (1.15 didn't).
    bump: { seconds: 0.3, scale: 1.06, tilt: 3 },
    // Brandon's, Nov 28: taps do nothing until the last unlock is in, about 2 s, never past 3, so
    // the card can't be tapped away by accident. The button fills as it counts down, then shines.
    cooldown: { least: 1.8, most: 3 },
    shine: 0.7,
    kicker: 'Level up!',
    buttons: ['Huzzah!', 'Onward!', 'Splendid!', 'Hurrah!'],
    page: '{n} of {of}',
    teaser: 'New unlocks after the round!',
    sparkles: { high: 28, low: 12 },
    rays: { high: true, low: false },
    sparkleReach: { min: 70, max: 150 },
    sparkleSeconds: 0.9,
    buzz: { burstMs: 45, dripMs: 12, confirmMs: 20 },
    sounds: {
      // A rising three-note ding, like woodcutting's level-up callout and one note more.
      burst: [
        { clip: 'star', volume: 0.75, detune: 300, delay: 0 },
        { clip: 'star', volume: 0.75, detune: 700, delay: 0.14 },
        { clip: 'star', volume: 0.8, detune: 1000, delay: 0.28 },
      ],
      drip: { clip: 'star', volume: 0.5, detune: 0, delay: 0 },
      dripStep: 200,
      confirm: [{ clip: 'latch', volume: 0.6, detune: 0, delay: 0 }],
    },
  },
} satisfies GameDataInput['levelUps'];
