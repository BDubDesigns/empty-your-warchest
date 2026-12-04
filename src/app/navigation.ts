import type { Clock, EventLogger } from '../core';
import { byId, type GameData } from '../data';
import { mechanicFor, type ScreenId } from '../stations';

/**
 * `?station=<id>` on the address: the e2e tests open a station straight away, without drawing the
 * 3D camp first (CI draws 3D in software, at a couple of frames a second). Only in a browser driven
 * by automation (`navigator.webdriver`), so a player's address never skips the camp. A station id
 * that isn't in the data fails loudly.
 */
export function stationFromAddress(
  search: string,
  data: GameData,
  automated: boolean,
): string | undefined {
  const id = new URLSearchParams(search).get('station');
  if (!automated || id === null) return undefined;
  return byId(data.stations, id).id;
}

export type View = { kind: 'camp' } | { kind: 'warchest' } | { kind: 'station'; stationId: string };

/** What navigation asks the screens to do. */
export interface NavigationTargets {
  showCamp(): Promise<void>;
  showWarchest(): Promise<void>;
  showScreenStation(screen: ScreenId, stationId: string): Promise<void>;
}

/**
 * Moves between the camp, the warchest view and the stations, and logs where the
 * player goes and for how long.
 */
export class Navigation {
  readonly #data: GameData;
  readonly #logger: EventLogger;
  readonly #clock: Clock;
  readonly #targets: NavigationTargets;
  readonly #onView: (view: View) => void;
  #view: View = { kind: 'camp' };
  #enteredAt = 0;

  constructor(
    data: GameData,
    logger: EventLogger,
    clock: Clock,
    targets: NavigationTargets,
    onView: (view: View) => void = () => undefined,
  ) {
    this.#data = data;
    this.#logger = logger;
    this.#clock = clock;
    this.#targets = targets;
    this.#onView = onView;
  }

  get view(): View {
    return this.#view;
  }

  /**
   * Shows the camp for the first time, or a station straight away (the e2e tests' way in, see
   * `stationFromAddress`): Back to camp then builds the camp.
   */
  async start(stationId?: string): Promise<void> {
    if (stationId !== undefined) {
      await this.openStation(stationId);
      return;
    }
    await this.#targets.showCamp();
    this.#enter({ kind: 'camp' });
  }

  async openStation(stationId: string): Promise<void> {
    if (this.#view.kind !== 'camp') return;
    const station = byId(this.#data.stations, stationId);
    await this.#targets.showScreenStation(mechanicFor(station.mechanic).screen, station.id);
    this.#enter({ kind: 'station', stationId: station.id });
  }

  async openWarchest(): Promise<void> {
    if (this.#view.kind !== 'camp') return;
    await this.#targets.showWarchest();
    this.#enter({ kind: 'warchest' });
  }

  /** Back to the camp from a station or the warchest view. */
  async back(): Promise<void> {
    if (this.#view.kind === 'camp') return;
    await this.#targets.showCamp();
    this.#enter({ kind: 'camp' });
  }

  #enter(view: View): void {
    const now = this.#clock.now();
    const seconds = Math.round((now - this.#enteredAt) / 100) / 10;
    const previous = this.#view;
    if (previous.kind === 'station') {
      this.#logger.log('station.exit', { station: previous.stationId, seconds });
    } else if (previous.kind === 'warchest') {
      this.#logger.log('warchest.close', { seconds });
    }
    if (view.kind === 'station') this.#logger.log('station.enter', { station: view.stationId });
    else if (view.kind === 'warchest') this.#logger.log('warchest.open');
    else this.#logger.log('camp.enter');
    this.#view = view;
    this.#enteredAt = now;
    this.#onView(view);
  }
}
