import type { GameData, StationTier } from '../data';

// Station tiers (C2a, build mode): the inside stations start at tier 1 and are upgraded a tier at a
// time from the camp, paying the next tier's cost from the warchest once the station's skill is at
// its level. A tier sets how many workers the station takes and how it looks; never the mini game.
// Pure rules: the Game keeps each station's tier, the camp draws it.

type TierData = Pick<GameData, 'stationTiers' | 'workers'>;

/** A station's tiers, in order (none: it has no tiers, e.g. an outside station for now). */
export function tiersOf(data: Pick<GameData, 'stationTiers'>, station: string): StationTier[] {
  return data.stationTiers.find((entry) => entry.station === station)?.tiers ?? [];
}

/** A station's highest tier (1 for a station without tiers). */
export function topTier(data: Pick<GameData, 'stationTiers'>, station: string): number {
  return Math.max(tiersOf(data, station).length, 1);
}

/**
 * The workers a station takes at `tier`: its tier's slots, or `workers.perStation` for a station
 * without tiers (the outside ones).
 */
export function slotsAt(data: TierData, station: string, tier: number): number {
  const tiers = tiersOf(data, station);
  if (tiers.length === 0) return data.workers.perStation;
  return tiers[clampTier(tiers.length, tier) - 1]?.slots ?? data.workers.perStation;
}

/**
 * Every tiered station's tier, fitted to the data: as saved where it's a tier the station has,
 * else 1 (a save from before tiers, a new game, a tier the data no longer has). Stations the data
 * has no tiers for are dropped.
 */
export function fitTiers(
  data: Pick<GameData, 'stationTiers'>,
  saved: Readonly<Record<string, number>> = {},
): Record<string, number> {
  return Object.fromEntries(
    data.stationTiers.map((entry) => [
      entry.station,
      clampTier(entry.tiers.length, saved[entry.station] ?? 1),
    ]),
  );
}

/** One thing the next tier costs: the item, how many it needs and how many the warchest has. */
export interface TierCost {
  item: string;
  need: number;
  have: number;
}

/** What upgrading a station to its next tier takes, and whether it can be done now. */
export interface UpgradeCheck {
  station: string;
  from: number;
  to: number;
  /** The station's skill, the level the next tier needs, and the level now. */
  skill: string;
  level: { need: number; have: number };
  cost: TierCost[];
  /** It can be paid and the level is reached. */
  ok: boolean;
}

/**
 * The upgrade from `tier` to the next, for a station whose skill is at `level`, with `count` items
 * of each kind in the warchest. Undefined at the top tier (or with no tiers).
 */
export function upgradeCheck(
  data: Pick<GameData, 'stationTiers' | 'stations'>,
  station: string,
  tier: number,
  level: number,
  count: (item: string) => number,
): UpgradeCheck | undefined {
  const tiers = tiersOf(data, station);
  const from = clampTier(Math.max(tiers.length, 1), tier);
  const next = tiers[from];
  if (!next) return undefined;
  const skill = data.stations.find((entry) => entry.id === station)?.skill ?? '';
  const cost = next.cost.map((stack) => ({
    item: stack.item,
    need: stack.count,
    have: count(stack.item),
  }));
  return {
    station,
    from,
    to: from + 1,
    skill,
    level: { need: next.level, have: level },
    cost,
    ok: level >= next.level && cost.every((stack) => stack.have >= stack.need),
  };
}

function clampTier(count: number, tier: number): number {
  return Math.min(Math.max(Math.round(tier), 1), Math.max(count, 1));
}
