import { byId, type Crop, type Farming, type GameData } from '../data';

/** Who put a crop in: the player's round, the Skip button, or a worker. */
export type Planter = 'player' | 'skip' | 'worker';

/** A crop in the ground: `seeds` plants of it, growing at its stars' pace. */
export interface Planting {
  crop: string;
  /** When it went in, on the farm's clock (minutes). */
  plantedAt: number;
  seeds: number;
  /** The round's stars (1 to 3): they set how fast it grows. */
  stars: number;
  by: Planter;
  /** Watered again after half its growing: one more crop at harvest. */
  rewatered?: boolean;
  /** Its growing has been seen to end (logged once). */
  ripe?: boolean;
}

export interface Plot {
  planting?: Planting;
  /** The crop on the plot's signpost: what a worker here plants. */
  pin?: string;
  /** A worker tends this plot. */
  worker?: boolean;
}

/**
 * The farm, saved with the game. Its clock is the workers' time (playing, and away up to their
 * cap), banked by the same WorkClock: `minutes` is all of it banked so far, so a crop planted at
 * `plantedAt` has grown `minutes + owed - plantedAt`, whatever the real time.
 */
export interface FarmState {
  minutes: number;
  plots: Plot[];
}

/** What harvesting one plot gives. */
export interface Harvest {
  plot: number;
  crop: string;
  item: string;
  count: number;
  xp: number;
  seeds: number;
  stars: number;
  rewatered: boolean;
}

/** What the farm's workers did over a stretch. */
export interface FarmWork {
  harvested: Harvest[];
  planted: { plot: number; crop: string; seeds: number }[];
  /** A seed they ran short of (or hit the minimum of). */
  short?: string;
}

/** How grown a planting looks: just sown, a sprout, young, grown, or ripe. */
export type GrowthStage = 'seed' | 'sprout' | 'young' | 'grown' | 'ripe';

export function newFarm(): FarmState {
  return { minutes: 0, plots: [] };
}

/** A farm as a save file has it: any of its optional parts may be there as undefined. */
export interface SavedFarm {
  minutes: number;
  plots: {
    planting?:
      | {
          crop: string;
          plantedAt: number;
          seeds: number;
          stars: number;
          by: Planter;
          rewatered?: boolean | undefined;
          ripe?: boolean | undefined;
        }
      | undefined;
    pin?: string | undefined;
    worker?: boolean | undefined;
  }[];
}

/** A deep copy of a farm (or a saved one). */
export function copyFarm(farm: SavedFarm): FarmState {
  return {
    minutes: farm.minutes,
    plots: farm.plots.map((plot): Plot => {
      const copy: Plot = {};
      if (plot.pin !== undefined) copy.pin = plot.pin;
      if (plot.worker) copy.worker = true;
      const planting = plot.planting;
      if (planting) {
        copy.planting = {
          crop: planting.crop,
          plantedAt: planting.plantedAt,
          seeds: planting.seeds,
          stars: planting.stars,
          by: planting.by,
        };
        if (planting.rewatered) copy.planting.rewatered = true;
        if (planting.ripe) copy.planting.ripe = true;
      }
      return copy;
    }),
  };
}

/** The farm's station in the data (there's one), and the skill it trains. */
export function farmStation(data: Pick<GameData, 'stations'>) {
  const station = data.stations.find((entry) => entry.mechanic === 'farming');
  if (!station) throw new Error('No farm in the data');
  return station;
}

/** The count of the last step whose level is reached (plots open, seeds a hole). */
function stepAt(steps: readonly { level: number; count: number }[], level: number): number {
  let count = 0;
  for (const entry of steps) if (entry.level <= level) count = entry.count;
  return count;
}

/** Plots open at a Farming level: the most whose level is reached. */
export function plotCount(farming: Pick<Farming, 'plots'>, level: number): number {
  return stepAt(farming.plots, level);
}

/** Seeds a hole takes at a Farming level (before the seeds you have cap it). */
export function seedsPerHole(farming: Pick<Farming, 'seedsPerHole'>, level: number): number {
  return stepAt(farming.seedsPerHole, level);
}

/** Seeds that go in a hole at a Farming level with `have` seeds: the most allowed, or all there are. */
export function seedsToPlant(
  farming: Pick<Farming, 'seedsPerHole'>,
  level: number,
  have: number,
): number {
  return Math.max(Math.min(seedsPerHole(farming, level), Math.floor(have)), 0);
}

/** Crops open at a Farming level, in data order. */
export function cropsOpen(farming: Pick<Farming, 'crops'>, level: number): Crop[] {
  return farming.crops.filter((crop) => crop.level <= level);
}

export function cropById(farming: Pick<Farming, 'crops'>, id: string): Crop {
  return byId(farming.crops, id);
}

/** A round's stars: 1 for planting at all, one more for a hole in its band, one for a good watering. */
export function roundStars(holeInBand: boolean, waterGood: boolean): number {
  return 1 + (holeInBand ? 1 : 0) + (waterGood ? 1 : 0);
}

/** How fast a planting grows for its stars: times its crop's pace (1 star: the normal pace). */
export function growSpeed(farming: Pick<Farming, 'growSpeed'>, stars: number): number {
  const { one, two, three } = farming.growSpeed;
  return stars >= 3 ? three : stars === 2 ? two : one;
}

/** How long a planting takes to ripen (farm minutes), for its crop and stars. */
export function growMinutes(
  farming: Pick<Farming, 'crops' | 'growSpeed'>,
  planting: Pick<Planting, 'crop' | 'stars'>,
): number {
  return cropById(farming, planting.crop).growMinutes / growSpeed(farming, planting.stars);
}

/** When a planting is ripe, on the farm's clock. */
export function ripeAt(farming: Pick<Farming, 'crops' | 'growSpeed'>, planting: Planting): number {
  return planting.plantedAt + growMinutes(farming, planting);
}

/**
 * Farm minutes until the first of the `open` plots is ripe at `now`: 0 if one already is, and
 * undefined if nothing is planted.
 */
export function nextRipe(
  farming: Pick<Farming, 'crops' | 'growSpeed'>,
  farm: Readonly<FarmState>,
  open: number,
  now: number,
): number | undefined {
  let soonest: number | undefined;
  for (const plot of farm.plots.slice(0, open)) {
    const planting = plot.planting;
    if (!planting) continue;
    const left = isRipe(farming, planting, now) ? 0 : ripeAt(farming, planting) - now;
    soonest = soonest === undefined ? left : Math.min(soonest, left);
  }
  return soonest;
}

/** How far a planting has grown at `now` (farm minutes): 0 just sown, 1 ripe. It never dies. */
export function growth(
  farming: Pick<Farming, 'crops' | 'growSpeed'>,
  planting: Planting,
  now: number,
): number {
  return Math.min(Math.max((now - planting.plantedAt) / growMinutes(farming, planting), 0), 1);
}

export function isRipe(
  farming: Pick<Farming, 'crops' | 'growSpeed'>,
  planting: Planting,
  now: number,
): boolean {
  return now >= ripeAt(farming, planting) - 1e-9;
}

/** Whether a planting can be watered again now: past `rewater.after` of its growing, once. */
export function canRewater(
  farming: Pick<Farming, 'crops' | 'growSpeed' | 'rewater'>,
  planting: Planting,
  now: number,
): boolean {
  if (planting.rewatered || isRipe(farming, planting, now)) return false;
  return growth(farming, planting, now) >= farming.rewater.after - 1e-9;
}

/** The stage a share of growing (0 to 1) shows, from the looks' thresholds. */
export function stageOf(stages: Farming['looks']['stages'], grown: number): GrowthStage {
  if (grown >= 1) return 'ripe';
  if (grown >= stages.grown) return 'grown';
  if (grown >= stages.young) return 'young';
  return grown >= stages.sprout ? 'sprout' : 'seed';
}

/**
 * What a ripe planting gives: its crop's yield a seed, plus the re-watering's bonus, each item
 * worth the crop's own grow minutes (never the stars' quicker ones) of XP.
 */
export function harvestOf(
  farming: Pick<Farming, 'crops' | 'rewater' | 'xpPerGrowMinute'>,
  plot: number,
  planting: Planting,
): Harvest {
  const crop = cropById(farming, planting.crop);
  const rewatered = planting.rewatered === true;
  const count = planting.seeds * crop.yield + (rewatered ? farming.rewater.bonus : 0);
  return {
    plot,
    crop: crop.id,
    item: crop.item,
    count,
    xp: count * crop.growMinutes * farming.xpPerGrowMinute,
    seeds: planting.seeds,
    stars: planting.stars,
    rewatered,
  };
}

/** Plots of the first `open` with a worker on them. */
export function tendedPlots(farm: Readonly<FarmState>, open: number): number {
  return farm.plots.slice(0, open).filter((plot) => plot.worker).length;
}

/** Where a worker gets seeds: how many it can take, and taking them. */
export interface SeedSource {
  spare: (item: string) => number;
  take: (item: string, count: number) => void;
}

/**
 * The farm's workers at work, now (its clock already moved on): each tended plot among the first
 * `open` is harvested if it's ripe (onto the farm's pile, by the caller), then, if it's empty and
 * has a crop pinned that's open at `level`, replanted with as many seeds as a hole takes there and
 * the workers can spare, at the data's worker stars. A plot it has no seed for waits.
 */
export function tendPlots(
  data: Pick<GameData, 'farming'>,
  farm: FarmState,
  open: number,
  level: number,
  seeds: SeedSource,
  work: FarmWork,
): void {
  const farming = data.farming;
  for (let plot = 0; plot < open; plot++) {
    const entry = farm.plots[plot];
    if (!entry?.worker) continue;
    const planting = entry.planting;
    if (planting) {
      if (!isRipe(farming, planting, farm.minutes)) continue;
      work.harvested.push(harvestOf(farming, plot, planting));
      delete entry.planting;
    }
    if (entry.pin === undefined) continue;
    const crop = cropById(farming, entry.pin);
    if (crop.level > level) continue;
    const count = seedsToPlant(farming, level, seeds.spare(crop.seed));
    if (count < 1) {
      work.short = crop.seed;
      continue;
    }
    seeds.take(crop.seed, count);
    entry.planting = {
      crop: crop.id,
      plantedAt: farm.minutes,
      seeds: count,
      stars: farming.worker.stars,
      by: 'worker',
    };
    work.planted.push({ plot, crop: crop.id, seeds: count });
  }
}

/** Checks a saved farm against the data: throws on a crop that no longer exists. */
export function checkFarm(data: Pick<GameData, 'farming'>, farm: FarmState): void {
  for (const plot of farm.plots) {
    for (const crop of [plot.planting?.crop, plot.pin]) {
      if (crop !== undefined && !data.farming.crops.some((entry) => entry.id === crop)) {
        throw new Error(`Save has a plot of "${crop}", which isn't a crop`);
      }
    }
  }
}
