import * as THREE from 'three';
import { gpuOf } from '../../app/deviceHints';
import { capturePointer, releasePointer } from '../../app/pointer';
import type { ScreenView } from '../../app/screen';
import { releaseContext, restoreContext } from '../../app/trouble';
import type { EventLogger, Game, GraphicsSettings, GraphicsTier } from '../../core';
import {
  cameraDistance,
  cameraPosition,
  clampTarget,
  glideVelocity,
  panVelocity,
  type Vec2,
} from '../logic/camera';
import { summariseFrames } from '../logic/frames';
import { pickStation, type ScreenBox } from '../logic/pick';
import { buildCampScene, type CampScene } from './campScene';
import './camp3d.css';

// The castle camp (C1a, behind Debug → Camp: 3D while it's a preview): the diorama of your castle,
// seen from above the gate. A one-finger drag pans it (the ground under the finger stays under it),
// clamped to the camp, and a fling glides on. A tap on a building opens its station. A line at the
// bottom says what it costs to draw (the tier, frames a second, draw calls, triangles), and it's
// logged: `camp3d.load` once built, `camp3d.frames` every few hundred frames and on leaving.

export interface Camp3DDeps {
  game: Game;
  logger: EventLogger;
  graphics: GraphicsSettings;
  /** A building was tapped: open its station. */
  onStationTap: (stationId: string) => void;
}

/** Frames per `camp3d.frames` log, and how often the readout's frames a second refresh (ms). */
const LOG_FRAMES = 600;
const READOUT_MS = 500;
/** How far back the pan's speed is judged when a drag lets go (s). */
const FLING_WINDOW = 0.1;
/** Slower than this (m/s), a glide stops. */
const GLIDE_STOP = 0.05;

export class Camp3DView implements ScreenView {
  readonly #element: HTMLElement;
  readonly #deps: Camp3DDeps;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #camera: THREE.PerspectiveCamera;
  readonly #stats: HTMLElement;
  readonly #timer = new THREE.Timer();
  readonly #raycaster = new THREE.Raycaster();
  readonly #ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  #built: CampScene | undefined;
  #tier: GraphicsTier;
  #target: Vec2;
  #distance = 60;
  #running = false;
  #drag:
    | {
        pointerId: number;
        startX: number;
        startY: number;
        grab: THREE.Vector3 | undefined;
        panning: boolean;
        samples: { t: number; at: Vec2 }[];
      }
    | undefined;
  #glide: Vec2 = [0, 0];
  /** Where a tap (no pan) let go, until its click opens what's there. */
  #tapAt: [number, number] | undefined;
  /** The camera the element's tap boxes were last written for. */
  #tapsKey = '';
  #frames: number[] = [];
  #readoutFrames: number[] = [];
  #readoutAt = 0;
  #costs = { drawCalls: 0, triangles: 0 };

  private constructor(element: HTMLElement, deps: Camp3DDeps) {
    this.#element = element;
    this.#deps = deps;
    const camp = deps.game.data.camp;
    this.#tier = deps.graphics.tier;
    const look = camp.tiers[this.#tier];
    this.#target = [...camp.camera.start];
    this.#renderer = new THREE.WebGLRenderer({ antialias: look.antialias });
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, look.pixelRatio));
    this.#renderer.shadowMap.type = THREE.PCFShadowMap;
    this.#renderer.domElement.className = 'camp3d-canvas';
    deps.graphics.noteGpu(gpuOf(this.#renderer.getContext()).gpu);
    this.#camera = new THREE.PerspectiveCamera(camp.camera.fov, 1, 1, 400);
    this.#stats = document.createElement('p');
    this.#stats.className = 'camp3d-stats';
    this.#stats.setAttribute('role', 'status');
    element.append(this.#renderer.domElement, this.#stats);
    element.dataset.state = 'loading';
    this.#listen(this.#renderer.domElement);
    new ResizeObserver(() => {
      this.#resize();
    }).observe(element);
    this.#resize();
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
    this.#timer.reset();
    this.#frames = [];
    this.#renderer.setAnimationLoop((time) => {
      this.#tick(time);
    });
  }

  stop(): void {
    this.#running = false;
    this.#renderer.setAnimationLoop(null);
    this.#drag = undefined;
    this.#tapAt = undefined;
    this.#glide = [0, 0];
    this.#logFrames('leave');
    releaseContext(this.#renderer, this.#deps.logger, 'camp3d');
  }

  async #build(): Promise<void> {
    const tier = this.#deps.graphics.tier;
    this.#tier = tier;
    const { camp } = this.#deps.game.data;
    const element = this.#element;
    element.dataset.state = 'loading';
    element.dataset.tier = tier;
    const started = performance.now();
    const built = await buildCampScene(
      camp,
      tier,
      Math.min(4, this.#renderer.capabilities.getMaxAnisotropy()),
    );
    this.#built?.dispose();
    this.#built = built;
    this.#renderer.shadowMap.enabled = camp.tiers[tier].shadows;
    this.#renderer.shadowMap.needsUpdate = true;
    // Draw once now, so the costs are known and the first frame is ready to show.
    this.#place();
    this.#renderer.render(built.scene, this.#camera);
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
      // A calm frame (no pan) tells the graphics tier how this phone copes.
      if (!this.#drag?.panning && this.#glide[0] === 0 && this.#glide[1] === 0) {
        this.#deps.graphics.sample(ms);
      }
    }
    this.#stepGlide(Math.min(dt, 0.1));
    this.#place();
    this.#renderer.render(built.scene, this.#camera);
    this.#noteTaps();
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
      `3D camp preview · ${tier}${rate} · ${String(this.#costs.drawCalls)} draws · ` +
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
      ...summariseFrames(this.#frames),
      ...this.#costs,
    });
    this.#frames = [];
  }

  /** The camera, where it looks from for the target. */
  #place(): void {
    const rules = this.#deps.game.data.camp.camera;
    const [x, y, z] = cameraPosition(rules, this.#target, this.#distance);
    this.#camera.position.set(x, y, z);
    this.#camera.lookAt(this.#target[0], 0, this.#target[1]);
    this.#camera.updateMatrixWorld();
  }

  #resize(): void {
    const { clientWidth: width, clientHeight: height } = this.#element;
    if (width === 0 || height === 0) return;
    this.#renderer.setSize(width, height);
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
    this.#distance = cameraDistance(this.#deps.game.data.camp.camera, width / height);
    this.#place();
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

  #local(event: PointerEvent): [number, number] {
    const rect = this.#renderer.domElement.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  #listen(canvas: HTMLCanvasElement): void {
    const rules = this.#deps.game.data.camp.camera;
    canvas.addEventListener('pointerdown', (event) => {
      if (this.#drag || !this.#running) return;
      if (!capturePointer(canvas, event.pointerId)) return;
      const [x, y] = this.#local(event);
      this.#tapAt = undefined;
      this.#glide = [0, 0];
      this.#drag = {
        pointerId: event.pointerId,
        startX: x,
        startY: y,
        grab: this.#groundAt(x, y),
        panning: false,
        samples: [{ t: performance.now() / 1000, at: [...this.#target] }],
      };
    });
    canvas.addEventListener('pointermove', (event) => {
      const drag = this.#drag;
      if (drag?.pointerId !== event.pointerId) return;
      const [x, y] = this.#local(event);
      if (!drag.panning && Math.hypot(x - drag.startX, y - drag.startY) < rules.tapPx) return;
      drag.panning = true;
      if (!drag.grab) return;
      // Keep the grabbed ground under the finger: move by how far it's slid from it.
      const under = this.#groundAt(x, y);
      if (!under) return;
      this.#target = clampTarget(rules, [
        this.#target[0] + drag.grab.x - under.x,
        this.#target[1] + drag.grab.z - under.z,
      ]);
      this.#place();
      drag.samples.push({ t: performance.now() / 1000, at: [...this.#target] });
      if (drag.samples.length > 12) drag.samples.shift();
    });
    const release = (event: PointerEvent, cancelled: boolean): void => {
      const drag = this.#drag;
      if (drag?.pointerId !== event.pointerId) return;
      releasePointer(canvas, event.pointerId);
      this.#drag = undefined;
      if (drag.panning) {
        this.#glide = panVelocity(drag.samples, FLING_WINDOW);
        return;
      }
      // Not opened yet: the tap's click is still to come, and it would land on whatever is
      // under the finger once the station shows (its card's Back to camp, say). The click opens it.
      if (!cancelled) this.#tapAt = [drag.startX, drag.startY];
    };
    canvas.addEventListener('pointerup', (event) => {
      release(event, false);
    });
    canvas.addEventListener('pointercancel', (event) => {
      release(event, true);
    });
    // A tap ends with its click (after pointerup): the station opens on that, so the click is spent
    // here, on the camp, and never reaches the station's screen (#64's white screens). A click with
    // no tap before it (after a pan, a mouse's) does nothing.
    canvas.addEventListener('click', () => {
      const at = this.#tapAt;
      this.#tapAt = undefined;
      if (at && this.#running) this.#tap(at[0], at[1]);
    });
  }

  #stepGlide(dt: number): void {
    if (this.#drag || (this.#glide[0] === 0 && this.#glide[1] === 0)) return;
    const rules = this.#deps.game.data.camp.camera;
    const free: Vec2 = [
      this.#target[0] + this.#glide[0] * dt,
      this.#target[1] + this.#glide[1] * dt,
    ];
    this.#target = clampTarget(rules, free);
    const slowed = glideVelocity(rules, this.#glide, dt);
    // Against the pan's edge, that way's speed is gone.
    this.#glide = [
      this.#target[0] === free[0] ? slowed[0] : 0,
      this.#target[1] === free[1] ? slowed[1] : 0,
    ];
    if (Math.hypot(this.#glide[0], this.#glide[1]) < GLIDE_STOP) this.#glide = [0, 0];
  }

  /** Each station's tap box as it shows on the screen now. */
  #screenBoxes(): ScreenBox[] {
    const built = this.#built;
    if (!built) return [];
    const canvas = this.#renderer.domElement;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const point = new THREE.Vector3();
    return built.layout.taps.map((tap) => {
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const x of [tap.min[0], tap.max[0]]) {
        for (const z of [tap.min[1], tap.max[1]]) {
          for (const y of [0, tap.height]) {
            point.set(x, y, z).project(this.#camera);
            const sx = ((point.x + 1) / 2) * width;
            const sy = ((1 - point.y) / 2) * height;
            left = Math.min(left, sx);
            right = Math.max(right, sx);
            top = Math.min(top, sy);
            bottom = Math.max(bottom, sy);
          }
        }
      }
      return { station: tap.station, left, top, right, bottom };
    });
  }

  #tap(x: number, y: number): void {
    const rules = this.#deps.game.data.camp.camera;
    const station = pickStation(this.#screenBoxes(), x, y, rules.snapPx);
    this.#deps.logger.log('camp3d.tap', {
      station: station ?? null,
      x: Math.round(x),
      y: Math.round(y),
    });
    if (station) this.#deps.onStationTap(station);
  }

  /**
   * Each station's tap box on the screen, on the element for the e2e tests (CSS px in the canvas),
   * written again only when the camera has moved.
   */
  #noteTaps(): void {
    const key = `${this.#target.join(',')},${String(this.#distance)}`;
    if (key === this.#tapsKey) return;
    this.#tapsKey = key;
    this.#element.dataset.taps = JSON.stringify(
      this.#screenBoxes().map(({ station, left, top, right, bottom }) => ({
        station,
        left: Math.round(left),
        top: Math.round(top),
        right: Math.round(right),
        bottom: Math.round(bottom),
      })),
    );
  }

  /** Each station's tap box on the screen now, for tests (CSS px in the canvas). */
  get tapBoxes(): ScreenBox[] {
    return this.#screenBoxes();
  }
}
