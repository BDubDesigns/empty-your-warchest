import { clockText } from '../../app/clockText';
import { itemName, itemText } from '../../app/itemText';
import { hasJob, tendsPlots, workerRate, type Stack, type UpgradeCheck } from '../../core';
import { byId, type GameData } from '../../data';

// What the camp says about a station (C1c): the bubble over its building while it has a pile to
// collect, and the card that rises at the bottom when its building is tapped. Pure, so it's tested
// without a page.

/** The top of a station's card: its icon and name, and its skill's level and what it makes. */
export interface CampCardText {
  icon: string;
  name: string;
  detail: string;
}

/** A station's card's title and line: from data, and its skill's level now. */
export function campCardText(
  data: Pick<GameData, 'stations'>,
  stationId: string,
  level: number,
): CampCardText {
  const station = byId(data.stations, stationId);
  return {
    icon: station.icon,
    name: station.name,
    detail: `Lv ${String(level)} · ${station.makes}`,
  };
}

/** What a station's workers show: a Collect for their pile, and their crew. */
export interface CampWork {
  /** The pile's Collect, when there's a pile: its label ("🧺 12") and what it says aloud. */
  collect?: { label: string; aria: string };
  /** A station with a recipe job: its crew, what they make, and which way it can go. */
  crew?: { label: string; less: boolean; more: boolean };
  /** The farm: how many of its plots the workers tend. */
  plots?: string;
  /** The farm: when its next crop is ripe ("Ripe in 2:48"), once one's planted. */
  ripe?: string;
}

/** The workers' state at a station now. */
export interface CampWorkState {
  pile: readonly Stack[];
  crew: number;
  /** The most workers the station takes (its tier's slots); none, the crew alone shows. */
  slots?: number;
  freeWorkers: number;
  /** Whether another worker can go there (one's free, and the station has room). */
  canAdd: boolean;
  /** The farm's open plots, and minutes until its next crop is ripe (none planted, none). */
  plots: number;
  ripeIn: number | undefined;
}

/**
 * A pile's Collect: the camp's collect icon and the pile's count ("🧺 12"), small enough for a
 * bubble (the heap by the building shows what it is), and said aloud in full ("Collect 12 logs",
 * or for a mixed pile "Collect 9 items").
 */
export function collectLabel(
  data: Pick<GameData, 'items' | 'camp'>,
  pile: readonly Stack[],
): { label: string; aria: string } {
  const stacks = pile.filter((stack) => stack.count > 0);
  const total = stacks.reduce((sum, stack) => sum + stack.count, 0);
  const shown = Number.isInteger(total) ? String(total) : total.toFixed(1);
  const [only] = stacks;
  const what =
    stacks.length === 1 && only ? itemText(data, only.item, only.count) : `${shown} items`;
  return { label: `${data.camp.collect.icon} ${shown}`, aria: `Collect ${what}` };
}

/** What a station's workers show, from the state now. */
export function campWork(
  data: Pick<GameData, 'items' | 'workers' | 'recipes' | 'camp'>,
  stationId: string,
  state: CampWorkState,
): CampWork {
  const work: CampWork = {};
  if (state.pile.some((stack) => stack.count > 0)) work.collect = collectLabel(data, state.pile);
  if (tendsPlots(data, stationId)) {
    work.plots = `👷 ${String(state.crew)} of ${String(state.plots)} plots tended`;
    if (state.ripeIn !== undefined) {
      work.ripe = state.ripeIn <= 0 ? '🌾 Ripe!' : `Ripe in ${clockText(state.ripeIn)}`;
    }
    return work;
  }
  const rate = workerRate(data, stationId);
  if (!rate || !hasJob(data, stationId)) return work;
  const made =
    state.crew > 0 ? `${itemText(data, rate.item, rate.count * state.crew)}/min` : 'No workers';
  const crew =
    state.slots === undefined ? String(state.crew) : `${String(state.crew)}/${String(state.slots)}`;
  work.crew = {
    label: `👷 ${crew} · ${made}`,
    less: state.crew > 0,
    more: state.canAdd,
  };
  return work;
}

/**
 * Whether Collect all shows: any station has something to collect (Brandon, Dec 5: with only one
 * pile it had hidden, and it should take that one too).
 */
export function collectAllShown(piles: readonly (readonly Stack[])[]): boolean {
  return piles.some((pile) => pile.some((stack) => stack.count > 0));
}

/** What a station's card says about its tier: the next one's cost, or that it's at the top. */
export interface CampUpgrade {
  heading: string;
  /** The level and each item the next tier takes ("Splitting 10", "12/30 logs"), short ones marked. */
  parts: { text: string; short: boolean }[];
  /** Why it can't be upgraded yet (none when it can, or at the top). */
  note?: string;
  /** Whether Upgrade shows, and whether it can be tapped. */
  button: boolean;
  can: boolean;
}

/**
 * A station's tier on its card, from the upgrade check (none: at its top tier now, `tier`): the
 * next tier's level and cost, each part saying what's had of what's needed ("✓ 30 logs" once
 * there's enough), and why it can't be done yet. Undefined for a station without tiers.
 */
export function campUpgrade(
  data: Pick<GameData, 'items' | 'skills'>,
  check: UpgradeCheck | undefined,
  tier: number,
  tiered: boolean,
): CampUpgrade | undefined {
  if (!tiered) return undefined;
  if (!check) {
    return {
      heading: `Tier ${String(tier)} · the top tier for now`,
      parts: [],
      button: false,
      can: false,
    };
  }
  const skill = data.skills.find((entry) => entry.id === check.skill)?.name ?? check.skill;
  const lowLevel = check.level.have < check.level.need;
  const short = check.cost.filter((stack) => stack.have < stack.need);
  const parts = [
    { text: `${lowLevel ? '' : '✓ '}${skill} ${String(check.level.need)}`, short: lowLevel },
    ...check.cost.map((stack) => {
      const name = itemName(data, stack.item);
      return stack.have >= stack.need
        ? { text: `✓ ${String(stack.need)} ${name}`, short: false }
        : { text: `${String(stack.have)}/${String(stack.need)} ${name}`, short: true };
    }),
  ];
  const reasons = [
    ...(lowLevel ? [`${skill} ${String(check.level.need)} first`] : []),
    ...(short.length > 0
      ? [`more ${listed(short.map((stack) => itemName(data, stack.item)))}`]
      : []),
  ];
  return {
    heading: `Upgrade to tier ${String(check.to)}`,
    parts,
    ...(reasons.length > 0 && { note: `Needs ${reasons.join(', and ')}` }),
    button: true,
    can: check.ok,
  };
}

/** "logs", "logs and staves", "logs, staves and feathers". */
function listed(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
}
