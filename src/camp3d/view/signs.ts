import { aimSign, cssPx, el, setSign, tokens, uiButton, uiSign, type Sign } from '../../app/ui';
import { nextRipe, type Game } from '../../core';
import type { CampTap } from '../../data';
import type { ScreenBox } from '../logic/pick';
import { campSignText, campSignWork } from '../logic/signs';
import { stackAlongEdges, type StackItem } from '../logic/signStack';

// The castle camp's signs: one over each station's building (or spot outside), from the kit
// (src/app/ui/sign.ts), as DOM laid over the canvas and moved to its building's sign spot each
// time the camera moves. DOM, not a texture in the scene, so the words stay sharp at any zoom and
// pixel ratio and cost no draw calls or texture memory on the Low tier. The board takes no
// touches: a tap on one reaches the canvas, and the camp counts it as a tap on its station. Its
// buttons (Collect, and zoomed in the crew's − and +) take their own taps.

/** Where a point in the scene is on the screen (CSS px in the canvas), if it's in front. */
export type Project = (at: readonly [number, number, number]) => [number, number] | undefined;

/** What the signs' buttons do. */
export interface SignActions {
  collect: (station: string) => void;
  crew: (station: string, change: 1 | -1) => void;
  /** A sign was opened (or the open one shut: none). */
  opened: (station: string | undefined) => void;
  /** A finger went down on a button (sound may start only in a gesture). */
  down: () => void;
}

/** A station's sign and its own parts, kept and changed in place (a tap is never lost to a rebuild). */
interface StationSign {
  id: string;
  spot: CampTap['sign'];
  sign: Sign;
  station: {
    tap: CampTap;
    collect: HTMLButtonElement;
    toggle: HTMLButtonElement;
    crew: HTMLElement;
    crewLabel: HTMLElement;
    less: HTMLButtonElement;
    more: HTMLButtonElement;
    note: HTMLElement;
    ripe: HTMLElement;
  };
}

/** Shows an element or takes it out of the layout (kit buttons set their own display). */
function shown(element: HTMLElement, on: boolean): void {
  element.style.display = on ? '' : 'none';
}

export class CampSigns {
  readonly #layer: HTMLElement;
  readonly #game: Game;
  readonly #farmNow: () => number;
  readonly #signs: StationSign[];
  /** What's fixed on the screen over the signs, that they keep clear of. */
  readonly #avoid: readonly HTMLElement[];
  #open: string | undefined;

  constructor(
    parent: HTMLElement,
    game: Game,
    taps: readonly CampTap[],
    farmNow: () => number,
    actions: SignActions,
    avoid: readonly HTMLElement[] = [],
  ) {
    this.#game = game;
    this.#avoid = avoid;
    this.#farmNow = farmNow;
    this.#layer = document.createElement('div');
    this.#layer.className = 'camp3d-signs';
    const tag = (label: string, className: string, onTap: () => void, ariaLabel?: string) =>
      uiButton(label, {
        size: 'tag',
        variant: className.includes('collect') ? 'primary' : 'secondary',
        className,
        onTap,
        onDown: actions.down,
        ...(ariaLabel !== undefined && { ariaLabel }),
      });
    this.#signs = taps.map((tap) => {
      const sign = uiSign('camp3d-sign');
      sign.root.dataset.station = tap.station;
      const collect = tag('', 'camp3d-collect', () => {
        actions.collect(tap.station);
      });
      // Opens the sign (its level, what it makes, its workers), shutting any other open one.
      const toggle = tag(
        '▾',
        'camp3d-sign-toggle',
        () => {
          this.#open = this.#open === tap.station ? undefined : tap.station;
          actions.opened(this.#open);
        },
        `More about the ${tap.name}`,
      );
      // The name and the toggle on one line, so a shut sign stays one line tall.
      const head = el('div', 'ui-sign-row camp3d-sign-head');
      head.append(sign.name, toggle);
      sign.root.prepend(head);
      const less = tag(
        '−',
        'camp3d-crew-less',
        () => {
          actions.crew(tap.station, -1);
        },
        'One worker off',
      );
      const more = tag(
        '+',
        'camp3d-crew-more',
        () => {
          actions.crew(tap.station, 1);
        },
        'One worker on',
      );
      const crewLabel = el('span', 'ui-sign-detail camp3d-crew-label');
      const crew = el('div', 'ui-sign-row camp3d-crew');
      crew.append(less, crewLabel, more);
      const note = el('div', 'ui-sign-detail camp3d-sign-note');
      const ripe = el('div', 'ui-sign-detail camp3d-sign-ripe');
      sign.actions.append(ripe, note, crew, collect);
      this.#layer.append(sign.root);
      return {
        id: tap.station,
        spot: tap.sign,
        sign,
        station: { tap, collect, toggle, crew, crewLabel, less, more, note, ripe },
      };
    });
    parent.append(this.#layer);
  }

  /** The sign that's open (one at a time), if any. */
  get open(): string | undefined {
    return this.#open;
  }

  /** Shuts the open sign (e.g. leaving the camp). */
  shut(): void {
    this.#open = undefined;
  }

  /**
   * Writes each sign's words and buttons: levels, piles and crews may have changed, and the open
   * one shows more. Returns whether any sign's words changed (it must be placed again: its width
   * may have).
   */
  refresh(): boolean {
    const game = this.#game;
    const { data } = game;
    const before = this.#words();
    for (const { id, sign, station } of this.#signs) {
      const entry = data.stations.find((one) => one.id === id);
      if (!entry) continue;
      const open = this.#open === id;
      sign.root.toggleAttribute('data-open', open);
      station.toggle.textContent = open ? '▴' : '▾';
      station.toggle.setAttribute('aria-expanded', String(open));
      setSign(sign, campSignText(data, id, game.level(entry.skill), open));
      const pile = game.pile(id);
      const work = campSignWork(
        data,
        id,
        {
          pile,
          crew: game.crew(id),
          freeWorkers: game.freeWorkers,
          plots: game.plots,
          ripeIn: nextRipe(data.farming, game.farm, game.plots, this.#farmNow()),
        },
        open,
      );
      const set = (element: HTMLElement, text: string | undefined) => {
        if (element.textContent !== (text ?? '')) element.textContent = text ?? '';
        shown(element, text !== undefined);
      };
      set(station.collect, work.collect?.label);
      if (work.collect) station.collect.setAttribute('aria-label', work.collect.aria);
      set(station.note, work.plots);
      set(station.ripe, work.ripe);
      shown(station.crew, work.crew !== undefined);
      if (work.crew) {
        set(station.crewLabel, work.crew.label);
        station.less.disabled = !work.crew.less;
        station.more.disabled = !work.crew.more;
      }
      // For the tests: what the sign's pile and crew are now, set with the words.
      sign.root.dataset.pile = String(pile.reduce((sum, stack) => sum + stack.count, 0));
      sign.root.dataset.crew = String(game.crew(id));
    }
    return this.#words() !== before;
  }

  /** Every sign's words and which of its parts show, to tell when they've changed. */
  #words(): string {
    return this.#signs
      .map(({ sign }) =>
        [
          sign.root.textContent,
          ...[...sign.actions.children].map((one) => (one as HTMLElement).style.display),
        ].join('|'),
      )
      .join('\n');
  }

  /**
   * Puts each sign over its spot, its post's foot there, kept on the screen while any of its
   * building is (`boxes`, each station's box on the screen, and the keep's): zoomed in on a
   * building, its sign stays in view even when the spot over its roof has gone off the top. Kept
   * on the screen away from its spot, its post turns to point at its building: back across to the
   * spot's side, and down to the middle of the building's box. A building off the screen, or
   * behind the camera, has its sign hidden.
   */
  place(project: Project, boxes: readonly ScreenBox[], width: number, height: number): void {
    // How near the screen's edges a sign may go (the kit's HUD gutter, smaller on a compact phone),
    // and its post's height, as the page has them now.
    const edge = cssPx(this.#layer, '--hud-gap', tokens.space.hud);
    const first = this.#signs[0]?.sign.root;
    const post = first ? cssPx(first, '--ui-sign-post', 0) : 0;
    const gap = first ? cssPx(first, '--ui-sign-gap', tokens.space[1]) : 0;
    const placed: { sign: Sign; at: [number, number]; box: ScreenBox; item: StackItem }[] = [];
    for (const { id, spot, sign } of this.#signs) {
      const at = project(spot);
      const box = boxes.find((one) => one.station === id);
      const off =
        !at || !box || box.right < 0 || box.left > width || box.bottom < 0 || box.top > height;
      sign.root.hidden = off;
      if (!at || !box || off) continue;
      const half = sign.root.offsetWidth / 2;
      const tall = sign.root.offsetHeight + post;
      const x = Math.min(width - half - edge, Math.max(half + edge, at[0]));
      const y = Math.min(height - edge, Math.max(tall + edge, at[1]));
      const item: StackItem = {
        left: x - half,
        top: y - tall,
        width: half * 2,
        height: tall,
        edges: {
          left: at[0] < half + edge,
          right: at[0] > width - half - edge,
          top: at[1] < tall + edge,
          bottom: at[1] > height - edge,
        },
      };
      // Clear of what's fixed on the screen over the signs (the warchest's button): a sign that
      // would sit under one goes just below it.
      for (const fixed of this.#avoid) {
        const over = fixed.getBoundingClientRect();
        const layer = this.#layer.getBoundingClientRect();
        const left = over.left - layer.left;
        const right = over.right - layer.left;
        const bottom = over.bottom - layer.top;
        const across = item.left < right + gap && item.left + item.width > left - gap;
        if (across && item.top < bottom + gap) {
          item.top = bottom + gap;
          item.edges.top = true;
        }
      }
      placed.push({ sign, at, box, item });
    }
    // Signs kept against the same edge stack along it rather than overlap.
    stackAlongEdges(
      placed.map(({ item }) => item),
      gap,
      edge,
      width,
      height,
    );
    for (const { sign, at, box, item } of placed) {
      sign.root.style.transform = `translate(${item.left.toFixed(1)}px, ${item.top.toFixed(1)}px)`;
      // Over its spot (not moved along), the post points straight down, as it always has.
      const x = item.left + item.width / 2;
      const y = item.top + item.height;
      aimSign(sign, at[0] - x, Math.max(at[1], (box.top + box.bottom) / 2) - y);
    }
  }

  /**
   * The station whose sign's board is under (x, y) (CSS px in `canvas`), the
   * nearest's if they overlap. Its buttons take their own taps, so never reach here.
   */
  stationAt(canvas: HTMLElement, x: number, y: number): string | undefined {
    const origin = canvas.getBoundingClientRect();
    let best: { station: string; away: number } | undefined;
    for (const { id, sign } of this.#signs) {
      if (sign.root.hidden) continue;
      const box = sign.root.getBoundingClientRect();
      const left = box.left - origin.left;
      const top = box.top - origin.top;
      if (x < left || x > left + box.width || y < top || y > top + box.height) continue;
      const away = Math.hypot(left + box.width / 2 - x, top + box.height / 2 - y);
      if (!best || away < best.away) best = { station: id, away };
    }
    return best?.station;
  }

  dispose(): void {
    this.#layer.remove();
  }
}
