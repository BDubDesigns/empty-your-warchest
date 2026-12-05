import {
  el,
  setCost,
  setSheetOpen,
  uiButton,
  uiCard,
  uiCost,
  uiSheet,
  type Card,
  type Cost,
  type Sheet,
} from '../../app/ui';
import { nextRipe, tiersOf, type Game } from '../../core';
import { campCardText, campUpgrade, campWork } from '../logic/card';

// The castle camp's card (C1c, Brandon, Dec 1): tap a building and one kit card rises at the bottom
// of the screen with its station's name, level and what it makes, its workers with − / + (the
// farm: its plots tended and when it's ripe), its next tier's cost and Upgrade (C2a: greyed, with
// why, until it can be paid), Collect for its pile, and Go in. Tapping anywhere else on the camp
// lets it sink away; one card at a time.

export interface CardActions {
  collect: (station: string) => void;
  crew: (station: string, change: 1 | -1) => void;
  upgrade: (station: string) => void;
  goIn: (station: string) => void;
  /** A finger went down on a button (sound may start only in a gesture). */
  down: () => void;
}

export class CampCard {
  readonly #game: Game;
  readonly #farmNow: () => number;
  readonly #sheet: Sheet;
  readonly #card: Card;
  readonly #crew: HTMLElement;
  readonly #crewLabel: HTMLElement;
  readonly #less: HTMLButtonElement;
  readonly #more: HTMLButtonElement;
  readonly #collect: HTMLButtonElement;
  readonly #cost: Cost;
  readonly #upgrade: HTMLButtonElement;
  #station: string | undefined;

  constructor(parent: HTMLElement, game: Game, farmNow: () => number, actions: CardActions) {
    this.#game = game;
    this.#farmNow = farmNow;
    this.#sheet = uiSheet('camp3d-sheet');
    this.#card = uiCard('camp3d-card', { place: 'plain', stars: false, hook: 'camp3d-card' });
    this.#card.root.setAttribute('role', 'dialog');
    const on = (run: (station: string) => void) => () => {
      if (this.#station) run(this.#station);
    };
    this.#less = uiButton('−', {
      variant: 'icon',
      size: 'sm',
      glyph: true,
      ariaLabel: 'One worker off',
      onDown: actions.down,
      onTap: on((station) => {
        actions.crew(station, -1);
      }),
    });
    this.#more = uiButton('+', {
      variant: 'icon',
      size: 'sm',
      glyph: true,
      ariaLabel: 'One worker on',
      onDown: actions.down,
      onTap: on((station) => {
        actions.crew(station, 1);
      }),
    });
    this.#crewLabel = el('span', 'camp3d-card-crew-label');
    this.#crew = el('div', 'camp3d-card-crew');
    this.#crew.append(this.#less, this.#crewLabel, this.#more);
    this.#collect = uiButton('', {
      variant: 'secondary',
      className: 'camp3d-card-collect',
      onDown: actions.down,
      onTap: on(actions.collect),
    });
    this.#cost = uiCost('camp3d-card-cost');
    this.#upgrade = uiButton('Upgrade', {
      variant: 'secondary',
      className: 'camp3d-card-upgrade',
      onDown: actions.down,
      onTap: on(actions.upgrade),
    });
    const goIn = uiButton('Go in', {
      className: 'camp3d-card-go',
      onDown: actions.down,
      onTap: on(actions.goIn),
    });
    this.#card.buttons.append(this.#collect, this.#upgrade, goIn);
    this.#card.root.insertBefore(this.#crew, this.#card.buttons);
    this.#card.root.insertBefore(this.#cost.root, this.#card.buttons);
    this.#sheet.root.append(this.#card.root);
    setSheetOpen(this.#sheet, false);
    parent.append(this.#sheet.root);
  }

  /** The station whose card is up, if any. */
  get station(): string | undefined {
    return this.#station;
  }

  /** Raises the card for `station`, or lets it sink away (none). */
  show(station: string | undefined): void {
    this.#station = station;
    if (station) this.refresh();
    setSheetOpen(this.#sheet, station !== undefined);
    this.#sheet.root.dataset.station = station ?? '';
  }

  /** Writes the card for its station now: levels, piles, crews and the farm's clock may change. */
  refresh(): void {
    const station = this.#station;
    if (!station) return;
    const game = this.#game;
    const { data } = game;
    const entry = data.stations.find((one) => one.id === station);
    if (!entry) return;
    const text = campCardText(data, station, game.level(entry.skill));
    const work = campWork(data, station, {
      pile: game.pile(station),
      crew: game.crew(station),
      slots: game.slots(station),
      freeWorkers: game.freeWorkers,
      canAdd: game.canAddWorker(station),
      plots: game.plots,
      ripeIn: nextRipe(data.farming, game.farm, game.plots, this.#farmNow()),
    });
    const write = (element: HTMLElement, value: string) => {
      if (element.textContent !== value) element.textContent = value;
    };
    write(this.#card.title, `${text.icon} ${text.name}`);
    write(
      this.#card.text,
      [text.detail, work.plots, work.ripe].filter((line) => line !== undefined).join('\n'),
    );
    this.#crew.hidden = work.crew === undefined;
    if (work.crew) {
      write(this.#crewLabel, work.crew.label);
      this.#less.disabled = !work.crew.less;
      this.#more.disabled = !work.crew.more;
    }
    const upgrade = campUpgrade(
      data,
      game.upgradeCheck(station),
      game.tier(station),
      tiersOf(data, station).length > 0,
    );
    this.#cost.root.hidden = upgrade === undefined;
    if (upgrade) setCost(this.#cost, upgrade);
    this.#upgrade.hidden = !upgrade?.button;
    this.#upgrade.disabled = !upgrade?.can;
    this.#upgrade.setAttribute(
      'aria-label',
      upgrade?.can === false && upgrade.note ? `Upgrade: ${upgrade.note}` : 'Upgrade',
    );
    this.#collect.hidden = work.collect === undefined;
    if (work.collect) {
      write(this.#collect, work.collect.label);
      this.#collect.setAttribute('aria-label', work.collect.aria);
    }
    // For the tests: the crew, slots and tier shown, set with the words.
    this.#sheet.root.dataset.crew = String(game.crew(station));
    this.#sheet.root.dataset.slots = String(game.slots(station));
    this.#sheet.root.dataset.tier = String(game.tier(station));
  }

  /** The card's frame, for what keeps clear of it. */
  get element(): HTMLElement {
    return this.#sheet.root;
  }
}
