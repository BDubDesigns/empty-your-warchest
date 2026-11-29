import { z } from 'zod';

// The level-up reveal: what each skill's levels unlock, and how the reveal card plays. Its own
// file, like the farm's, so the shared schema stays small.

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'Use a lower_snake_case id');
const positive = z.number().positive();
const positiveInt = z.number().int().positive();
const nonNegative = z.number().nonnegative();

/** One thing a level unlocks, as the reveal shows it: a line of text and an emoji icon. */
const unlockText = {
  text: z.string().min(1),
  icon: z.string().min(1).optional(),
};

/**
 * A skill's unlock: at one `level`, or at every `every`th level (5, 10, 15 …, up to the max
 * level) for rules that are a formula rather than a list (a worker every 5 Command levels).
 */
const unlockSchema = z.union([
  z.object({ level: z.number().int().min(2), ...unlockText }).strict(),
  z.object({ every: positiveInt, ...unlockText }).strict(),
]);

/** A sound in the reveal: a clip by name (see levelReveal.ts), its volume and pitch (cents). */
const cueSchema = z.object({
  clip: id,
  volume: z.number().min(0).max(1),
  detune: z.number(),
  /** After the moment it marks (seconds). */
  delay: nonNegative.default(0),
});

export const levelUpsSchema = z.object({
  /**
   * What each skill's levels unlock, by skill id. Checked at startup against the stations' own
   * level rules (racks, heads, batches, plots, flocks, workers …): every level where a station's
   * content changes needs an entry here, and every entry's level must change something.
   */
  unlocks: z.record(id, z.array(unlockSchema)),
  /**
   * The reveal card, after a round, for each level gained with unlocks. Seconds throughout: it
   * waits `delay` after the round's card shows, then the title bursts in over `burst`; the first
   * unlock drips in `firstDrip` after that and each next one `drip` after the last (closer, if
   * that would end past `cooldown.most`), each taking `dripIn` to land and then bumping over
   * `bump.seconds`: up to `bump.scale` times its size, tilted `bump.tilt` degrees (each row the
   * other way), and back. Only the button confirms, and only once the cooldown ends: when the
   * last unlock has landed, but at least `cooldown.least` and at most `cooldown.most` after the
   * card shows. Taps elsewhere never do (once it's ready they nudge the button). The button
   * fills over the cooldown, then a shine sweeps it over `shine`. Reduced motion: no bump, no
   * shine, no nudge.
   */
  reveal: z.object({
    delay: nonNegative,
    burst: positive,
    firstDrip: nonNegative,
    drip: positive,
    dripIn: positive,
    bump: z.object({ seconds: positive, scale: z.number().min(1), tilt: nonNegative }),
    cooldown: z.object({ least: positive, most: positive }),
    shine: positive,
    /** The line over the skill and level ("Level up!"). */
    kicker: z.string().min(1),
    /** The confirm button, picked by level (level mod length), so it varies but replays. */
    buttons: z.array(z.string().min(1)).min(1),
    /** "1 of 2" when a round gained several levels with unlocks. `{n}` and `{of}` fill in. */
    page: z.string().min(1),
    /** A level-up mid-round says this instead of listing the unlocks, saving them for the card. */
    teaser: z.string().min(1),
    /** Sparkles bursting out of the level number, by graphics tier; rays behind it on high only. */
    sparkles: z.object({ high: z.number().int().min(0), low: z.number().int().min(0) }),
    rays: z.object({ high: z.boolean(), low: z.boolean() }),
    /** How far the sparkles fly (px) and for how long. */
    sparkleReach: z.object({ min: positive, max: positive }),
    sparkleSeconds: positive,
    buzz: z.object({ burstMs: nonNegative, dripMs: nonNegative, confirmMs: nonNegative }),
    sounds: z.object({
      burst: z.array(cueSchema),
      /** Each unlock's drip: its pitch rises `dripStep` cents with each one. */
      drip: cueSchema,
      dripStep: z.number(),
      confirm: z.array(cueSchema),
    }),
  }),
});

export type LevelUps = z.output<typeof levelUpsSchema>;
export type LevelUnlockEntry = LevelUps['unlocks'][string][number];
export type LevelRevealFeel = LevelUps['reveal'];
export type RevealCue = z.output<typeof cueSchema>;
