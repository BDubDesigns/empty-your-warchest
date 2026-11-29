import { defaultCampPlan, type CampPlan, type GameData } from '../../data';

/**
 * Which building stands on which plot for this player: the one place the camp asks. Today it's
 * the camp's data; build mode (C2) will read it from the save, where a station may not be built
 * yet or may have moved.
 */
export function campPlanFor(data: Pick<GameData, 'camp'>): CampPlan {
  return defaultCampPlan(data.camp);
}
