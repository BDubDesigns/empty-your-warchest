import * as THREE from 'three';
import { gpuOf } from '../../app/deviceHints';
import type { Haptics } from '../../app/haptics';
import type { LevelReveal } from '../../app/levelReveal';
import { Sfx } from '../../app/sfx';
import { uiButton } from '../../app/ui';
import { warchestRows } from '../../camp/warchestRows';
import { WarchestPanel } from '../../app/warchestPanel';
import { capturePointer, releasePointer } from '../../app/pointer';
import type { ScreenView } from '../../app/screen';
import { releaseContext, restoreContext } from '../../app/trouble';
import {
  hasJob,
  workerInputs,
  type EventLogger,
  type Game,
  type GraphicsSettings,
  type GraphicsTier,
  type Stack,
} from '../../core';
import {
  cameraDistance,
  cameraPosition,
  clampTarget,
  easeZoom,
  glideVelocity,
  panVelocity,
  pinchZoom,
  wheelZoom,
  type Vec2,
} from '../logic/camera';
import { summariseFrames } from '../logic/frames';
import { pickStation, type ScreenBox } from '../logic/pick';
import { campPlanFor } from '../logic/plan';
import { buildCampScene, type CampScene } from './campScene';
import { CampCollect } from './collect';
import { CampBubbles } from './bubbles';
import { CampCard } from './card';
import { CampSelection } from './selection';
import { collectAllShown } from '../logic/card';
import { flightAt, GATE, outsideStations, shownIn, viewRules, type CampView } from '../logic/views';
import './camp3d.css';

// The castle camp (C1, the default camp since Dec 2; Debug → Camp still has the old 2D): the
// diorama of your castle, seen from above the gate. A one-finger drag pans it (the ground under the
// finger stays under it) and a fling glides on; two fingers pinch to zoom (a mouse wheel too), round
// the point between them, from the whole camp in to one building. The pan's clamp loosens as it
// zooms in, so the camp is never lost. A tap on a building raises its card. The gate flies the
// camera out past the walls to the outside stations (C1c-2), and Back inside (or the phone's back,
// or the gate again) flies it home: each view has its own pan, a tap mid-flight skips it, and
// leaving an outside station comes back to that view. A line at the bottom says what it costs to
// draw (the tier, frames a second, draw calls, triangles), and it's logged: `camp3d.load` once
// built, `camp3d.frames` every few hundred frames and on leaving, `camp3d.zoom` when a pinch or
// wheel settles, `camp3d.fly` and `camp3d.flySkip` for the flights.

export interface Camp3DDeps {
  game: Game;
  logger: EventLogger;
  graphics: GraphicsSettings;
  haptics: Haptics;
  levelReveal: LevelReveal;
  /** The farm's clock now (minutes), for its sign's countdown. */
  farmNow: () => number;
  /** A building was tapped: open its station. */
  onStationTap: (stationId: string) => void;
  /** The keep (or the warchest button) was tapped: open the warchest. */
  onWarchestTap: () => void;
  /** The warchest panel asked to close (Close, or a tap outside it). */
  onWarchestClose: () => void;
}

/** How often the farm sign's countdown is written again while the camp is open (ms). */
const RIPE_TICK_MS = 250;
const SOUNDS = Object.fromEntries(
  ['log-in-1', 'log-in-2', 'log-in-3', 'chest-latch'].map((name) => [
    name,
    `audio/warchest/${name}.mp3`,
  ]),
);

/** Frames per `camp3d.frames` log, and how often the readout's frames a second refresh (ms). */
const LOG_FRAMES = 600;
const READOUT_MS = 500;
/** How far back the pan's speed is judged when a drag lets go (s). */
const FLING_WINDOW = 0.1;
/** Slower than this (m/s), a glide stops. */
const GLIDE_STOP = 0.05;

/** How long a flight-skipping tap keeps the bubbles off taps, if its click never comes (ms). */
const SKIP_HOLD_MS = 600;

/** A box nowhere near the screen (CSS px). */
const OFF_SCREEN = { left: -1e6, top: -1e6, right: -1e6, bottom: -1e6 };

/** A finger (or the mouse) down on the canvas: where it is now (CSS px in the canvas). */
type Touch = [number, number];

export class Camp3DView implements ScreenView {
  readonly #element: HTMLElement;
  readonly #deps: Camp3DDeps;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #camera: THREE.PerspectiveCamera;
  readonly #stats: HTMLElement;
  readonly #timer = new THREE.Timer();
  readonly #raycaster = new THREE.Raycaster();
  readonly #ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  readonly #point = new THREE.Vector3();
  #built: CampScene | undefined;
  #bubbles: CampBubbles | undefined;
  #selection: CampSelection | undefined;
  readonly #card: CampCard;
  #collect: CampCollect | undefined;
  readonly #sfx = new Sfx();
  readonly #panel: WarchestPanel;
  readonly #chestButton: HTMLButtonElement;
  readonly #collectAllButton: HTMLButtonElement;
  /** The skills whose piles were just collected: their level-up reveal shows once the pour lands. */
  readonly #pouredSkills = new Set<string>();
  #ripeAt = 0;
  #tier: GraphicsTier;
  #target: Vec2;
  /** How far back the camera sits for the whole camp to fit (zoom 1), for this screen's shape. */
  #fitDistance = 60;
  /** The zoom shown (1 the farthest), and where it's easing to. */
  #zoom = 1;
  #zoomGoal = 1;
  /** Where a wheel zooms round: the screen point, and the ground that's to stay under it. */
  #zoomAnchor: { x: number; y: number; ground: THREE.Vector3 } | undefined;
  #running = false;
  /** Every finger down, by pointer id. */
  readonly #touches = new Map<number, Touch>();
  /**
   * The gesture since the first finger went down: its start (for a tap), the ground grabbed under
   * the finger (or between two), whether it's become a pan, and a pinch's start once a second
   * finger is down. Once it has had two fingers, it's never a tap.
   */
  #gesture:
    | {
        startX: number;
        startY: number;
        grab: THREE.Vector3 | undefined;
        panning: boolean;
        pinched: boolean;
        pinch: { gap: number; zoom: number } | undefined;
        samples: { t: number; at: Vec2 }[];
      }
    | undefined;
  #glide: Vec2 = [0, 0];
  /** Which view it's in (or flying to), and the flight under way, if any. */
  #view: CampView = 'inside';
  #flight:
    | { from: { target: Vec2; zoom: number }; to: { target: Vec2; zoom: number }; t: number }
    | undefined;
  readonly #outside: ReadonlySet<string>;
  readonly #homeButton: HTMLButtonElement;
  /** Where a tap (no pan, one finger) let go, until its click opens what's there. */
  #tapAt: [number, number] | undefined;
  /** The camera the bubbles and the element's tap boxes were last placed for. */
  #placedKey = '';
  #frames: number[] = [];
  #readoutFrames: number[] = [];
  #readoutAt = 0;
  #costs = { drawCalls: 0, triangles: 0 };

  private constructor(element: HTMLElement, deps: Camp3DDeps) {
    this.#element = element;
    this.#deps = deps;
    const camp = deps.game.data.camp;
    this.#tier = deps.graphics.tier;
    this.#outside = outsideStations(deps.game.data);
    const look = camp.tiers[this.#tier];
    this.#target = [...camp.camera.start];
    this.#renderer = new THREE.WebGLRenderer({ antialias: look.antialias });
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, look.pixelRatio));
    this.#renderer.shadowMap.type = THREE.PCFShadowMap;
    this.#renderer.domElement.className = 'camp3d-canvas';
    deps.graphics.noteGpu(gpuOf(this.#renderer.getContext()).gpu);
    // Near enough for the nearest zoom.
    this.#camera = new THREE.PerspectiveCamera(camp.camera.fov, 1, 0.5, 400);
    this.#stats = document.createElement('p');
    this.#stats.className = 'camp3d-stats';
    this.#stats.setAttribute('role', 'status');
    // The warchest's button, top right (the keep may be panned off the screen): as the stations'
    // chest, it opens the warchest panel.
    this.#chestButton = uiButton('🧰', {
      variant: 'icon',
      className: 'camp3d-chest-button',
      ariaLabel: 'Open the warchest',
      onDown: () => {
        this.#sfx.unlock();
      },
      onTap: () => {
        if (this.#running) deps.onWarchestTap();
      },
    });
    // Collect all, under it, while two or more stations have piles.
    this.#collectAllButton = uiButton(`${deps.game.data.camp.collect.icon} All`, {
      size: 'sm',
      className: 'camp3d-collect-all',
      ariaLabel: 'Collect all',
      onDown: () => {
        this.#sfx.unlock();
      },
      onTap: () => {
        if (this.#running) this.#collectAll();
      },
    });
    const corner = document.createElement('div');
    corner.className = 'camp3d-chest';
    corner.append(this.#chestButton, this.#collectAllButton);
    // Past the walls: home through the gate, top left, where the stations' Back to camp is.
    this.#homeButton = uiButton('Back inside', {
      variant: 'secondary',
      size: 'sm',
      className: 'camp3d-home',
      ariaLabel: 'Back inside the walls',
      onDown: () => {
        this.#sfx.unlock();
      },
      onTap: () => {
        if (this.#running) this.#fly('inside', 'button');
      },
    });
    this.#homeButton.hidden = true;
    element.append(this.#renderer.domElement, this.#stats, corner, this.#homeButton);
    // The card for the building tapped, at the bottom.
    this.#card = new CampCard(element, deps.game, deps.farmNow, {
      collect: (station) => {
        if (this.#running) this.#collectPile(station, 0, false);
      },
      crew: (station, change) => {
        if (this.#running) deps.game.assignWorker(station, change);
      },
      goIn: (station) => {
        if (!this.#running) return;
        deps.logger.log('camp3d.goIn', { station });
        deps.onStationTap(station);
      },
      down: () => {
        this.#sfx.unlock();
      },
    });
    this.#panel = new WarchestPanel(element, {
      onClose: () => {
        deps.onWarchestClose();
      },
      keep: {
        items: workerInputs(deps.game.data),
        step: deps.game.data.workers.minimumStep,
        minimum: (item) => deps.game.minimum(item),
        change: (item, change) => {
          deps.game.setMinimum(item, deps.game.minimum(item) + change);
        },
      },
    });
    this.#sfx.load(SOUNDS);
    element.dataset.state = 'loading';
    element.dataset.view = this.#view;
    element.addEventListener('pointerdown', () => {
      this.#sfx.unlock();
    });
    this.#listen(this.#renderer.domElement);
    new ResizeObserver(() => {
      this.#resize();
    }).observe(element);
    this.#resize();
    deps.game.onChange(() => {
      if (!this.#running) return;
      this.#refreshWork();
      this.#panel.update(warchestRows(deps.game.data, deps.game.inventory));
    });
    // The display face arriving widens the bubbles: placed again, or one kept at the screen's edge
    // was measured narrow and ran off it.
    document.fonts.addEventListener('loadingdone', () => {
      this.#placedKey = '';
    });
  }

  static async create(element: HTMLElement, deps: Camp3DDeps): Promise<Camp3DView> {
    const view = new Camp3DView(element, deps);
    await view.#build();
    return view;
  }

  // ScreenView

  start(): void {
    restoreContext(this.#renderer);
    this.#running = true;
    // Debug → Graphics changed while away: built again for the new tier.
    if (this.#deps.graphics.tier !== this.#tier) void this.#build();
    this.#resize();
    // Levels, piles and crews may have changed in the station.
    this.#refreshWork();
    this.#timer.reset();
    this.#frames = [];
    this.#renderer.setAnimationLoop((time) => {
      this.#tick(time);
    });
  }

  stop(): void {
    this.#running = false;
    this.#renderer.setAnimationLoop(null);
    for (const id of this.#touches.keys()) releasePointer(this.#renderer.domElement, id);
    this.#touches.clear();
    this.#gesture = undefined;
    this.#tapAt = undefined;
    this.#glide = [0, 0];
    this.#landFlight();
    this.#zoomGoal = this.#zoom;
    this.#zoomAnchor = undefined;
    this.#collect?.settle();
    if (this.#bubbles) this.#bubbles.pouring = false;
    this.#select(undefined);
    this.#pouredSkills.clear();
    this.#panel.hide();
    this.#logFrames('leave');
    releaseContext(this.#renderer, this.#deps.logger, 'camp3d');
  }

  /** The bubbles, the card and the heaps, for the piles, crews and levels now. */
  #refreshWork(): void {
    const { game } = this.#deps;
    // A bubble come or gone: placed again (kept clear of the edges) on the next frame.
    if (this.#bubbles?.refresh()) this.#placedKey = '';
    this.#card.refresh();
    const piles = this.#built?.layout.taps.map((tap) => game.pile(tap.station)) ?? [];
    const all = collectAllShown(piles);
    if (this.#collectAllButton.hidden === all) {
      this.#collectAllButton.hidden = !all;
      // The bubbles keep clear of it: placed again.
      this.#placedKey = '';
    }
    this.#collect?.setHeaps(
      new Map(this.#built?.layout.taps.map((tap) => [tap.station, game.pile(tap.station)])),
    );
  }

  // The warchest

  /** Bursts the warchest panel out of the keep's chest (or the button, if the keep's off screen). */
  openWarchest(): void {
    const chest = this.#built?.layout.keep.chest.at;
    const canvas = this.#renderer.domElement.getBoundingClientRect();
    const onScreen = chest ? this.#project(chest) : undefined;
    const button = this.#chestButton.getBoundingClientRect();
    const from =
      onScreen && onScreen[0] >= 0 && onScreen[0] <= canvas.width && onScreen[1] >= 0
        ? { x: canvas.left + onScreen[0], y: canvas.top + onScreen[1] }
        : { x: button.left + button.width / 2, y: button.top + button.height / 2 };
    const { game } = this.#deps;
    this.#panel.open(warchestRows(game.data, game.inventory), from);
    this.#element.dataset.warchest = 'open';
  }

  /** Folds the warchest panel back away. */
  closeWarchest(): void {
    this.#panel.close();
    this.#element.dataset.warchest = 'closed';
  }

  // Collecting

  /** Collects a station's pile and pours it into the keep's chest, `delay` s from now. */
  #collectPile(station: string, delay: number, all: boolean): Stack[] {
    const { game } = this.#deps;
    const { items } = game.collect(station);
    if (items.length === 0) return items;
    this.#collect?.pour(station, items, delay);
    if (this.#bubbles) this.#bubbles.pouring = true;
    const skill = game.data.stations.find((one) => one.id === station)?.skill;
    if (skill) this.#pouredSkills.add(skill);
    if (!all) this.#deps.logger.log('camp3d.collect', { station, items });
    return items;
  }

  /** The gate's bubble: every outside station's pile, poured in over the gate one after another. */
  #collectOutside(): void {
    const { game, logger } = this.#deps;
    const stagger = game.data.camp.collect.allStagger;
    const stations: string[] = [];
    for (const station of this.#outside) {
      if (!game.pile(station).some((stack) => stack.count > 0)) continue;
      this.#collectPile(station, stations.length * stagger, true);
      stations.push(station);
    }
    logger.log('camp3d.collectGate', { stations });
  }

  #collectAll(): void {
    const { game, logger } = this.#deps;
    const stagger = game.data.camp.collect.allStagger;
    const stations: string[] = [];
    for (const tap of this.#built?.layout.taps ?? []) {
      if (!game.pile(tap.station).some((stack) => stack.count > 0)) continue;
      this.#collectPile(tap.station, stations.length * stagger, true);
      stations.push(tap.station);
    }
    logger.log('camp3d.collectAll', { stations });
  }

  /** A piece lands in the chest: a thunk and a buzz (the bump is the pour's own). */
  #landed(): void {
    this.#sfx.play(`log-in-${String(1 + Math.floor(Math.random() * 3))}`, 0.4, Math.random() * 300);
    this.#deps.haptics.pulse(this.#deps.game.data.workers.pour.buzzMs);
  }

  /** The last piece is in: the latch, and any level-up the collected XP brought. */
  #settled(): void {
    this.#sfx.play('chest-latch', 0.5);
    if (this.#bubbles) this.#bubbles.pouring = false;
    for (const skill of this.#pouredSkills) this.#deps.levelReveal.afterRound(skill);
    this.#pouredSkills.clear();
  }

  async #build(): Promise<void> {
    const tier = this.#deps.graphics.tier;
    this.#tier = tier;
    const { data } = this.#deps.game;
    const { camp } = data;
    const element = this.#element;
    element.dataset.state = 'loading';
    element.dataset.tier = tier;
    const started = performance.now();
    // The roofs of the stations with workers lift when their piles are collected.
    const lifting = new Set(
      data.stations.filter((one) => hasJob(data, one.id)).map((one) => one.id),
    );
    const built = await buildCampScene(
      camp,
      campPlanFor(data),
      tier,
      Math.min(4, this.#renderer.capabilities.getMaxAnisotropy()),
      lifting,
    );
    this.#built?.dispose();
    this.#built = built;
    this.#bubbles?.dispose();
    this.#bubbles = new CampBubbles(
      element,
      this.#deps.game,
      [
        ...built.layout.taps.map((tap) => ({
          key: tap.station,
          sign: tap.sign,
          stations: [tap.station],
        })),
        { key: GATE, sign: built.layout.gate.tap.sign, stations: [...this.#outside] },
      ],
      {
        collect: (key) => {
          if (!this.#running) return;
          if (key === GATE) this.#collectOutside();
          else this.#collectPile(key, 0, false);
        },
        down: () => {
          this.#sfx.unlock();
        },
      },
      [this.#chestButton, this.#collectAllButton, this.#homeButton],
    );
    this.#bubbles.shown = this.#shownKeys();
    this.#selection?.dispose();
    this.#selection = new CampSelection(built.scene, built.layout, built.groundOrder);
    this.#select(undefined);
    this.#collect?.dispose();
    this.#collect = new CampCollect(this.#deps.game.data, built, {
      land: () => {
        this.#landed();
      },
      settled: () => {
        this.#settled();
      },
    });
    this.#refreshWork();
    this.#placedKey = '';
    this.#renderer.shadowMap.enabled = camp.tiers[tier].shadows;
    this.#renderer.shadowMap.needsUpdate = true;
    // Draw once now, so the costs are known and the first frame is ready to show.
    this.#place();
    built.animate(0);
    this.#renderer.render(built.scene, this.#camera);
    this.#placeBubbles();
    const info = this.#renderer.info.render;
    this.#costs = { drawCalls: info.calls, triangles: info.triangles };
    const memory = built.measure();
    const ms = Math.round(performance.now() - started);
    Object.assign(element.dataset, {
      state: 'ready',
      drawCalls: String(info.calls),
      triangles: String(info.triangles),
      textureMb: String(memory.textureMB),
    });
    this.#deps.logger.log('camp3d.load', {
      tier,
      ms,
      drawCalls: info.calls,
      triangles: info.triangles,
      textureMB: memory.textureMB,
      geometryMB: memory.geometryMB,
      meshes: memory.meshes,
      stakes: built.layout.stakes.length,
      fires: built.layout.fires.length,
      pixelRatio: this.#renderer.getPixelRatio(),
    });
    this.#showStats(undefined);
  }

  #tick(time: number): void {
    this.#timer.update(time);
    const dt = this.#timer.getDelta();
    const ms = dt * 1000;
    const built = this.#built;
    if (!built) return;
    if (ms > 0 && ms < 1000) {
      this.#frames.push(ms);
      this.#readoutFrames.push(ms);
      // A calm frame (no pan or zoom) tells the graphics tier how this phone copes.
      const calm =
        !this.#flight &&
        !this.#gesture?.panning &&
        !this.#gesture?.pinched &&
        this.#glide[0] === 0 &&
        this.#glide[1] === 0 &&
        this.#zoom === this.#zoomGoal;
      if (calm) this.#deps.graphics.sample(ms);
    }
    const step = Math.min(dt, 0.1);
    this.#stepFlight(step);
    this.#stepZoom(step);
    this.#stepGlide(step);
    this.#place();
    built.animate(time / 1000);
    this.#collect?.animate(time / 1000);
    this.#selection?.animate(time / 1000);
    // The farm's countdown ticks on its card.
    if (time - this.#ripeAt > RIPE_TICK_MS) {
      this.#ripeAt = time;
      this.#card.refresh();
    }
    this.#renderer.render(built.scene, this.#camera);
    this.#placeBubbles();
    const info = this.#renderer.info.render;
    this.#costs = { drawCalls: info.calls, triangles: info.triangles };
    if (time - this.#readoutAt > READOUT_MS) {
      this.#readoutAt = time;
      const summary = summariseFrames(this.#readoutFrames);
      this.#readoutFrames = [];
      this.#showStats(summary.fps);
    }
    if (this.#frames.length >= LOG_FRAMES) this.#logFrames('running');
  }

  #showStats(fps: number | undefined): void {
    const tier = this.#tier === 'high' ? 'High' : 'Low';
    const rate = fps === undefined ? '' : ` · ${String(fps)} fps`;
    this.#stats.textContent =
      `3D camp · ${tier}${rate} · ${String(this.#costs.drawCalls)} draws · ` +
      `${(this.#costs.triangles / 1000).toFixed(0)}k tris`;
  }

  #logFrames(why: 'running' | 'leave'): void {
    if (this.#frames.length < 30) {
      this.#frames = [];
      return;
    }
    this.#deps.logger.log('camp3d.frames', {
      why,
      tier: this.#tier,
      zoom: Math.round(this.#zoom * 100) / 100,
      ...summariseFrames(this.#frames),
      ...this.#costs,
    });
    this.#frames = [];
  }

  /** The camera's rules, with the pan of the view it's in (or flying to). */
  #rules() {
    const { camera } = this.#deps.game.data.camp;
    return { ...camera, pan: viewRules(this.#deps.game.data, this.#view).pan };
  }

  // The views

  /**
   * The keys of the bubbles the view shows: its stations', and inside, the gate's (outside, each
   * outside station has its own).
   */
  #shownKeys(): ReadonlySet<string> {
    const keys = new Set<string>(this.#view === 'inside' ? [GATE] : []);
    for (const tap of this.#built?.layout.taps ?? []) {
      if (shownIn(this.#view, tap.station, this.#outside)) keys.add(tap.station);
    }
    return keys;
  }

  /** Flies the camera to a view's start, zoomed all the way out. `by` says what asked (logged). */
  #fly(view: CampView, by: 'gate' | 'button' | 'back'): void {
    if (view === this.#view && !this.#flight) return;
    this.#select(undefined);
    this.#glide = [0, 0];
    this.#zoomAnchor = undefined;
    this.#view = view;
    const to = { target: viewRules(this.#deps.game.data, view).start, zoom: 1 };
    this.#flight = { from: { target: [...this.#target], zoom: this.#zoom }, to, t: 0 };
    this.#zoomGoal = 1;
    this.#element.dataset.view = 'flying';
    this.#homeButton.hidden = view === 'inside';
    if (this.#bubbles) {
      this.#bubbles.flying = true;
      this.#bubbles.shown = this.#shownKeys();
    }
    this.#refreshWork();
    this.#deps.logger.log('camp3d.fly', { to: view, by });
  }

  /** The flight on by `dt` s; it lands at the end. */
  #stepFlight(dt: number): void {
    const flight = this.#flight;
    if (!flight) return;
    flight.t += dt / this.#deps.game.data.camp.camera.fly.seconds;
    const at = flightAt(flight.from, flight.to, flight.t);
    this.#target = at.target;
    this.#zoom = at.zoom;
    this.#zoomGoal = at.zoom;
    if (flight.t >= 1) this.#landFlight();
  }

  /** Ends a flight where it was going (a tap skips it there). */
  #landFlight(): void {
    const flight = this.#flight;
    if (!flight) return;
    this.#flight = undefined;
    this.#target = [...flight.to.target];
    this.#zoom = flight.to.zoom;
    this.#zoomGoal = flight.to.zoom;
    this.#element.dataset.view = this.#view;
    if (this.#bubbles) this.#bubbles.flying = false;
    this.#placedKey = '';
  }

  /**
   * Keeps the bubbles off taps till the tap that skipped a flight is over: its click comes after
   * the flight has landed, and would land on a bubble now under the finger. Released as that click
   * starts (the click's target is already picked by then), or after `SKIP_HOLD_MS` if none comes.
   */
  #holdBubbles(): void {
    const bubbles = this.#bubbles;
    if (!bubbles) return;
    bubbles.inert = true;
    const release = (): void => {
      window.removeEventListener('click', release, true);
      window.clearTimeout(timer);
      bubbles.inert = false;
    };
    const timer = window.setTimeout(release, SKIP_HOLD_MS);
    window.addEventListener('click', release, true);
  }

  /**
   * The phone's back at the camp: past the walls, it flies home and says so (true); inside, it's
   * the shell's to ask about leaving the game (false).
   */
  goHome(): boolean {
    if (!this.#running || this.#view === 'inside') return false;
    this.#fly('inside', 'back');
    return true;
  }

  /** The camera, where it looks from for the target and the zoom. */
  #place(): void {
    const [x, y, z] = cameraPosition(this.#rules(), this.#target, this.#fitDistance * this.#zoom);
    this.#camera.position.set(x, y, z);
    this.#camera.lookAt(this.#target[0], 0, this.#target[1]);
    this.#camera.updateMatrixWorld();
  }

  /** The bubbles over their buildings, and the tap boxes on the element: when the camera's moved. */
  #placeBubbles(): void {
    const key = `${this.#target.join(',')},${String(this.#fitDistance * this.#zoom)}`;
    if (key === this.#placedKey) return;
    this.#placedKey = key;
    const boxes = this.#screenBoxes();
    const bubbles = this.#bubbles;
    if (bubbles) {
      const canvas = this.#renderer.domElement;
      bubbles.place((at) => this.#project(at), boxes, canvas.clientWidth, canvas.clientHeight);
    }
    // For the e2e tests: where each station's tap box is now.
    this.#element.dataset.zoom = this.#zoom.toFixed(2);
    this.#element.dataset.taps = JSON.stringify(
      boxes.map(({ station, left, top, right, bottom }) => ({
        station,
        left: Math.round(left),
        top: Math.round(top),
        right: Math.round(right),
        bottom: Math.round(bottom),
      })),
    );
  }

  /** Where a point in the scene is on the screen (CSS px in the canvas), if it's in front. */
  #project(at: readonly [number, number, number]): [number, number] | undefined {
    const point = this.#point.set(at[0], at[1], at[2]).project(this.#camera);
    if (point.z > 1) return undefined;
    const canvas = this.#renderer.domElement;
    return [((point.x + 1) / 2) * canvas.clientWidth, ((1 - point.y) / 2) * canvas.clientHeight];
  }

  #resize(): void {
    const { clientWidth: width, clientHeight: height } = this.#element;
    if (width === 0 || height === 0) return;
    this.#renderer.setSize(width, height);
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
    this.#fitDistance = cameraDistance(this.#rules(), width / height);
    this.#place();
    this.#placedKey = '';
  }

  // Input

  /** Where on the ground (y = 0) the screen point (CSS px in the canvas) is, if it looks at it. */
  #groundAt(x: number, y: number): THREE.Vector3 | undefined {
    const canvas = this.#renderer.domElement;
    const ndc = new THREE.Vector2(
      (x / canvas.clientWidth) * 2 - 1,
      -(y / canvas.clientHeight) * 2 + 1,
    );
    this.#raycaster.setFromCamera(ndc, this.#camera);
    return this.#raycaster.ray.intersectPlane(this.#ground, new THREE.Vector3()) ?? undefined;
  }

  #local(event: { clientX: number; clientY: number }): Touch {
    const rect = this.#renderer.domElement.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  /** The point between the fingers down (or the one finger), and how far apart two are. */
  #between(): { at: Touch; gap: number } {
    const [a, b] = [...this.#touches.values()];
    if (!a) return { at: [0, 0], gap: 0 };
    if (!b) return { at: a, gap: 0 };
    return {
      at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      gap: Math.hypot(a[0] - b[0], a[1] - b[1]),
    };
  }

  /** Moves the target so the ground `grab` is under the screen point `at` again (clamped). */
  #keepUnder(grab: THREE.Vector3, at: Touch): void {
    this.#place();
    const under = this.#groundAt(at[0], at[1]);
    if (!under) return;
    this.#target = clampTarget(
      this.#rules(),
      [this.#target[0] + grab.x - under.x, this.#target[1] + grab.z - under.z],
      this.#zoom,
    );
    this.#place();
  }

  /** The gesture starts again from the fingers down now (a finger added or lifted mid-gesture). */
  #regrab(): void {
    const gesture = this.#gesture;
    if (!gesture) return;
    const { at, gap } = this.#between();
    gesture.grab = this.#groundAt(at[0], at[1]);
    gesture.pinch = this.#touches.size >= 2 ? { gap, zoom: this.#zoom } : undefined;
    gesture.samples = [{ t: performance.now() / 1000, at: [...this.#target] }];
  }

  #listen(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', (event) => {
      if (!this.#running || this.#touches.size >= 2) return;
      // A touch mid-flight lands it at once, and is no tap or pan of its own.
      if (this.#flight) {
        this.#deps.logger.log('camp3d.flySkip', { t: Math.round(this.#flight.t * 100) / 100 });
        this.#landFlight();
        this.#holdBubbles();
        return;
      }
      if (!capturePointer(canvas, event.pointerId)) return;
      const at = this.#local(event);
      this.#touches.set(event.pointerId, at);
      this.#tapAt = undefined;
      this.#glide = [0, 0];
      // A finger takes over from a wheel's zoom where it is.
      this.#zoomGoal = this.#zoom;
      this.#zoomAnchor = undefined;
      if (!this.#gesture) {
        this.#gesture = {
          startX: at[0],
          startY: at[1],
          grab: undefined,
          panning: false,
          pinched: false,
          pinch: undefined,
          samples: [],
        };
      }
      // A second finger: a pinch, never a tap.
      if (this.#touches.size >= 2) this.#gesture.pinched = true;
      this.#regrab();
    });
    canvas.addEventListener('pointermove', (event) => {
      const gesture = this.#gesture;
      if (!gesture || !this.#touches.has(event.pointerId)) return;
      const local = this.#local(event);
      this.#touches.set(event.pointerId, local);
      const tapPx = this.#rules().tapPx;
      const still = Math.hypot(local[0] - gesture.startX, local[1] - gesture.startY) < tapPx;
      if (!gesture.panning && !gesture.pinched && still) return;
      gesture.panning = true;
      const { at, gap } = this.#between();
      if (gesture.pinch) {
        // Fingers apart, nearer: at once (no ease), so it stays with the fingers.
        this.#zoom = pinchZoom(this.#rules(), gesture.pinch.zoom, gesture.pinch.gap, gap);
        this.#zoomGoal = this.#zoom;
      }
      // Keep the grabbed ground under the finger (or between the two).
      if (gesture.grab) this.#keepUnder(gesture.grab, at);
      gesture.samples.push({ t: performance.now() / 1000, at: [...this.#target] });
      if (gesture.samples.length > 12) gesture.samples.shift();
    });
    const release = (event: PointerEvent, cancelled: boolean): void => {
      const gesture = this.#gesture;
      if (!gesture || !this.#touches.has(event.pointerId)) return;
      releasePointer(canvas, event.pointerId);
      this.#touches.delete(event.pointerId);
      if (this.#touches.size > 0) {
        // One of two lifted: the other pans on from where it is.
        this.#regrab();
        return;
      }
      this.#gesture = undefined;
      if (gesture.pinched) {
        this.#logZoom('pinch');
        return;
      }
      if (gesture.panning) {
        this.#glide = panVelocity(gesture.samples, FLING_WINDOW);
        return;
      }
      // Not opened yet: the tap's click is still to come, and it would land on whatever is
      // under the finger once the station shows (its card's Back to camp, say). The click opens it.
      if (!cancelled) this.#tapAt = [gesture.startX, gesture.startY];
    };
    canvas.addEventListener('pointerup', (event) => {
      release(event, false);
    });
    canvas.addEventListener('pointercancel', (event) => {
      release(event, true);
    });
    // A tap ends with its click (after pointerup): the station opens on that, so the click is spent
    // here, on the camp, and never reaches the station's screen (#64's white screens). A click with
    // no tap before it (after a pan or a pinch, a mouse's drag) does nothing.
    canvas.addEventListener('click', () => {
      const at = this.#tapAt;
      this.#tapAt = undefined;
      if (at && this.#running) this.#tap(at[0], at[1]);
    });
    // A mouse wheel zooms round the pointer, eased.
    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        if (!this.#running || this.#gesture) return;
        const [x, y] = this.#local(event);
        const ground = this.#groundAt(x, y);
        this.#zoomAnchor = ground ? { x, y, ground } : undefined;
        this.#zoomGoal = wheelZoom(this.#rules(), this.#zoomGoal, event.deltaY);
      },
      { passive: false },
    );
  }

  /** Eases a wheel's zoom on, keeping the ground under the pointer there. */
  #stepZoom(dt: number): void {
    if (this.#zoom === this.#zoomGoal) return;
    this.#zoom = easeZoom(this.#rules(), this.#zoom, this.#zoomGoal, dt);
    const anchor = this.#zoomAnchor;
    if (anchor) this.#keepUnder(anchor.ground, [anchor.x, anchor.y]);
    else this.#target = clampTarget(this.#rules(), this.#target, this.#zoom);
    if (this.#zoom === this.#zoomGoal) {
      this.#zoomAnchor = undefined;
      this.#logZoom('wheel');
    }
  }

  #logZoom(by: 'pinch' | 'wheel'): void {
    this.#deps.logger.log('camp3d.zoom', {
      by,
      zoom: Math.round(this.#zoom * 100) / 100,
      target: this.#target.map((value) => Math.round(value * 10) / 10),
    });
  }

  #stepGlide(dt: number): void {
    if (this.#gesture || (this.#glide[0] === 0 && this.#glide[1] === 0)) return;
    const rules = this.#rules();
    const free: Vec2 = [
      this.#target[0] + this.#glide[0] * dt,
      this.#target[1] + this.#glide[1] * dt,
    ];
    this.#target = clampTarget(rules, free, this.#zoom);
    const slowed = glideVelocity(rules, this.#glide, dt);
    // Against the pan's edge, that way's speed is gone.
    this.#glide = [
      this.#target[0] === free[0] ? slowed[0] : 0,
      this.#target[1] === free[1] ? slowed[1] : 0,
    ];
    if (Math.hypot(this.#glide[0], this.#glide[1]) < GLIDE_STOP) this.#glide = [0, 0];
  }

  /** Each station's tap box as it shows on the screen now, and the keep's (by its building's id). */
  #screenBoxes(): ScreenBox[] {
    const built = this.#built;
    if (!built) return [];
    const canvas = this.#renderer.domElement;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const point = new THREE.Vector3();
    const { keep, gate } = built.layout;
    const keepTap = { station: this.#deps.game.data.camp.keep.building, ...keep };
    const gateTap = { station: GATE, ...gate.tap };
    // The view's stations, the gate, and the keep inside the walls.
    const taps = [
      ...built.layout.taps.filter((tap) => shownIn(this.#view, tap.station, this.#outside)),
      gateTap,
      ...(this.#view === 'inside' ? [keepTap] : []),
    ];
    return taps.map((tap) => {
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const x of [tap.min[0], tap.max[0]]) {
        for (const z of [tap.min[1], tap.max[1]]) {
          for (const y of [0, tap.height]) {
            point.set(x, y, z).project(this.#camera);
            // Behind the camera (zoomed in, the camp's front is): it would land mirrored.
            if (point.z > 1) continue;
            const sx = ((point.x + 1) / 2) * width;
            const sy = ((1 - point.y) / 2) * height;
            left = Math.min(left, sx);
            right = Math.max(right, sx);
            top = Math.min(top, sy);
            bottom = Math.max(bottom, sy);
          }
        }
      }
      // Wholly behind the camera: nowhere on the screen, so nothing taps it or shows its sign.
      if (left > right) return { station: tap.station, ...OFF_SCREEN };
      return { station: tap.station, left, top, right, bottom };
    });
  }

  /**
   * A tap on the camp (not on a bubble or a button, which take their own): the keep opens the
   * warchest; a building picks it, raising its card; anywhere else lets the card sink away.
   */
  #tap(x: number, y: number): void {
    const station = pickStation(this.#screenBoxes(), x, y, this.#rules().snapPx);
    this.#deps.logger.log('camp3d.tap', {
      station: station ?? null,
      x: Math.round(x),
      y: Math.round(y),
      zoom: Math.round(this.#zoom * 100) / 100,
    });
    if (station === this.#deps.game.data.camp.keep.building) {
      this.#select(undefined);
      this.#deps.onWarchestTap();
      return;
    }
    // The gate: out past the walls, or home again.
    if (station === GATE) {
      this.#fly(this.#view === 'inside' ? 'outside' : 'inside', 'gate');
      return;
    }
    this.#select(station);
  }

  /** Picks a station's building (its ring and its card), or none. */
  #select(station: string | undefined): void {
    if (station === this.#card.station) return;
    this.#card.show(station);
    this.#selection?.select(station);
    this.#element.dataset.selected = station ?? '';
    if (station) this.#deps.logger.log('camp3d.select', { station });
  }

  /** Each station's tap box on the screen now, for tests (CSS px in the canvas). */
  get tapBoxes(): ScreenBox[] {
    return this.#screenBoxes();
  }
}
