import { aimPost, cssPx, setBubble, tokens, uiBubble, type Bubble } from '../../app/ui';
import type { Game } from '../../core';
import { collectLabel } from '../logic/card';
import type { ScreenBox } from '../logic/pick';
import { stackAlongEdges, type StackItem } from '../logic/signStack';
import { mergePiles } from '../logic/views';

// The castle camp's pile bubbles (C1c): over a building whose workers have made something, a small
// round kit bubble (src/app/ui/bubble.ts), 🧺 and the pile's count, that collects it when tapped.
// No pile, no bubble: the camp stays clear (Brandon, Dec 1). DOM laid over the canvas and moved to
// its building's spot each time the camera moves, as the signs were: kept on the screen while any
// of its building is, its tail turned to point at the building, and stacked along an edge rather
// than overlapping there. Only the bubbles take taps; the layer round them passes them to the
// canvas. While a pour plays they all fade out, whichever was tapped, so the pour is all that moves;
// the piles still waiting come back once it's in (Brandon, Dec 1). They fade out during a flight
// between the views too. A bubble may stand for several stations: inside the walls, the gate's
// stands for every outside station's pile (C1c-2, Brandon, Dec 2). Only the shown ones' are up.

/** Where a point in the scene is on the screen (CSS px in the canvas), if it's in front. */
export type Project = (at: readonly [number, number, number]) => [number, number] | undefined;

/** What a bubble stands for: its key (a station's id, or the gate's), where it hangs, whose piles. */
export interface BubbleSpot {
  key: string;
  sign: readonly [number, number, number];
  stations: readonly string[];
}

interface StationBubble {
  spot: BubbleSpot;
  bubble: Bubble;
}

export class CampBubbles {
  readonly #layer: HTMLElement;
  readonly #game: Game;
  readonly #bubbles: StationBubble[];
  /** What's fixed on the screen over the bubbles, that they keep clear of. */
  readonly #avoid: readonly HTMLElement[];
  /** The keys whose bubbles may show (the view's). */
  #shown: ReadonlySet<string> = new Set();

  constructor(
    parent: HTMLElement,
    game: Game,
    spots: readonly BubbleSpot[],
    actions: { collect: (key: string) => void; down: () => void },
    avoid: readonly HTMLElement[] = [],
  ) {
    this.#game = game;
    this.#avoid = avoid;
    this.#layer = document.createElement('div');
    this.#layer.className = 'camp3d-bubbles';
    this.#layer.dataset.pouring = 'false';
    this.#layer.dataset.flying = 'false';
    this.#bubbles = spots.map((spot) => {
      const bubble = uiBubble({
        className: 'camp3d-bubble',
        onDown: actions.down,
        onTap: () => {
          actions.collect(spot.key);
        },
      });
      bubble.root.dataset.station = spot.key;
      bubble.root.hidden = true;
      this.#layer.append(bubble.root);
      return { spot, bubble };
    });
    parent.append(this.#layer);
  }

  /** Which bubbles the view shows (by key); the rest stay down. Placed again on the next refresh. */
  set shown(keys: ReadonlySet<string>) {
    this.#shown = keys;
  }

  /**
   * Shows a bubble over each shown spot with a pile (its count, what it says aloud), and none over
   * the rest. Returns whether any changed (they must be placed again).
   */
  refresh(): boolean {
    const game = this.#game;
    let changed = false;
    for (const { spot, bubble } of this.#bubbles) {
      const pile = mergePiles(spot.stations.map((station) => game.pile(station)));
      const has = this.#shown.has(spot.key) && pile.some((stack) => stack.count > 0);
      // For the tests: the pile's count, set with the bubble.
      bubble.root.dataset.pile = String(pile.reduce((sum, stack) => sum + stack.count, 0));
      if (bubble.root.dataset.shown !== String(has)) {
        bubble.root.dataset.shown = String(has);
        if (!has) bubble.root.hidden = true;
        changed = true;
      }
      if (!has) continue;
      const { label, aria } = collectLabel(game.data, pile);
      const [icon = '', count = ''] = label.split(' ');
      if (bubble.count.textContent !== count) changed = true;
      setBubble(bubble, icon, count);
      bubble.root.setAttribute('aria-label', aria);
    }
    return changed;
  }

  /**
   * Puts each shown bubble over its building's spot, its tail's foot there, kept on the screen
   * while any of its building is (`boxes`, each station's box on the screen): zoomed in on a
   * building, its bubble stays in view even when the spot over its roof has gone off the top. Kept
   * on the screen away from its spot, its tail turns to point at its building. A building off the
   * screen, or behind the camera, has its bubble hidden.
   */
  place(project: Project, boxes: readonly ScreenBox[], width: number, height: number): void {
    // How near the screen's edges a bubble may go (the kit's HUD gutter), and its tail's length.
    const edge = cssPx(this.#layer, '--hud-gap', tokens.space.hud);
    const placed: { bubble: Bubble; at: [number, number]; box: ScreenBox; item: StackItem }[] = [];
    let gap: number = tokens.space[1];
    for (const { spot, bubble } of this.#bubbles) {
      if (bubble.root.dataset.shown !== 'true') continue;
      const at = project(spot.sign);
      const box = boxes.find((one) => one.station === spot.key);
      const off =
        !at || !box || box.right < 0 || box.left > width || box.bottom < 0 || box.top > height;
      bubble.root.hidden = off;
      if (!at || !box || off) continue;
      const post = cssPx(bubble.root, '--ui-post-length', 0);
      gap = cssPx(bubble.root, '--ui-post-gap', tokens.space[1]);
      const half = bubble.root.offsetWidth / 2;
      const tall = bubble.root.offsetHeight + post;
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
      // Clear of what's fixed on the screen over the bubbles (the warchest's button): one that
      // would sit under it goes just below it.
      const layer = this.#layer.getBoundingClientRect();
      for (const fixed of this.#avoid) {
        if (fixed.hidden) continue;
        const over = fixed.getBoundingClientRect();
        const left = over.left - layer.left;
        const right = over.right - layer.left;
        const bottom = over.bottom - layer.top;
        const across = item.left < right + gap && item.left + item.width > left - gap;
        if (across && item.top < bottom + gap) {
          item.top = bottom + gap;
          item.edges.top = true;
        }
      }
      placed.push({ bubble, at, box, item });
    }
    // Bubbles kept against the same edge stack along it rather than overlap.
    stackAlongEdges(
      placed.map(({ item }) => item),
      gap,
      edge,
      width,
      height,
    );
    for (const { bubble, at, box, item } of placed) {
      bubble.root.style.transform = `translate(${item.left.toFixed(1)}px, ${item.top.toFixed(1)}px)`;
      // Over its spot (not moved along), the tail points straight down.
      const x = item.left + item.width / 2;
      const y = item.top + item.height;
      aimPost(bubble.root, at[0] - x, Math.max(at[1], (box.top + box.bottom) / 2) - y);
    }
  }

  /** Fades every bubble out (and off taps) while a pour plays, and back once it's in. */
  set pouring(pouring: boolean) {
    this.#layer.dataset.pouring = String(pouring);
  }

  /** Takes every bubble off taps (still shown), for the rest of a tap that skipped a flight. */
  set inert(inert: boolean) {
    this.#layer.dataset.inert = String(inert);
  }

  /** Fades every bubble out while the camera flies between the views, and back once it's there. */
  set flying(flying: boolean) {
    this.#layer.dataset.flying = String(flying);
  }

  dispose(): void {
    this.#layer.remove();
  }
}
