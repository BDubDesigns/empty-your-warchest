import { setSign, uiSign, type Sign } from '../../app/ui';
import type { Game } from '../../core';
import type { CampTap } from '../../data';
import { campSignText, signsNear } from '../logic/signs';

// The castle camp's signs: one over each station's building (or spot outside), from the kit
// (src/app/ui/sign.ts), as DOM laid over the canvas and moved to its building's sign spot each
// time the camera moves. DOM, not a texture in the scene, so the words stay sharp at any zoom and
// pixel ratio and cost no draw calls or texture memory on the Low tier. They take no touches: a tap
// on one reaches the canvas, and the camp counts it as a tap on its station.

/** How near the screen's sides a sign may go (CSS px). */
const EDGE = 4;

/** Where a point in the scene is on the screen (CSS px in the canvas), if it's in front. */
export type Project = (at: readonly [number, number, number]) => [number, number] | undefined;

export class CampSigns {
  readonly #layer: HTMLElement;
  readonly #game: Game;
  readonly #signs: { tap: CampTap; sign: Sign }[];
  #near: boolean | undefined;

  constructor(parent: HTMLElement, game: Game, taps: readonly CampTap[]) {
    this.#game = game;
    this.#layer = document.createElement('div');
    this.#layer.className = 'camp3d-signs';
    this.#signs = taps.map((tap) => {
      const sign = uiSign('camp3d-sign');
      sign.root.dataset.station = tap.station;
      this.#layer.append(sign.root);
      return { tap, sign };
    });
    parent.append(this.#layer);
  }

  /** Writes each sign's words for `zoom`: levels may have changed, and near shows more. */
  refresh(zoom: number): void {
    const { data } = this.#game;
    const near = signsNear(data, zoom);
    this.#near = near;
    this.#layer.toggleAttribute('data-near', near);
    for (const { tap, sign } of this.#signs) {
      const station = data.stations.find((one) => one.id === tap.station);
      if (!station) continue;
      setSign(sign, campSignText(data, tap.station, this.#game.level(station.skill), near));
    }
  }

  /** Whether `zoom` changes what the signs say (near or far). */
  changesAt(zoom: number): boolean {
    return signsNear(this.#game.data, zoom) !== this.#near;
  }

  /** Puts each sign over its spot, its post's foot there; one behind the camera or off is hidden. */
  place(project: Project, width: number, height: number): void {
    for (const { tap, sign } of this.#signs) {
      const at = project(tap.sign);
      const off = !at || at[0] < -100 || at[0] > width + 100 || at[1] < -60 || at[1] > height + 60;
      sign.root.hidden = off;
      if (!at || off) continue;
      // Kept on the screen at the sides (a building half off it still says what it is).
      const half = sign.root.offsetWidth / 2;
      const x = Math.min(width - half - EDGE, Math.max(half + EDGE, at[0]));
      // Its post (8 px, sign.css) stands on the spot.
      sign.root.style.transform = `translate(${(x - half).toFixed(1)}px, ${at[1].toFixed(1)}px) translateY(calc(-100% - 8px))`;
    }
  }

  /** The station whose sign is under (x, y) (CSS px in `canvas`), the nearest's if they overlap. */
  stationAt(canvas: HTMLElement, x: number, y: number): string | undefined {
    const origin = canvas.getBoundingClientRect();
    let best: { station: string; away: number } | undefined;
    for (const { tap, sign } of this.#signs) {
      if (sign.root.hidden) continue;
      const box = sign.root.getBoundingClientRect();
      const left = box.left - origin.left;
      const top = box.top - origin.top;
      if (x < left || x > left + box.width || y < top || y > top + box.height) continue;
      const away = Math.hypot(left + box.width / 2 - x, top + box.height / 2 - y);
      if (!best || away < best.away) best = { station: tap.station, away };
    }
    return best?.station;
  }

  dispose(): void {
    this.#layer.remove();
  }
}
