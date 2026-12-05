import { tieredCampPlan, type CampPlan, type GameData } from '../../data';

/**
 * Which building stands on which plot for this player: the one place the camp asks. Today it's
 * the camp's data with each inside station's building at its tier (`tierOf`: the Game's, 1 by
 * default); build mode (C2c) will read the plan from the save, where a station may not be built
 * yet or may have moved.
 */
export function campPlanFor(
  data: Pick<GameData, 'camp' | 'stationTiers'>,
  tierOf: (station: string) => number = () => 1,
): CampPlan {
  return tieredCampPlan(data, tierOf);
}

/** A plan's buildings in plot order, as one string: when it changes, the camp is built again. */
export function planKey(plan: CampPlan): string {
  return Object.entries(plan)
    .map(([plot, building]) => `${plot}=${building ?? ''}`)
    .join(',');
}
