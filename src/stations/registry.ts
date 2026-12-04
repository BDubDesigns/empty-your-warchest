import { GameDataError, type GameData } from '../data';

/** The stations' full-screen (three.js) views, by id. */
export type ScreenId =
  | 'runner'
  | 'woodcutting3d'
  | 'splitting3d'
  | 'firemaking3d'
  | 'brewing3d'
  | 'archery3d'
  | 'fletching3d'
  | 'farming3d'
  | 'siege3d';

export interface MechanicModule {
  /** The screen the station's mini game runs on. */
  screen: ScreenId;
}

/**
 * Mini game modules, by the `mechanic` id stations use in data.
 * A new mini game is new data plus one entry here.
 */
export const mechanics: Readonly<Record<string, MechanicModule>> = {
  woodcutting3d: { screen: 'woodcutting3d' },
  splitting: { screen: 'splitting3d' },
  firemaking: { screen: 'firemaking3d' },
  brewing: { screen: 'brewing3d' },
  archery: { screen: 'archery3d' },
  fletching: { screen: 'fletching3d' },
  farming: { screen: 'farming3d' },
  siege: { screen: 'siege3d' },
  // The gate runner (M7a): the War tent's siege replaced it, but it stays playable from the debug
  // menu (Options → War tent opens).
  runner: { screen: 'runner' },
};

export function mechanicFor(mechanic: string): MechanicModule {
  const module = mechanics[mechanic];
  if (!module) throw new Error(`No mini game module for mechanic "${mechanic}"`);
  return module;
}

/** Fails loudly at startup if a station names a mechanic with no module. */
export function checkMechanics(data: GameData): void {
  const missing = data.stations.filter((station) => !(station.mechanic in mechanics));
  if (missing.length > 0) {
    const list = missing.map((station) => `${station.id} → "${station.mechanic}"`).join(', ');
    throw new GameDataError(`Stations use mechanics with no mini game module: ${list}`);
  }
}
