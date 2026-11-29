import { cropById, cropsOpen, farmStation, growth, isRipe, ripeAt, type Game } from '../../../core';
import type { Crop } from '../../../data';
import { clockText } from '../../../app/clockText';
import { uiButton, uiChip } from '../../../app/ui';

/** What the menu and the pin picker need from the farm screen. */
export interface FarmMenuDeps {
  game: Game;
  /** The farm's clock now (minutes). */
  now: () => number;
  /** Opens the pin picker for a plot. */
  pick: (plot: number) => void;
  /** A tap's sound. */
  tap: () => void;
}

/**
 * The farm management menu (Farming 2.0): every open plot with its worker, its pinned crop and how
 * it's growing. Tap the worker to put one on or take it off (a worker replants the pinned crop at 1
 * star and harvests it); tap the pin to change the crop.
 */
export class FarmMenu {
  readonly element: HTMLElement;
  readonly #deps: FarmMenuDeps;
  readonly #head: HTMLElement;
  readonly #list: HTMLElement;
  #shown = '';

  constructor(parent: HTMLElement, deps: FarmMenuDeps, onClose: () => void) {
    this.#deps = deps;
    this.element = el('div', 'fa-menu');
    this.element.hidden = true;
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-label', 'Farm plots');
    const card = el('div', 'ui-card fa-menu-card');
    const title = el('div', 'ui-card-title fa-menu-title', 'Farm plots');
    this.#head = el('div', 'fa-menu-head');
    this.#list = el('div', 'fa-menu-list');
    const close = uiButton('Close', { variant: 'secondary', onTap: onClose });
    card.append(title, this.#head, this.#list, close);
    this.element.append(card);
    parent.append(this.element);
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  show(on: boolean): void {
    this.element.hidden = !on;
    this.#shown = '';
    if (on) this.refresh();
  }

  /** Redraws the rows (only when something on them changed). */
  refresh(): void {
    if (!this.open) return;
    const { game } = this.#deps;
    const now = this.#deps.now();
    const rows = Array.from({ length: game.plots }, (_, plot) => {
      const entry = game.farm.plots[plot];
      const planting = entry?.planting;
      const crop = entry?.pin === undefined ? undefined : cropById(game.data.farming, entry.pin);
      let state = 'Empty';
      if (planting) {
        const grown = cropById(game.data.farming, planting.crop);
        state = isRipe(game.data.farming, planting, now)
          ? `${grown.icon} Ripe`
          : `${grown.icon} ${String(Math.round(growth(game.data.farming, planting, now) * 100))}% · ${clockText(ripeAt(game.data.farming, planting) - now)}`;
      }
      return { plot, worker: entry?.worker === true, crop, state };
    });
    const free = game.freeWorkers;
    const key = JSON.stringify([rows.map((row) => [row.worker, row.crop?.id, row.state]), free]);
    if (key === this.#shown) return;
    this.#shown = key;
    const tended = rows.filter((row) => row.worker).length;
    this.#head.textContent = `👷 ${String(tended)} of ${String(game.plots)} plots tended · ${String(free)} free`;
    this.#list.replaceChildren(
      ...rows.map((row) => {
        const line = el('div', 'ui-card-row fa-menu-row');
        line.dataset.plot = String(row.plot);
        const name = el('div', 'fa-menu-name', `Plot ${String(row.plot + 1)}`);
        const state = el('div', 'fa-menu-state', row.state);
        const worker = uiButton(row.worker ? '👷 Tended' : '＋ Worker', {
          variant: 'secondary',
          size: 'sm',
          className: 'fa-menu-worker',
        });
        worker.classList.toggle('fa-on', row.worker);
        worker.setAttribute('aria-pressed', String(row.worker));
        worker.disabled = !row.worker && free === 0;
        worker.setAttribute(
          'aria-label',
          `${row.worker ? 'Take the worker off' : 'Put a worker on'} plot ${String(row.plot + 1)}`,
        );
        worker.addEventListener('click', () => {
          this.#deps.tap();
          game.setPlotWorker(row.plot, !row.worker);
          this.refresh();
        });
        const pin = uiButton(pinText(row.crop), {
          variant: 'secondary',
          size: 'sm',
          className: 'fa-menu-pin',
        });
        pin.setAttribute('aria-label', `Pin a crop on plot ${String(row.plot + 1)}`);
        pin.addEventListener('click', () => {
          this.#deps.tap();
          this.#deps.pick(row.plot);
        });
        line.append(name, state, pin, worker);
        return line;
      }),
    );
  }
}

/**
 * The pin picker: which crop a plot's signpost shows (and a worker there plants), or none. One for
 * the screen, opened over it for a plot.
 */
export class PinPicker {
  readonly element: HTMLElement;
  readonly #game: Game;
  readonly #title: HTMLElement;
  readonly #list: HTMLElement;
  readonly #tap: () => void;
  #plot = 0;

  constructor(parent: HTMLElement, game: Game, tap: () => void) {
    this.#game = game;
    this.#tap = tap;
    this.element = el('div', 'fa-menu fa-pins');
    this.element.hidden = true;
    this.element.setAttribute('role', 'dialog');
    const card = el('div', 'ui-card fa-menu-card');
    this.#title = el('div', 'ui-card-title fa-menu-title');
    this.#list = el('div', 'fa-pin-list');
    const close = uiButton('Cancel', {
      variant: 'secondary',
      onTap: () => {
        this.hide();
      },
    });
    card.append(this.#title, this.#list, close);
    this.element.append(card);
    parent.append(this.element);
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  show(plot: number): void {
    this.#plot = plot;
    const game = this.#game;
    this.#title.textContent = `Plot ${String(plot + 1)}: pin a crop`;
    this.element.setAttribute('aria-label', `Pin a crop on plot ${String(plot + 1)}`);
    const level = game.level(farmStation(game.data).skill);
    const pinned = game.farm.plots[plot]?.pin;
    const choice = (crop: Crop | undefined) => {
      const label = crop
        ? `${crop.icon} ${crop.name} · ${String(game.inventory.count(crop.seed))} seeds`
        : 'No crop';
      const button = uiChip({ className: 'fa-seed' });
      button.textContent = label;
      button.dataset.crop = crop?.id ?? '';
      button.classList.toggle('fa-seed-on', crop?.id === pinned);
      button.setAttribute('aria-pressed', String(crop?.id === pinned));
      button.addEventListener('click', () => {
        this.#tap();
        game.pin(this.#plot, crop?.id);
        this.hide();
      });
      return button;
    };
    this.#list.replaceChildren(
      ...cropsOpen(game.data.farming, level).map((crop) => choice(crop)),
      choice(undefined),
    );
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }
}

/** A pin's label: its crop's picture and name, or none. */
function pinText(crop: Crop | undefined): string {
  return crop ? `${crop.icon} ${crop.name}` : '📌 Pin';
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}
