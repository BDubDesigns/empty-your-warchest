import { clockText } from '../../app/clockText';
import { itemText } from '../../app/itemText';
import { hasJob, tendsPlots, workerRate, type Stack } from '../../core';
import { byId, type GameData } from '../../data';

/** What a station's camp sign says. */
export interface CampSignText {
  icon: string;
  name: string;
  /** Its level and what it makes: only while it's open (none while it's shut). */
  detail?: string;
}

/** A station's sign: its icon and name from data, and open, its skill's level and what it makes. */
export function campSignText(
  data: Pick<GameData, 'stations'>,
  stationId: string,
  level: number,
  open: boolean,
): CampSignText {
  const station = byId(data.stations, stationId);
  const text: CampSignText = { icon: station.icon, name: station.name };
  if (open) text.detail = `Lv ${String(level)} · ${station.makes}`;
  return text;
}

/** What a station's workers show on its sign: a Collect for their pile, and open, the crew. */
export interface CampSignWork {
  /** The Collect chip, when there's a pile: its label ("🧺 12") and what it says aloud. */
  collect?: { label: string; aria: string };
  /** Open, a station with a recipe job: its crew, what they make, and which way it can go. */
  crew?: { label: string; less: boolean; more: boolean };
  /** Open, the farm: how many of its plots the workers tend. */
  plots?: string;
  /** The farm, open or shut: when its next crop is ripe ("Ripe in 2:48"), once one's planted. */
  ripe?: string;
}

/** What the workers' side of a station's sign says now. */
export interface CampWorkState {
  pile: readonly Stack[];
  crew: number;
  freeWorkers: number;
  /** The farm's open plots, and minutes until its next crop is ripe (none planted, none). */
  plots: number;
  ripeIn: number | undefined;
}

/**
 * The Collect chip: the camp's collect icon and the pile's count ("🧺 12"), small enough for a
 * shut sign (the heap by the building shows what it is), and said aloud in full ("Collect 12 logs",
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

/** The workers' side of a station's sign, from the state now, open or shut. */
export function campSignWork(
  data: Pick<GameData, 'items' | 'workers' | 'recipes' | 'camp'>,
  stationId: string,
  state: CampWorkState,
  open: boolean,
): CampSignWork {
  const work: CampSignWork = {};
  if (state.pile.some((stack) => stack.count > 0)) work.collect = collectLabel(data, state.pile);
  if (tendsPlots(data, stationId)) {
    if (open) work.plots = `👷 ${String(state.crew)} of ${String(state.plots)} plots tended`;
    if (state.ripeIn !== undefined) {
      work.ripe = state.ripeIn <= 0 ? '🌾 Ripe!' : `Ripe in ${clockText(state.ripeIn)}`;
    }
    return work;
  }
  const rate = workerRate(data, stationId);
  if (!open || !rate || !hasJob(data, stationId)) return work;
  const made =
    state.crew > 0 ? `${itemText(data, rate.item, rate.count * state.crew)}/min` : 'No workers';
  work.crew = {
    label: `👷 ${String(state.crew)} · ${made}`,
    less: state.crew > 0,
    more: state.freeWorkers > 0,
  };
  return work;
}

/** Whether the keep's sign shows Collect all: two or more stations have something to collect. */
export function collectAllShown(piles: readonly (readonly Stack[])[]): boolean {
  return piles.filter((pile) => pile.some((stack) => stack.count > 0)).length >= 2;
}
