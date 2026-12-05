import { z } from 'zod';

// The castle camp: a three.js diorama of your castle (Castle Camp & Raids, C1). Its own file, like
// the farm's, so the shared schema stays small. Metres; the gate faces +z, toward the camera; y is
// up.

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'Use a lower_snake_case id');
const name = z.string().min(1);
const fraction = z.number().min(0).max(1);
const positive = z.number().positive();
const positiveInt = z.number().int().positive();
const nonNegative = z.number().nonnegative();
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a #rrggbb colour');
const vec2 = z.tuple([z.number(), z.number()]);
const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const size2 = z.tuple([positive, positive]);

/**
 * A piece set down in the camp: a kit piece (`node`, a node of the camp's kit), a model file
 * (`model`, a key of `models`) or a chopping stump (`stump`: its radius, m, and `height`; drawn in
 * the woodcutting screen's bark and end grain, as its chopping block is), at `at` from what it belongs to (a building's plot, or an outside
 * spot), turned `turn` degrees and scaled `scale`. `decor` pieces are left out on the Low tier.
 */
const campPieceSchema = z
  .object({
    node: name.optional(),
    model: id.optional(),
    stump: positive.optional(),
    at: vec3.default([0, 0, 0]),
    turn: z.number().default(0),
    scale: positive.default(1),
    /** A model's height (m), when it's a model file (they come in their own sizes), or a stump's. */
    height: positive.optional(),
    decor: z.boolean().default(false),
  })
  .refine(
    (piece) =>
      [piece.node, piece.model, piece.stump].filter((kind) => kind !== undefined).length === 1,
    { message: 'A piece is one of a kit node, a model or a stump' },
  )
  .refine((piece) => piece.stump === undefined || piece.height !== undefined, {
    message: 'A stump needs its height',
  });

/**
 * Where a station's workers stand and what they do (C1c-2b): the `clip` (a character clip) they
 * play, and a spot (x, z from the station's middle, or the fields' front) and the way each faces
 * (degrees, 0 toward +z) for the first worker, the second and so on. A crew bigger than its spots
 * shows only as many.
 */
const campWorkSchema = z.object({
  clip: id,
  spots: z.array(z.tuple([z.number(), z.number(), z.number()])).min(1),
  /** How high they stand (m): the hunting stand's lookout is up on its platform. */
  y: nonNegative.default(0),
  /** What each of them holds (the characters' tools, by id): an axe to chop with. */
  tools: z.array(id).default([]),
});

/** A facade letter's pieces: a wall piece, and what goes in it (a window, a door), offset in it. */
const facadePieceSchema = z.object({
  node: name,
  turn: z.number().default(0),
  offset: vec3.default([0, 0, 0]),
});

/**
 * A family of wall pieces for the houses: what each facade letter puts in a 2 m module (`-` plain,
 * `w` a window, `d` a door), the post at each corner, and the gable that closes a roof's end.
 */
const wallKitSchema = z.object({
  letters: z.record(z.string().length(1), z.array(facadePieceSchema).min(1)),
  corner: name,
  gable: name,
});

/** One storey's string of facade letters per side, front (+z) first, as the castle's keep. */
const facadesSchema = z.object({
  front: z.array(z.string().min(1)).min(1),
  back: z.array(z.string().min(1)).min(1),
  left: z.array(z.string().min(1)).min(1),
  right: z.array(z.string().min(1)).min(1),
});

/**
 * A building in the camp. A `house` is kit walls `modules` (x, z) modules round and `storeys` high
 * under a tile roof (`roof`, stretched to the walls plus `overhang`), as the siege castle's keep is
 * built; a `tent` is a canvas ridge tent `size` (x, z, height); `open` is only its props (the fire
 * pit), `size` (x, z, height) giving its tap box. Every building has `props` round it, and its
 * `station` (none for the keep) opens when it's tapped.
 */
const buildingBase = {
  id,
  name,
  station: id.optional(),
  props: z.array(campPieceSchema).default([]),
  /**
   * A fire burning here (the fire pit's, the cauldron's), `at` (x, y, z) from the building's
   * middle, `scale` times the camp's fire (its flames, glow and embers).
   */
  fire: z.object({ at: vec3, scale: positive.default(1) }).optional(),
  /**
   * A brew in a pot here (the cauldron's): its surface `at` (x, y, z) from the building's middle,
   * `radius` m across to the pot's inside wall; bubbles and steam from the camp's `brew`.
   */
  brew: z.object({ at: vec3, radius: positive }).optional(),
  /**
   * Where its workers' pile shows as a heap (x, y, z from its middle), for a station that has
   * workers; without one, by the front right of its tap box.
   */
  heap: vec3.optional(),
  /** Where its workers stand, for a station that has workers. */
  work: campWorkSchema.optional(),
};
/**
 * A house's walls and roof. The roof's ridge runs along z (its gables, if it has them, face front
 * and back), or along x turned 90; a tower's pointed roof has none.
 */
const houseShape = {
  walls: id,
  modules: z.tuple([positiveInt, positiveInt]),
  storeys: positiveInt,
  facades: facadesSchema,
  roof: z.object({
    node: name,
    turn: z.union([z.literal(0), z.literal(90)]).default(0),
    overhang: nonNegative,
    gables: z.boolean().default(true),
  }),
};
const campBuildingSchema = z.discriminatedUnion('kind', [
  z.object({ ...buildingBase, kind: z.literal('house'), ...houseShape }),
  z.object({
    ...buildingBase,
    kind: z.literal('tent'),
    size: vec3,
    color: hexColor,
  }),
  z.object({
    ...buildingBase,
    kind: z.literal('open'),
    size: vec3,
  }),
]);

/**
 * A place outside the walls, along the path, where an outside station is: the `forest` (trees
 * scattered over `size` round it, clear of the path), a hunting `stand` (a platform on posts,
 * `height` up, `size` across, with a ladder), or the `fields` (one bed per farm plot the player
 * has, fenced). `at` is where it stands (its tap spot; the fields' front middle), `tap` its tap
 * box (x, z, height; the fields' is their fenced field, `tapHeight` high).
 */
const outsideBase = {
  id,
  name,
  station: id,
  at: vec2,
  props: z.array(campPieceSchema).default([]),
  /** Where its workers' pile shows as a heap (x, y, z from `at`); without one, by its tap box. */
  heap: vec3.optional(),
  /** Where its workers stand. */
  work: campWorkSchema.optional(),
};
const campOutsideSchema = z.discriminatedUnion('kind', [
  z.object({
    ...outsideBase,
    kind: z.literal('forest'),
    tap: vec3,
    /**
     * The woods: their middle and size (x, z), and the clearing kept round `at`. `fell` are the
     * trees its workers are felling (x, z from `at`), always there, at the clearing's edge.
     */
    woods: z.object({ at: vec2, size: size2, clear: positive, fell: z.array(vec2).default([]) }),
  }),
  z.object({
    ...outsideBase,
    kind: z.literal('stand'),
    tap: vec3,
    height: positive,
    size: size2,
  }),
  z.object({
    ...outsideBase,
    kind: z.literal('fields'),
    /**
     * The field: `width` across, a bed `bed` m deep for each farm plot the player has (what you
     * see is what counts: Brandon, Dec 2, a level 1 farm is small), growing back from `at`, its
     * front. `beds` is the count to lay before the player's is known: the starting plots.
     */
    width: positive,
    bed: positive,
    beds: positiveInt,
    tapHeight: positive,
    /** Fence pieces round the field (one every `fence.every` m), set back `fence.out` from it. */
    fence: z.object({ node: name, every: positive, out: nonNegative }),
    /**
     * The scarecrow, kept in the field's middle as it grows (turned `turn` degrees), moved `across`
     * m along the beds to stand in the gap between two crops.
     */
    scarecrow: z.object({ node: name, turn: z.number(), across: z.number() }),
  }),
]);

/** What each graphics tier draws (only looks: the camp is the same on both). */
const campTierSchema = z.object({
  shadows: z.boolean(),
  /** Every colour map's size (px), unless `textureSizes` names it. */
  textureSize: z.union([z.literal(256), z.literal(512), z.literal(1024)]),
  textureSizes: z.record(z.string(), z.union([z.literal(256), z.literal(512), z.literal(1024)])),
  /** The tree model and how many trees: in the woods, and round the camp. */
  trees: z.object({ model: z.string().min(1), woods: positiveInt, round: z.number().int() }),
  /** The `decor` pieces are drawn. */
  decor: z.boolean(),
  /** The fire's flickering light and its embers (only looks). */
  fireLight: z.boolean(),
  embers: z.boolean(),
  /** The canvas's pixels per CSS pixel, at most. */
  pixelRatio: positive,
  antialias: z.boolean(),
  /** The most workers drawn at each station, and standing idle (each a skinned figure). */
  workers: z.object({
    perStation: z.number().int().nonnegative(),
    idle: z.number().int().nonnegative(),
  }),
});

export const campSchema = z.object({
  /** The castle camp's kit (tools/camp/build.py) and the model files its pieces may use. */
  kit: z.string().min(1),
  models: z.record(id, z.string().min(1)),
  /** The houses' wall families, by id. */
  wallKits: z.record(id, wallKitSchema),
  /** A module's width and a storey's height (m): the kit's wall pieces' size. */
  module: positive,
  storey: positive,
  buildings: z.array(campBuildingSchema).min(1),
  /**
   * The keep: the building in the middle of the back, where the warchest is (later: tap its
   * chest). It stands on no plot.
   */
  keep: z.object({ building: id, at: vec2 }),
  /**
   * The workers with no station: where they stand idle (x, z, facing in degrees, in the camp),
   * each playing one of `clips` in turn.
   */
  idle: z.object({
    spots: z.array(z.tuple([z.number(), z.number(), z.number()])).min(1),
    clips: z.array(id).min(1),
  }),
  /**
   * The plots inside the walls, each `size` (x, z) round `at`. Each station building is on one; a
   * plot with no `building` is empty (drawn as a staked-out patch, room for the next station).
   */
  plots: z.array(z.object({ id, at: vec2, size: size2, building: id.optional() })).min(1),
  /**
   * The palisade: sharpened stakes round a rounded rectangle `halfSize` (x, z) about `middle`,
   * its corners `corner` m round, one every `stake.every` m, each `stake.radius` thick and
   * `stake.height` tall to its tip (`stake.tip` of that is the point), leaning and varying by the
   * seed. It's drawn only; building it comes later (C2). The gate is in the front (+z) middle: a
   * gap `gate.width` wide between two plank towers (`gate.tower`) with pointed tile roofs, its two
   * leaves standing open `gate.open` degrees.
   */
  palisade: z.object({
    middle: vec2,
    halfSize: size2,
    corner: positive,
    seed: z.number().int(),
    stake: z.object({
      radius: positive,
      height: positive,
      tip: positive,
      every: positive,
      sides: z.number().int().min(3),
      /** How much the stakes' heights vary (a share) and how far they lean (degrees). */
      vary: fraction,
      lean: nonNegative,
    }),
    gate: z.object({
      width: positive,
      /** Each tower: a house (one module square), on either side of the gap. */
      tower: z.object(houseShape),
      /** The leaves' height and thickness, and the beam over the gap (its height and size). */
      leaf: z.object({ height: positive, thickness: positive }),
      beam: z.object({ at: positive, size: positive }),
      /** How far the gate's leaves stand open (degrees). */
      open: z.number().min(0).max(120),
    }),
  }),
  /** The ways people walk, `width` m wide: the lane from the gate to the keep, the path out. */
  paths: z.array(z.object({ id, width: positive, points: z.array(vec2).min(2) })).min(1),
  outside: z.array(campOutsideSchema),
  /**
   * The camera: above, looking down `pitch` degrees from the gate side, a `fov` (vertical,
   * degrees) narrow enough that it reads as a diorama. It backs off until `fit` (x, z, m) fits on
   * the screen round what it looks at. It starts looking at `start` and a one-finger drag pans
   * it, the ground under the finger staying under it, within `pan` (min, max x and z). A touch that
   * moves less than `tapPx` is a tap; a tap off every building picks the nearest within `snapPx`.
   * Let go mid-drag and it glides on, slowing by `glide` a second.
   */
  camera: z.object({
    fov: positive,
    pitch: z.number().min(10).max(89),
    fit: size2,
    start: vec2,
    pan: z.object({ min: vec2, max: vec2 }),
    tapPx: positive,
    snapPx: nonNegative,
    glide: fraction,
    /**
     * Pinch (or a mouse wheel) zooms, from today's view (1, the farthest) in to `min` of that
     * distance, round the point between the fingers. The view eases to where it's asked to be,
     * `ease` a second (higher is snappier). A wheel's notch (100 px of delta) zooms by `wheel`
     * (a share). Zoomed in, the pan reaches further, so the screen's edges reach as far as they
     * do zoomed out: `loosen` of that (1 exactly, less keeps you nearer the middle).
     */
    zoom: z.object({
      min: z.number().gt(0).max(1),
      ease: positive,
      wheel: z.number().gt(0).lt(1),
      loosen: z.number().min(0).max(1.5),
    }),
  }),
  /**
   * The sign over each station: `lift` m over its tap box's top. Shut, it says the station's name
   * (and its Collect chip); open (one at a time), its level, what it makes and its workers too.
   */
  signs: z.object({ lift: nonNegative }),
  /**
   * Collecting a station's pile (C1c). A house's `roof` lifts on a hinge along its back, tilting
   * up `open` degrees and rising `rise` m, over `seconds` (and back down as the last piece lands).
   * The goods fly from `from` m over the top of the building (or spot) into the warchest's chest
   * at the keep's door: each piece takes `flight.seconds` plus `flight.perMetre` a metre it goes,
   * arcing `flight.arc` of the way it goes up (at least `flight.minArc` m), turning
   * `flight.spin` times on the way. How many pieces fly and how far apart, and the buzz as each
   * lands, are the workers' `pour`. Collect all pours every pile at once, each building
   * `allStagger` s after the one before.
   */
  collect: z.object({
    /** On the Collect chip, before the pile's count. */
    icon: z.string().min(1),
    roof: z.object({ open: z.number().min(0).max(120), rise: nonNegative, seconds: positive }),
    from: nonNegative,
    flight: z.object({
      seconds: positive,
      perMetre: nonNegative,
      arc: nonNegative,
      minArc: nonNegative,
      spin: nonNegative,
    }),
    allStagger: nonNegative,
    /**
     * The warchest's chest at the keep's door: a kit piece (its `base` and its `lid`) `at` (x, y, z)
     * from the keep's middle, turned `turn` degrees, scaled `scale`. Its lid opens `lid` degrees
     * while a pour lands, and each piece landing knocks it up `bump` m (in the chest's own size)
     * for `bumpSeconds`.
     */
    chest: z.object({
      base: name,
      lid: name,
      at: vec3,
      turn: z.number().default(0),
      scale: positive.default(1),
      open: z.number().min(0).max(150),
      bump: nonNegative,
      bumpSeconds: positive,
    }),
    /**
     * The heap by a building: one piece for every `per` items of its pile, at most `max`, laid as
     * a little stack `row` pieces wide at the bottom, each row one fewer, `gap` m apart.
     */
    heap: z.object({ per: positive, max: positiveInt, row: positiveInt, gap: positive }),
    /**
     * How each item look shows as a piece (flying, and in a heap): a little six-sided rod `size`
     * (length, height, width, m) in `color`. A flying piece is drawn `flyScale` times that.
     */
    pieces: z.record(
      z.string(),
      z.object({ size: z.tuple([positive, positive, positive]), color: hexColor }),
    ),
    flyScale: positive,
  }),
  /**
   * The fire (where a building has one): `flames` crossed flame cards `size` (width, height, m),
   * coloured from `core` (the bottom) to `tip`, glowing (no light needed); each flickers, swaying
   * and stretching by `flicker.amount` (a share) about `flicker.speed` times a second. `embers`
   * rise `rise` m over `life` s, `spread` m round it, `size` m across. A ground glow
   * `glow` m across on the ground under it. On High a point light `light` flickers with it,
   * `light.height` m over the fire; Low has no light.
   */
  fire: z.object({
    flames: positiveInt,
    size: size2,
    core: hexColor,
    tip: hexColor,
    flicker: z.object({ speed: positive, amount: fraction }),
    embers: z.object({
      count: z.number().int().nonnegative(),
      rise: positive,
      life: positive,
      spread: positive,
      size: positive,
    }),
    glow: z.object({ color: hexColor, size: positive, opacity: fraction }),
    light: z.object({
      color: hexColor,
      intensity: positive,
      distance: positive,
      flicker: fraction,
      height: positive,
    }),
  }),
  /**
   * A pot's brew (where a building has one): a surface `color`, glowing by `glow` (a share of its
   * colour, so it reads in the shade), darker by `edge` at the wall. `bubbles` swell to `size` m
   * across over `life` s in `color` and pop, kept inside `reach` of the radius. `steam` puffs
   * rise `rise` m over `life` s, growing to `size` m across, `spread` m out, fading in and out to
   * `opacity`; Low shows `low` of them.
   */
  brew: z.object({
    color: hexColor,
    glow: fraction,
    edge: hexColor,
    swirl: positive,
    bubbles: z.object({
      count: z.number().int().nonnegative(),
      size: positive,
      life: positive,
      reach: fraction,
      color: hexColor,
    }),
    steam: z.object({
      count: z.number().int().nonnegative(),
      low: z.number().int().nonnegative(),
      size: positive,
      rise: positive,
      life: positive,
      spread: positive,
      color: hexColor,
      opacity: fraction,
    }),
  }),
  /**
   * Building a station's next tier (C2a, Brandon's idea): the camera eases in (`ease` a second,
   * higher is snappier) on the building to `zoom`, and after `delay` s the new building assembles
   * piece by piece in order (its inside and walls rising out of the ground, its corners, its roof,
   * then its props dropping from `drop` m up), each piece taking `piece` s and the last landing
   * `seconds` s after the first starts, overshooting by `bounce` of its way as it lands. Each landing
   * throws `dust.count` puffs (`dust.low` on Low, from a pool of `dust.pool`) `dust.size` m across,
   * `dust.spread` m out and `dust.rise` m up over `dust.life` s, and knocks (a `sounds.rise` or
   * `sounds.drop` clip), with hammering (`sounds.hammer`) every `sounds.hammerEvery` s between,
   * and a buzz of `buzzMs`. It holds `hold` s once the last piece is down. Any tap skips to the end.
   * Reused by every build: the walls (C2b) and new buildings (C2c).
   */
  build: z.object({
    zoom: z.number().gt(0).max(1),
    ease: positive,
    delay: nonNegative,
    seconds: positive,
    piece: positive,
    drop: positive,
    bounce: fraction,
    hold: nonNegative,
    buzzMs: nonNegative,
    dust: z.object({
      count: positiveInt,
      low: z.number().int().nonnegative(),
      pool: positiveInt,
      size: positive,
      life: positive,
      spread: nonNegative,
      rise: nonNegative,
      color: hexColor,
      opacity: fraction,
    }),
    sounds: z.object({
      rise: z.array(name).min(1),
      drop: z.array(name).min(1),
      hammer: z.array(name).min(1),
      hammerEvery: positive,
      volume: fraction,
    }),
  }),
  scene: z.object({
    sky: hexColor,
    skyLight: hexColor,
    groundLight: hexColor,
    hemisphere: positive,
    sun: z.object({ color: hexColor, intensity: positive, from: vec3 }),
    shadowMap: z.object({ size: positiveInt, halfWidth: positive, bias: z.number() }),
    fog: z.tuple([positive, positive]),
    /** The grass round it all (m across), and the trees round the camp: between `near` and `far` from its middle. */
    ground: positive,
    /**
     * The trees: seeded, `near` to `far` m round the camp, `height` (min, max) tall, and kept
     * `spotGap` m clear of every outside station (a canopy's reach).
     */
    trees: z.object({
      seed: z.number().int(),
      near: positive,
      far: positive,
      height: size2,
      spotGap: nonNegative,
    }),
    timber: z.object({ material: name, tile: positive, band: z.tuple([fraction, fraction]) }),
    /** The furrows' tint over the trodden dirt's texture, and the green of what grows in them. */
    earth: hexColor,
    crops: hexColor,
  }),
  tiers: z.object({ high: campTierSchema, low: campTierSchema }),
});
