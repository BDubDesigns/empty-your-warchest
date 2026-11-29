import { z } from 'zod';

// The farm (Farming): its own file, like the characters', so the shared schema stays small.

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'Use a lower_snake_case id');
const name = z.string().min(1);
const fraction = z.number().min(0).max(1);
const positive = z.number().positive();
const positiveInt = z.number().int().positive();
const nonNegative = z.number().nonnegative();
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a #rrggbb colour');
const rangeSchema = z.object({ min: nonNegative, max: nonNegative });
const starsSchema = z.object({ one: positive, two: positive, three: positive });

/** How a crop is drawn as it grows: a rosette of leaves (woad) or a tall stalk with a head. */
export const cropShapes = ['rosette', 'stalk'] as const;

/**
 * A crop: planted from a `seed` (an item, from the bird hunt), each seed in the hole grows into one
 * plant giving `yield` of `item`. It grows for `growMinutes` of the workers' time (playing, and away
 * up to their cap) at 1 star, faster with more. Open from `level` of Farming,
 * with `starter` seeds then.
 */
const cropSchema = z.object({
  id,
  name,
  seed: id,
  item: id,
  level: positiveInt,
  starter: z.number().int().nonnegative(),
  growMinutes: positive,
  yield: positiveInt,
  /** The picture on the signpost and the seed buttons. */
  icon: z.string().min(1),
  look: z.object({
    shape: z.enum(cropShapes),
    /** Leaves, the stalk, and the flower or head that shows once it's ripe. */
    leaf: hexColor,
    stem: hexColor,
    flower: hexColor,
    /** The sunflower's dark middle (a rosette's flowers have none: the same as `flower`). */
    centre: hexColor,
    /** How tall one plant is when grown (m). */
    height: positive,
  }),
});

/** The digging tools: the shovel is quick, the hand spade slow and precise, the boot kicks back. */
export const digTools = ['shovel', 'spade', 'boot'] as const;

/** Feel numbers for a round at a plot. The debug menu can override them live. */
export const farmingFeelSchema = z.object({
  /** How fast the hole grows while held (m of radius a second): the shovel, then the spade. */
  shovelRate: positive,
  spadeRate: positive,
  /** How fast the boot kicks dirt back in while held (m of radius a second). */
  bootRate: positive,
  /** A scoop of dirt flies off the shovel or spade every this long while digging (seconds). */
  scoopSeconds: positive,
  /** The can soaks `pourRate` of an even wetting a second into the cell under its spout. */
  pourRate: positive,
  /** The spout pours `liftPx` (CSS px) above the finger, so the stream isn't under it. */
  liftPx: nonNegative,
  /** A swipe inward over the pile pushes this many sectors' worth of dirt a metre. */
  pushPerMetre: positive,
  shakeStrength: nonNegative,
  /**
   * Vibration (ms): a scoop, a kick, the hole reaching its band, a seed in, a push of dirt, a
   * puddle forming, a harvest.
   */
  buzzScoopMs: nonNegative,
  buzzKickMs: nonNegative,
  buzzBandMs: nonNegative,
  buzzSeedMs: nonNegative,
  buzzPushMs: nonNegative,
  buzzPuddleMs: nonNegative,
  buzzHarvestMs: nonNegative,
});

/** How the farm draws on a graphics tier (only looks: the rules are the same on both). */
const farmingTierLookSchema = z.object({
  /** The most device pixels drawn per CSS pixel, and whether the sun casts shadows. */
  pixelRatio: positive,
  shadows: z.boolean(),
  /** The textured grass round the plots (else plain green). */
  grass: z.boolean(),
  /** Each plot's soil is a grid of this many squares a side (the dug hole and piles bend it). */
  soilSegments: positiveInt,
  /** Trees along the edge of the field, drops in the can's stream, and clods of dirt flying. */
  trees: z.number().int().nonnegative(),
  drops: z.number().int().nonnegative(),
  clods: z.number().int().nonnegative(),
});

/**
 * Farming at the farm (Farming 2.0, Brandon, Nov 28). A round is one plot: tap an empty one, dig
 * its hole to a ring, drop the seeds in, swipe the dug dirt back over them, and sweep the can over
 * the mound. Stars set how fast it grows. Crops grow on real time (the workers' clock), and a
 * swipe across ripe plots harvests them. A worker can tend a plot: replanting its pinned crop at 1
 * star and harvesting it onto the farm's pile. Nothing ever dies; a ripe crop waits.
 */
export const farmingSchema = z.object({
  /** Plots open from each Farming level: the most whose `level` is reached. */
  plots: z.array(z.object({ level: positiveInt, count: positiveInt })).min(1),
  /** Seeds in a hole from each Farming level: the most whose `level` is reached (seeds you have cap it). */
  seedsPerHole: z.array(z.object({ level: positiveInt, count: positiveInt })).min(1),
  crops: z.array(cropSchema).min(1),
  /**
   * The dig. The hole's `target` radius (m) is picked by the seeded RNG between min and max; it's
   * in its band within `band` m of it either way. The seeds go in once it's at least `minToPlant`
   * of the target; it can't be dug past `most` m. The boot kicks it back to `kickUnder` m under the
   * target, never further, so a bit has to be dug out again.
   */
  dig: z.object({
    target: rangeSchema,
    band: positive,
    minToPlant: fraction,
    most: positive,
    kickUnder: nonNegative,
  }),
  /**
   * Covering: the dug dirt lies round the rim in `sectors` heaps; a push moves dirt from the heap
   * it's over and `spread` of that from each heap beside it. It's covered once `need` of the dirt
   * is back in.
   */
  cover: z.object({
    sectors: z.number().int().min(3),
    spread: fraction,
    need: fraction,
  }),
  /**
   * Watering ("sweep the soil"): the mound (`moundScale` times the hole's radius) is a grid of
   * moisture cells `cell` m across, the cells in its circle counting (a bigger mound has more). The
   * can soaks the cell under its spout and, by `kernel[ring]`, the cells `ring` cells round it. A cell is evenly wet from
   * `band.low` to `band.high` of an even wetting (1); past `puddle` it shows a puddle. Done shows
   * once `doneAt` of the cells are wet at all (from `band.low`); the watering is good from `good`
   * of them in the band.
   */
  water: z.object({
    moundScale: positive,
    cell: positive,
    kernel: z.array(nonNegative).min(1),
    band: z.object({ low: positive, high: positive }),
    puddle: positive,
    doneAt: fraction,
    good: fraction,
  }),
  /**
   * Stars: 1 for planting at all, +1 for a hole that ended in its band, +1 for a good first
   * watering. They set how fast the plot grows (times the crop's speed: 1 star is its normal pace).
   */
  growSpeed: starsSchema,
  /**
   * XP, paid at harvest: each item harvested (the re-watering's bonus too) is worth its crop's
   * `growMinutes` times this. The crop's own minutes, not the stars' quicker ones, so a better
   * round never pays less a seed.
   */
  xpPerGrowMinute: nonNegative,
  /**
   * Re-watering: once `after` of the growing is done, the plot can be watered again (the same
   * sweep, optional, never by a worker): that adds `bonus` crop to its harvest, however many seeds.
   */
  rewater: z.object({ after: fraction, bonus: positiveInt }),
  /** A worker (or Skip) plants at this many stars. */
  worker: z.object({ stars: z.number().int().min(1).max(3) }),
  /**
   * Looks. Plots are `plotSize` square (m), `plotGap` apart, in `columns`; the soil is raised
   * `bedHeight`. The camera looks down `pitch` degrees with a `fov`, fitting the field and `margin`
   * round it (in a round, `roundPitch` degrees at `roundView` m of the plot round the hole). Growth
   * stages are shares of the growing time: a sprout from `sprout`, young from `young`, grown from
   * `grown`. Soil: the dry, wet, freshly dug and puddle (the sky in it) tints over the soil photo,
   * lifted `soilLift` times; how deep a hole is for its radius, and how high the dug dirt heaps
   * and the mound rises (m).
   */
  looks: z.object({
    plotSize: positive,
    plotGap: nonNegative,
    columns: positiveInt,
    bedHeight: positive,
    pitch: z.number().min(10).max(89),
    roundPitch: z.number().min(10).max(89),
    fov: z.number().min(10).max(100),
    margin: nonNegative,
    roundView: positive,
    stages: z.object({ sprout: fraction, young: fraction, grown: fraction }),
    soil: z.object({ dry: hexColor, wet: hexColor, dug: hexColor, puddle: hexColor }),
    soilLift: positive,
    /**
     * How water looks in the soil. Moisture goes into a `texels`-square texture over each plot (0
     * to 1 is 0 to `scale` wettings), blurred `blur` times so wet edges feather. Wet soil is the
     * photo times `soil.wet`, with `gloss` of the specular at `shine.wet` shininess; a puddle has
     * `puddleGloss` at `shine.puddle`, `sky` of the sky (`soil.puddle`) in it, its rim `rim`
     * darker and a moving glint `glint` bright. The mound's edge is a furrow `moundRim` darker.
     */
    wet: z.object({
      texels: z.number().int().min(8).max(128),
      blur: z.number().int().nonnegative(),
      scale: positive,
      specular: hexColor,
      gloss: nonNegative,
      puddleGloss: nonNegative,
      shine: z.object({ wet: positive, puddle: positive }),
      sky: fraction,
      rim: fraction,
      glint: nonNegative,
      moundRim: fraction,
    }),
    /**
     * Each plot's wooden signpost (m): a `post` tall and `postWidth` thick, standing `inset` in
     * from the plot's near left corner, with a board `board.w` by `board.h` (and `board.d` thick)
     * at its top. The board's picture (the pinned crop and its seeds) is `text` of its height.
     */
    sign: z.object({
      post: positive,
      postWidth: positive,
      inset: z.object({ x: nonNegative, z: nonNegative }),
      board: z.object({ w: positive, h: positive, d: positive }),
      text: fraction,
    }),
    holeDepth: positive,
    pileHeight: positive,
    moundHeight: positive,
    treeDistance: rangeSchema,
    treeHeight: rangeSchema,
    seed: z.number().int(),
    tiers: z.object({ high: farmingTierLookSchema, low: farmingTierLookSchema }),
  }),
  feel: farmingFeelSchema,
});
