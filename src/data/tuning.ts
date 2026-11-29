import type { GameDataInput } from './schema';

export const tuning = {
  // RuneScape's constants: level 2 at 83 XP, level 99 at 13,034,431 XP.
  xpCurve: { maxLevel: 99, base: 300, doublingLevels: 7, divisor: 4 },
  // Attack Run: "you recover about half of the thrown spears".
  weaponRecoveryOnWin: 0.5,
  // Guesses, to tune from `screen.load` / `screen.preload` in phone logs. A loading card that pops
  // up and vanishes at once reads as a flicker, so it only shows once a station is clearly slow.
  // A 3D screen shown again draws within about half a second on a phone (its context back and its
  // scene uploaded): the old screen stays up that long. Past the cap it's shown anyway.
  screens: { preloadIdleTimeoutMs: 1000, loadingCardDelayMs: 250, wakeTimeoutMs: 3000 },
  // Guesses: about Android's own touch slop (8 dp) and a little over, and a drag has to be clearly
  // more across than up or down before it moves a slider, so a slightly slanted scroll still scrolls.
  debugSliders: { slopPx: 10, sideways: 1.2 },
  // Five taps within 2.5 s in the bottom-left 72 px toggles the Debug button (Brandon: "tap 5 times
  // in the bottom left corner"); ?debug shows it.
  debugGesture: { taps: 5, windowMs: 2500, cornerPx: 72, urlParam: 'debug' },
} satisfies GameDataInput['tuning'];
