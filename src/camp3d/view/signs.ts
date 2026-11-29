import { aimSign, cssPx, setSign, tokens, uiSign, type Sign } from '../../app/ui';
import type { Game } from '../../core';
import type { CampTap } from '../../data';
import type { ScreenBox } from '../logic/pick';
import { campSignText, signsNear } from '../logic/signs';

// The castle camp's signs: one over each station's building (or spot outside), from the kit
// (src/app/ui/sign.ts), as DOM laid over the canvas and moved to its building's sign spot each
// time the camera moves. DOM, not a texture in the scene, so the words stay sharp at any zoom and
// pixel ratio and cost no draw calls or texture memory on the Low tier. They take no touches: a tap
// on one reaches the canvas, and the camp counts it as a tap on its station.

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

  /**
   * Puts each sign over its spot, its post's foot there, kept on the screen while any of its
   * building is (`boxes`, each station's box on the screen): zoomed in on a building, its sign
   * stays in view even when the spot over its roof has gone off the top. Kept on the screen away
   * from its spot, its post turns to point at its building: back across to the spot's side, and
   * down to the middle of the building's box. A building off the screen, or behind the camera,
   * has its sign hidden.
   */
  place(project: Project, boxes: readonly ScreenBox[], width: number, height: number): void {
    // How near the screen's edges a sign may go (the kit's HUD gutter, smaller on a compact phone),
    // and its post's height, as the page has them now.
    const edge = cssPx(this.#layer, '--hud-gap', tokens.space.hud);
    const first = this.#signs[0]?.sign.root;
    const post = first ? cssPx(first, '--ui-sign-post', 0) : 0;
    for (const { tap, sign } of this.#signs) {
      const at = project(tap.sign);
      const box = boxes.find((one) => one.station === tap.station);
      const off =
        !at || !box || box.right < 0 || box.left > width || box.bottom < 0 || box.top > height;
      sign.root.hidden = off;
      if (!at || off) continue;
      const half = sign.root.offsetWidth / 2;
      const tall = sign.root.offsetHeight + post;
      const x = Math.min(width - half - edge, Math.max(half + edge, at[0]));
      const y = Math.min(height - edge, Math.max(tall + edge, at[1]));
      sign.root.style.transform = `translate(${(x - half).toFixed(1)}px, ${(y - tall).toFixed(1)}px)`;
      // Over its spot (not moved along), the post points straight down, as it always has.
      aimSign(sign, at[0] - x, Math.max(at[1], (box.top + box.bottom) / 2) - y);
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
