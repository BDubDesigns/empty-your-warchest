import { byId, type GameData } from '../data';
import {
  canRewater,
  copyFarm,
  cropById,
  cropsOpen,
  farmStation,
  growMinutes,
  harvestOf,
  isRipe,
  plotCount,
  ripeAt,
  seedsToPlant,
  tendedPlots,
  type FarmState,
  type Harvest,
  type Planter,
  type Planting,
} from './farm';
import { Inventory, type Stack } from './inventory';
import { revealsBetween, type RevealCard } from './levelUps';
import type { EventLogger } from './logger';
import { craft, type CraftOutcome, type CraftResult } from './recipes';
import type { GameState } from './state';
import { fitTiers, slotsAt, upgradeCheck, type UpgradeCheck } from './stationTiers';
import { doWork, jobStation, workerCount, type WorkResult, type WorkState } from './workers';
import { XpCurve } from './xp';

/** The running game: warchest, skills and recipes, driven by the data. */
export class Game {
  readonly data: GameData;
  readonly xpCurve: XpCurve;
  readonly #logger: EventLogger;
  readonly #listeners = new Set<() => void>();
  #inventory: Inventory;
  #xp: Map<string, number>;
  #lastSeenAt: number;
  #done: Set<string>;
  #work: WorkState;
  #farm: FarmState;
  /** Each tiered station's tier (1 the first). */
  #tiers: Map<string, number>;
  #revealed: Map<string, number>;
  #hintRounds: Map<string, number>;

  constructor(data: GameData, state: GameState, logger: EventLogger) {
    this.data = data;
    this.xpCurve = new XpCurve(data.tuning.xpCurve);
    this.#logger = logger;
    this.#inventory = new Inventory(data, state.inventory);
    this.#xp = new Map(Object.entries(state.skills));
    this.#lastSeenAt = state.lastSeenAt;
    this.#done = new Set(state.done);
    this.#farm = copyFarm(state.farm);
    this.#tiers = new Map(Object.entries(fitTiers(data, state.tiers)));
    this.#work = this.#fitCrew(state.work);
    this.#revealed = this.#revealedFrom(state.revealed);
    this.#hintRounds = new Map(Object.entries(state.hintRounds));
  }

  get inventory(): Inventory {
    return this.#inventory;
  }

  get lastSeenAt(): number {
    return this.#lastSeenAt;
  }

  set lastSeenAt(time: number) {
    this.#lastSeenAt = time;
    this.#changed();
  }

  /** Whether the player has done a one-time thing, e.g. 'tutorial.woodcutting'. */
  hasDone(key: string): boolean {
    return this.#done.has(key);
  }

  markDone(key: string): void {
    if (this.#done.has(key)) return;
    this.#done.add(key);
    this.#logger.log('game.done', { key });
    this.#changed();
  }

  xp(skillId: string): number {
    byId(this.data.skills, skillId);
    return this.#xp.get(skillId) ?? 0;
  }

  level(skillId: string): number {
    return this.xpCurve.levelForXp(this.xp(skillId));
  }

  addXp(skillId: string, amount: number): void {
    if (amount < 0) throw new RangeError(`XP can't go down, got ${amount}`);
    const before = this.level(skillId);
    this.#xp.set(skillId, this.xp(skillId) + amount);
    const after = this.level(skillId);
    if (after > before) this.#logger.log('skill.levelUp', { skill: skillId, level: after });
    this.#changed();
  }

  /**
   * Sets a skill to exactly the start of a level. For the debug menu: the level counts as
   * revealed, so a jump doesn't queue a reveal for every level it skipped (Debug → Preview
   * level-up reveal shows them), and setting it lower lets the levels above be revealed again.
   */
  setLevel(skillId: string, level: number): void {
    byId(this.data.skills, skillId);
    this.#xp.set(skillId, this.xpCurve.xpForLevel(level));
    this.#revealed.set(skillId, level);
    this.#changed();
  }

  // The level-up reveal

  /** The highest level of `skillId` whose reveal has been shown (or had nothing to show). */
  revealedLevel(skillId: string): number {
    byId(this.data.skills, skillId);
    return this.#revealed.get(skillId) ?? this.level(skillId);
  }

  /**
   * The reveal cards owed for `skillId`: every level reached since the last reveal that unlocks
   * something, in level order (several after a big round, or after workers' XP at the camp).
   */
  pendingReveals(skillId: string): RevealCard[] {
    return revealsBetween(this.data, skillId, this.revealedLevel(skillId), this.level(skillId));
  }

  /** Marks `skillId` revealed up to `level`, so those levels' cards never show again. */
  markRevealed(skillId: string, level: number): void {
    if (level <= this.revealedLevel(skillId)) return;
    this.#revealed.set(skillId, level);
    this.#changed();
  }

  // Hints that fade

  /** Rounds started so far at a station, by its hint key (see core/hints.ts). */
  hintRounds(key: string): number {
    return this.#hintRounds.get(key) ?? 0;
  }

  /** Counts a round started at a station. Returns how many it had before this one. */
  countHintRound(key: string): number {
    const before = this.hintRounds(key);
    this.#hintRounds.set(key, before + 1);
    this.#changed();
    return before;
  }

  addItems(itemId: string, count: number): void {
    this.#inventory.add(itemId, count);
    this.#changed();
  }

  /**
   * Takes items out of the warchest (e.g. logs burned as fuel, spears spent in a run). Throws if
   * there aren't enough.
   */
  removeItems(itemId: string, count: number): void {
    this.#inventory.remove(itemId, count);
    this.#changed();
  }

  /**
   * Runs a recipe and pays its XP to the station's skill.
   * `awardXp: false` skips the XP, for mini games still in their feel-test stage.
   */
  craft(
    recipeId: string,
    outcome?: CraftOutcome,
    options: { awardXp?: boolean } = {},
  ): CraftResult {
    const recipe = byId(this.data.recipes, recipeId);
    const station = byId(this.data.stations, recipe.station);
    const result = craft(this.#inventory, recipe, outcome);
    const xp = options.awardXp === false ? 0 : result.xp;
    this.#logger.log('recipe.craft', {
      recipe: recipe.id,
      consumed: result.consumed,
      produced: result.produced,
      xp,
    });
    if (xp > 0) this.addXp(station.skill, xp);
    else this.#changed();
    return { ...result, xp };
  }

  // Workers

  /** Workers you have, from the workers' skill level. */
  get workers(): number {
    return workerCount(this.data, this.level(this.data.workers.skill));
  }

  /** Workers at `stationId` (the farm's: on its open plots). */
  crew(stationId: string): number {
    if (stationId === farmStation(this.data).id) return tendedPlots(this.#farm, this.plots);
    return this.#work.crew[stationId] ?? 0;
  }

  /** Whether another worker can go to `stationId`: one's free and the station has room. */
  canAddWorker(stationId: string): boolean {
    return this.freeWorkers > 0 && this.crew(stationId) < this.slots(stationId);
  }

  // Station tiers

  /** A station's tier (1 the first; 1 for a station without tiers). */
  tier(stationId: string): number {
    return this.#tiers.get(stationId) ?? 1;
  }

  /** The workers a station takes at its tier now. */
  slots(stationId: string): number {
    return slotsAt(this.data, stationId, this.tier(stationId));
  }

  /** What upgrading a station to its next tier takes now (none at its top tier). */
  upgradeCheck(stationId: string): UpgradeCheck | undefined {
    const station = byId(this.data.stations, stationId);
    return upgradeCheck(
      this.data,
      stationId,
      this.tier(stationId),
      this.level(station.skill),
      (item) => this.#inventory.count(item),
    );
  }

  /**
   * Upgrades a station to its next tier, paying its cost from the warchest, at once. Undefined (and
   * nothing changes) if it can't be done now: the top tier, the level not reached, or short of
   * something.
   */
  upgrade(stationId: string): UpgradeCheck | undefined {
    const check = this.upgradeCheck(stationId);
    if (!check?.ok) return undefined;
    for (const stack of check.cost) this.#inventory.remove(stack.item, stack.need);
    this.#tiers.set(stationId, check.to);
    this.#logger.log('station.upgrade', {
      station: stationId,
      from: check.from,
      to: check.to,
      cost: check.cost.map(({ item, need }) => ({ item, count: need })),
      level: check.level.have,
      slots: this.slots(stationId),
    });
    this.#changed();
    return check;
  }

  /**
   * Sets a station's tier outright, for the debug menu: nothing is paid, and a crew past the new
   * tier's slots goes back to the free workers.
   */
  setTier(stationId: string, tier: number): void {
    if (!this.#tiers.has(stationId)) return;
    const fitted = fitTiers(this.data, { [stationId]: tier })[stationId] ?? 1;
    this.#tiers.set(stationId, fitted);
    this.#work = this.#fitCrew(this.#work);
    this.#changed();
  }

  /** Workers not at any station. */
  get freeWorkers(): number {
    const working = Object.values(this.#work.crew).reduce((sum, count) => sum + count, 0);
    return Math.max(this.workers - working - tendedPlots(this.#farm, this.plots), 0);
  }

  /**
   * Moves a worker to (`+1`) or off (`-1`) a station with a job, if there's one to move. The farm's
   * go on its plots one by one instead (`setPlotWorker`).
   */
  assignWorker(stationId: string, change: 1 | -1): void {
    const hasJob = this.data.workers.jobs.some(
      (job) => !('plots' in job) && jobStation(this.data, job) === stationId,
    );
    const now = this.crew(stationId);
    if (!hasJob || (change > 0 && !this.canAddWorker(stationId)) || (change < 0 && now === 0)) {
      return;
    }
    this.#work.crew = { ...this.#work.crew, [stationId]: now + change };
    this.#logger.log('workers.assign', { station: stationId, crew: now + change });
    this.#changed();
  }

  /** The least of an item the workers leave in the warchest. */
  minimum(itemId: string): number {
    return this.#work.minimums[itemId] ?? 0;
  }

  setMinimum(itemId: string, count: number): void {
    byId(this.data.items, itemId);
    const next = Math.max(Math.round(count), 0);
    this.#work.minimums = { ...this.#work.minimums, [itemId]: next };
    this.#logger.log('workers.minimum', { item: itemId, count: next });
    this.#changed();
  }

  /**
   * The workers' work over `minutes` (playing and away): what they make goes on their stations'
   * piles, waiting to be collected. `away` is how much of it was time away, for the log.
   */
  work(minutes: number, away = 0): WorkResult {
    const farm = { state: this.#farm, level: this.level(farmStation(this.data).skill) };
    const result = doWork(this.data, this.#inventory, this.#work, minutes, farm);
    this.#logger.log('workers.work', {
      minutes: Math.round(minutes * 100) / 100,
      away: Math.round(away * 100) / 100,
      stations: result.stations.map(({ station, workers, made, used, xp, short }) => ({
        station,
        workers,
        made,
        used,
        xp,
        ...(short && { short }),
      })),
    });
    const tended = result.farm;
    if (tended && (tended.harvested.length > 0 || tended.planted.length > 0 || tended.short)) {
      this.#logger.log('farming.tend', {
        minutes: Math.round(minutes * 100) / 100,
        workers: this.crew(farmStation(this.data).id),
        harvested: tended.harvested,
        planted: tended.planted,
        ...(tended.short && { short: tended.short }),
      });
    }
    this.#noteRipe(this.#farm.minutes);
    this.#changed();
    return result;
  }

  // The farm

  /** The farm's plots and clock (read only: change them through the methods below). */
  get farm(): Readonly<FarmState> {
    return this.#farm;
  }

  /** Plots open at the farm, from the Farming level. */
  get plots(): number {
    return plotCount(this.data.farming, this.level(farmStation(this.data).skill));
  }

  /** Seeds a hole of `cropId` would take now: the most the Farming level allows, or all there are. */
  seedsFor(cropId: string): number {
    const crop = cropById(this.data.farming, cropId);
    const level = this.level(farmStation(this.data).skill);
    return seedsToPlant(this.data.farming, level, this.#inventory.count(crop.seed));
  }

  /**
   * Plants `crop` in an empty open plot at `at` (farm minutes: banked, plus what the work clock
   * owes) with `seeds` of its seeds (at most what a hole takes and there are), growing at `stars`'
   * pace. Undefined if the plot's taken or there's no seed.
   */
  plant(
    plot: number,
    cropId: string,
    at: number,
    options: { stars: number; by: Planter; seeds?: number },
  ): Planting | undefined {
    const crop = cropById(this.data.farming, cropId);
    const skill = farmStation(this.data).skill;
    if (plot < 0 || plot >= this.plots || crop.level > this.level(skill)) return undefined;
    const most = this.seedsFor(crop.id);
    const seeds = Math.min(options.seeds ?? most, most);
    if (this.#farm.plots[plot]?.planting || seeds < 1) return undefined;
    for (let index = 0; index <= plot; index++) this.#farm.plots[index] ??= {};
    const entry = this.#farm.plots[plot] ?? {};
    this.#inventory.remove(crop.seed, seeds);
    const stars = Math.min(Math.max(Math.round(options.stars), 1), 3);
    const planting: Planting = { crop: crop.id, plantedAt: at, seeds, stars, by: options.by };
    entry.planting = planting;
    this.#logger.log('farming.plant', {
      plot,
      crop: crop.id,
      at: round2(at),
      seeds,
      stars,
      by: options.by,
      growMinutes: round2(growMinutes(this.data.farming, planting)),
      seedsLeft: this.#inventory.count(crop.seed),
    });
    this.#changed();
    return planting;
  }

  /** Skip: plants an empty plot straight away at the worker's stars, with as many seeds as it takes. */
  skip(plot: number, cropId: string, at: number): Planting | undefined {
    const planting = this.plant(plot, cropId, at, {
      stars: this.data.farming.worker.stars,
      by: 'skip',
    });
    if (planting) this.#logger.log('farming.skip', { plot, crop: cropId, seeds: planting.seeds });
    return planting;
  }

  /**
   * Records a plot's re-watering at `at` (once a planting, past half its growing): one more crop
   * at harvest. False if it can't be re-watered now.
   */
  rewater(plot: number, at: number, result: Record<string, unknown> = {}): boolean {
    const planting = this.#farm.plots[plot]?.planting;
    if (!planting || !canRewater(this.data.farming, planting, at)) return false;
    planting.rewatered = true;
    this.#logger.log('farming.rewater', { plot, crop: planting.crop, at: round2(at), ...result });
    this.#changed();
    return true;
  }

  /** Pins a crop on a plot's signpost (what a worker there plants), or clears it. */
  pin(plot: number, cropId: string | undefined): void {
    if (plot < 0 || plot >= this.plots) return;
    if (cropId !== undefined) cropById(this.data.farming, cropId);
    for (let index = 0; index <= plot; index++) this.#farm.plots[index] ??= {};
    const entry = this.#farm.plots[plot] ?? {};
    if (entry.pin === cropId) return;
    if (cropId === undefined) delete entry.pin;
    else entry.pin = cropId;
    this.#logger.log('farming.pin', { plot, crop: cropId ?? null });
    this.#changed();
  }

  /** Puts a worker on an open plot (if one's free), or takes it off. False if nothing changed. */
  setPlotWorker(plot: number, on: boolean): boolean {
    if (plot < 0 || plot >= this.plots) return false;
    const had = this.#farm.plots[plot]?.worker === true;
    if (had === on || (on && this.freeWorkers === 0)) return false;
    for (let index = 0; index <= plot; index++) this.#farm.plots[index] ??= {};
    const entry = this.#farm.plots[plot] ?? {};
    if (on) entry.worker = true;
    else delete entry.worker;
    this.#logger.log('farming.worker', {
      plot,
      on,
      tended: tendedPlots(this.#farm, this.plots),
      free: this.freeWorkers,
      pin: entry.pin ?? null,
    });
    this.#changed();
    return true;
  }

  /**
   * Harvests a ripe plot at `at` (farm minutes): its crop goes into the warchest with its XP, and
   * the plot is empty again.
   */
  harvest(plot: number, at: number): Harvest | undefined {
    const entry = this.#farm.plots[plot];
    const planting = entry?.planting;
    if (!entry || !planting || !isRipe(this.data.farming, planting, at)) return undefined;
    this.#noteRipe(at);
    const harvest = harvestOf(this.data.farming, plot, planting);
    delete entry.planting;
    this.#inventory.add(harvest.item, harvest.count);
    this.#logger.log('farming.harvest', { ...harvest, planted: planting.by, by: 'player' });
    if (harvest.xp > 0) this.addXp(farmStation(this.data).skill, harvest.xp);
    else this.#changed();
    return harvest;
  }

  /**
   * Starter seeds for each crop open at the Farming level and not had yet (once each): a crop's
   * small pack when it unlocks. Returns what was given.
   */
  starterSeeds(): Stack[] {
    const given: Stack[] = [];
    for (const crop of cropsOpen(this.data.farming, this.level(farmStation(this.data).skill))) {
      const key = `farming.starter.${crop.id}`;
      if (this.hasDone(key)) continue;
      if (crop.starter > 0) {
        this.#inventory.add(crop.seed, crop.starter);
        given.push({ item: crop.seed, count: crop.starter });
      }
      this.#logger.log('farming.starter', { crop: crop.id, seed: crop.seed, count: crop.starter });
      this.markDone(key);
    }
    return given;
  }

  /** Logs the end of growing (once a planting) for every plot ripe at `at`. */
  noteRipe(at: number): void {
    if (this.#noteRipe(at)) this.#changed();
  }

  #noteRipe(at: number): boolean {
    let any = false;
    this.#farm.plots.forEach((entry, plot) => {
      const planting = entry.planting;
      if (!planting || planting.ripe || !isRipe(this.data.farming, planting, at)) return;
      planting.ripe = true;
      any = true;
      this.#logger.log('farming.ripe', {
        plot,
        crop: planting.crop,
        plantedAt: round2(planting.plantedAt),
        ripeAt: round2(ripeAt(this.data.farming, planting)),
        seenAt: round2(at),
        stars: planting.stars,
        by: planting.by,
      });
    });
    return any;
  }

  /** What a station's workers have made and not had collected yet. */
  pile(stationId: string): readonly Stack[] {
    return this.#work.piles[stationId] ?? [];
  }

  /** XP waiting on a station's pile. */
  pileXp(stationId: string): number {
    return this.#work.xp[stationId] ?? 0;
  }

  /**
   * Collects a station's pile into the warchest and pays its XP. Returns what was collected (the
   * view pours it in).
   */
  collect(stationId: string): { items: Stack[]; xp: number } {
    const items = this.pile(stationId).filter((stack) => stack.count > 0);
    const xp = this.pileXp(stationId);
    if (items.length === 0 && xp === 0) return { items: [], xp: 0 };
    for (const stack of items) this.#inventory.add(stack.item, stack.count);
    this.#work.piles = { ...this.#work.piles, [stationId]: [] };
    this.#work.xp = { ...this.#work.xp, [stationId]: 0 };
    this.#logger.log('workers.collect', { station: stationId, items, xp });
    const station = byId(this.data.stations, stationId);
    if (xp > 0) this.addXp(station.skill, xp);
    else this.#changed();
    return { items, xp };
  }

  /** Replaces everything with `state`, e.g. after a save reset. */
  replaceState(state: GameState): void {
    this.#inventory = new Inventory(this.data, state.inventory);
    this.#xp = new Map(Object.entries(state.skills));
    this.#lastSeenAt = state.lastSeenAt;
    this.#done = new Set(state.done);
    this.#farm = copyFarm(state.farm);
    this.#tiers = new Map(Object.entries(fitTiers(this.data, state.tiers)));
    this.#work = this.#fitCrew(state.work);
    this.#revealed = this.#revealedFrom(state.revealed);
    this.#hintRounds = new Map(Object.entries(state.hintRounds));
    this.#changed();
  }

  snapshot(): GameState {
    const inventory: Stack[] = this.#inventory.stacks();
    return {
      inventory,
      tiers: Object.fromEntries(this.#tiers),
      skills: Object.fromEntries(this.data.skills.map((skill) => [skill.id, this.xp(skill.id)])),
      lastSeenAt: this.#lastSeenAt,
      work: {
        crew: { ...this.#work.crew },
        carry: { ...this.#work.carry },
        minimums: { ...this.#work.minimums },
        piles: Object.fromEntries(
          Object.entries(this.#work.piles).map(([station, pile]) => [
            station,
            pile.map((stack) => ({ ...stack })),
          ]),
        ),
        xp: { ...this.#work.xp },
      },
      farm: copyFarm(this.#farm),
      done: [...this.#done],
      revealed: Object.fromEntries(
        this.data.skills.map((skill) => [skill.id, this.revealedLevel(skill.id)]),
      ),
      hintRounds: Object.fromEntries(this.#hintRounds),
    };
  }

  /** Calls `listener` after every change. Returns a function that unsubscribes. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * A crew fitted to the data and the stations' tiers (`fitCrew`): workers past a station's slots
   * go back to the free ones, each logged (nothing's lost; a save from before tiers had two to a
   * station).
   */
  #fitCrew(work: WorkState): WorkState {
    const fitted = fitCrew(this.data, work, this.workers, this.#farm, this.plots, (station) =>
      this.slots(station),
    );
    for (const station of Object.keys(fitted.crew)) {
      const before = work.crew[station] ?? 0;
      const after = fitted.crew[station] ?? 0;
      if (after < before) {
        this.#logger.log('workers.fitDown', {
          station,
          from: before,
          to: after,
          slots: this.slots(station),
        });
      }
    }
    return fitted;
  }

  /** Every skill's revealed level: as saved, or (missing) up to its level now. */
  #revealedFrom(saved: Record<string, number>): Map<string, number> {
    return new Map(
      this.data.skills.map((skill) => [
        skill.id,
        saved[skill.id] ?? this.xpCurve.levelForXp(this.#xp.get(skill.id) ?? 0),
      ]),
    );
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}

/**
 * A saved crew fitted to the data: stations without a recipe job have no workers in the crew (the
 * farm's are on its plots), none has more than a station takes (`slots`: its tier's), and if there
 * are more workers out than you have (e.g. after a data change), the last jobs give theirs back
 * first: the farm's plots, from the last one.
 */
function fitCrew(
  data: GameData,
  work: WorkState,
  workers: number,
  farm: FarmState,
  open: number,
  slots: (station: string) => number,
): WorkState {
  const crew: Record<string, number> = {};
  let left = workers;
  for (const job of data.workers.jobs) {
    if ('plots' in job) continue;
    const station = jobStation(data, job);
    const count = Math.min(work.crew[station] ?? 0, left, slots(station));
    crew[station] = count;
    left -= count;
  }
  farm.plots.forEach((plot, index) => {
    if (!plot.worker) return;
    if (index < open && left > 0) left--;
    else delete plot.worker;
  });
  return {
    crew,
    carry: { ...work.carry },
    minimums: { ...work.minimums },
    piles: Object.fromEntries(
      Object.entries(work.piles).map(([station, pile]) => [
        station,
        pile.map((stack) => ({ ...stack })),
      ]),
    ),
    xp: { ...work.xp },
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
