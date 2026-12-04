import * as THREE from 'three';
import type { CharacterKit, PlacedCharacter } from '../../characters/view/characterKit';
import type { Game } from '../../core';
import type { CampLayout } from '../../data';

// The castle camp's workers (C1c-2b, Brandon, Dec 2): a figure for each worker at a station, at
// its spots doing its work on a loop (splitting on the stump and felling at the woods' edge, an
// axe in hand; harvesting from the lane by the beds), at most two to a station, and the free ones
// standing idle on the lane before the keep. What you see is what counts: the figures follow
// the crews (and the free workers) as they change, up to what the graphics tier draws (on Low, one
// at a station shows it's worked, one idle that hands are free). Nobody carries goods to the keep:
// a pile stays at its station until it's collected. Only looks: the work itself is the game's.

/** The key the idle workers' figures go by (no station has it: stations' ids are snake case). */
const IDLE = 'idle:';

export class CampWorkers {
  /** Every figure, added to the camp's scene. */
  readonly group = new THREE.Group();
  readonly #kit: CharacterKit;
  readonly #game: Game;
  readonly #layout: CampLayout;
  readonly #caps: { perStation: number; idle: number };
  /** The figures shown at each station (and the idle ones), in spot order. */
  readonly #shown = new Map<string, PlacedCharacter[]>();

  constructor(
    kit: CharacterKit,
    game: Game,
    layout: CampLayout,
    caps: { perStation: number; idle: number },
  ) {
    this.#kit = kit;
    this.#game = game;
    this.#layout = layout;
    this.#caps = caps;
    this.group.name = 'workers';
    this.refresh();
  }

  /** As many figures at each station (and idle) as there are workers there, up to the tier's. */
  refresh(): void {
    const game = this.#game;
    this.#layout.work.forEach((work, index) => {
      const count = Math.min(game.crew(work.station), work.spots.length, this.#caps.perStation);
      this.#show(work.station, count, index, (spot) => {
        const [x, z, turn] = work.spots[spot] ?? [0, 0, 0];
        return { at: [x, work.y, z], turn, clip: work.clip, tools: work.tools };
      });
    });
    const idle = this.#layout.idle;
    const clips = game.data.camp.idle.clips;
    const count = Math.min(game.freeWorkers, idle.length, this.#caps.idle);
    this.#show(IDLE, count, this.#layout.work.length, (spot) => {
      const [x, z, turn] = idle[spot] ?? [0, 0, 0];
      return { at: [x, 0, z], turn, clip: clips[spot % clips.length] ?? 'idle', tools: [] };
    });
  }

  /**
   * Shows `count` figures under `key`, adding or taking away from the end. `group` (the station's
   * place in the list) varies which looks it starts on, so each crew isn't the same man.
   */
  #show(
    key: string,
    count: number,
    group: number,
    spot: (index: number) => {
      at: [number, number, number];
      turn: number;
      clip: string;
      tools: readonly string[];
    },
  ): void {
    const figures = this.#shown.get(key) ?? [];
    while (figures.length > count) {
      const gone = figures.pop();
      if (gone) this.#remove(gone);
    }
    const looks = this.#game.data.characters.workers;
    while (figures.length < count) {
      const index = figures.length;
      const look = looks[(group + index) % looks.length] ?? looks[0] ?? 'worker';
      const { at, turn, clip, tools } = spot(index);
      const figure = this.#kit.place(look, tools);
      figure.root.position.set(...at);
      figure.root.rotation.y = turn;
      // Out of step with each other: a share of the clip in, by where it stands.
      const seconds = this.#kit.clipSeconds(clip);
      figure.play(clip, seconds * (((group * 3 + index) * 0.37) % 1));
      this.group.add(figure.root);
      figures.push(figure);
    }
    this.#shown.set(key, figures);
  }

  #remove(figure: PlacedCharacter): void {
    figure.mixer.stopAllAction();
    figure.mixer.uncacheRoot(figure.mixer.getRoot());
    this.group.remove(figure.root);
  }

  /** How many figures are up at each station and idle (`idle`), for the tests. */
  get counts(): Record<string, number> {
    return Object.fromEntries(
      [...this.#shown].map(([key, figures]) => [key === IDLE ? 'idle' : key, figures.length]),
    );
  }

  /** How many figures are up (for the tests and the logs). */
  get count(): number {
    let count = 0;
    for (const figures of this.#shown.values()) count += figures.length;
    return count;
  }

  /** Each figure's clip on by `dt` s. */
  animate(dt: number): void {
    for (const figures of this.#shown.values()) {
      for (const figure of figures) figure.mixer.update(dt);
    }
  }

  /** Takes every figure away (the kit, shared, is its owner's to free). */
  dispose(): void {
    for (const figures of this.#shown.values()) {
      for (const figure of figures) this.#remove(figure);
    }
    this.#shown.clear();
    this.group.removeFromParent();
  }
}
