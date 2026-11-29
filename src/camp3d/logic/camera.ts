// The castle camp's camera, as numbers (no renderer): how far back it sits to fit the camp on any
// screen, where it is for what it looks at, the pan's limits (looser zoomed in), the glide after a
// fling, and the zoom: a pinch's, a wheel's, and the ease toward it.

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

const DEG = Math.PI / 180;

export interface CameraRules {
  /** Vertical field of view and how far it looks down (degrees). */
  fov: number;
  pitch: number;
  /** The ground (x, z, m) that fits on the screen round what it looks at. */
  fit: readonly [number, number];
  pan: { min: readonly [number, number]; max: readonly [number, number] };
  /** The share of a glide's speed left after a second. */
  glide: number;
  zoom: ZoomRules;
}

/** How near it zooms (a share of the farthest distance), how fast it eases there, a wheel notch. */
export interface ZoomRules {
  min: number;
  ease: number;
  wheel: number;
  loosen: number;
}

/**
 * How far back the camera sits (m) so `fit` fits on a screen `aspect` (width over height) wide:
 * its width across the screen, its depth (foreshortened by the pitch) up it, whichever needs more.
 */
export function cameraDistance(rules: CameraRules, aspect: number): number {
  const halfV = (rules.fov * DEG) / 2;
  const halfH = Math.atan(Math.tan(halfV) * aspect);
  const forWidth = rules.fit[0] / 2 / Math.tan(halfH);
  const forDepth = (rules.fit[1] * Math.sin(rules.pitch * DEG)) / 2 / Math.tan(halfV);
  return Math.max(forWidth, forDepth);
}

/** Where the camera is to look at `target` (on the ground) from the gate side, `distance` back. */
export function cameraPosition(rules: CameraRules, target: Vec2, distance: number): Vec3 {
  const pitch = rules.pitch * DEG;
  return [target[0], Math.sin(pitch) * distance, target[1] + Math.cos(pitch) * distance];
}

/**
 * The pan's limits at `zoom` (1 the farthest): zoomed in, the screen shows less ground round the
 * target, so the target may go further for the screen's edges to reach as far as they do at 1
 * (by `zoom.loosen` of that). Never tighter than the data's `pan`.
 */
export function panLimits(rules: CameraRules, zoom: number): { min: Vec2; max: Vec2 } {
  const { min, max } = rules.pan;
  const shrink = Math.max(0, 1 - zoom) * rules.zoom.loosen;
  const dx = (rules.fit[0] / 2) * shrink;
  const dz = (rules.fit[1] / 2) * shrink;
  return { min: [min[0] - dx, min[1] - dz], max: [max[0] + dx, max[1] + dz] };
}

/** The point it looks at, kept within the pan's limits at `zoom`. */
export function clampTarget(rules: CameraRules, target: Vec2, zoom = 1): Vec2 {
  const { min, max } = panLimits(rules, zoom);
  return [
    Math.min(max[0], Math.max(min[0], target[0])),
    Math.min(max[1], Math.max(min[1], target[1])),
  ];
}

/** A zoom kept between the nearest (`zoom.min`) and the farthest (1, today's view). */
export function clampZoom(rules: CameraRules, zoom: number): number {
  return Math.min(1, Math.max(rules.zoom.min, zoom));
}

/**
 * A pinch's zoom: what it was when the fingers went down, times how far they've come together
 * (fingers apart is nearer). Clamped.
 */
export function pinchZoom(rules: CameraRules, from: number, startGap: number, gap: number): number {
  if (startGap <= 0 || gap <= 0) return from;
  return clampZoom(rules, (from * startGap) / gap);
}

/** A wheel's zoom: `zoom.wheel` nearer a notch (100 px) rolled forward (a negative delta). */
export function wheelZoom(rules: CameraRules, zoom: number, deltaY: number): number {
  return clampZoom(rules, zoom * Math.pow(1 - rules.zoom.wheel, -deltaY / 100));
}

/** The zoom shown, `dt` s on, eased toward `goal` (`zoom.ease` a second). Snaps when it's close. */
export function easeZoom(rules: CameraRules, shown: number, goal: number, dt: number): number {
  const next = shown + (goal - shown) * (1 - Math.exp(-rules.zoom.ease * dt));
  return Math.abs(goal - next) < 1e-4 ? goal : next;
}

/** A glide's velocity (m/s) after `dt` seconds more: it loses speed by `glide` a second. */
export function glideVelocity(rules: CameraRules, velocity: Vec2, dt: number): Vec2 {
  const keep = Math.pow(rules.glide, dt);
  return [velocity[0] * keep, velocity[1] * keep];
}

/**
 * The pan's velocity (m/s) from its recent moves (the time of each, s, and where it was):
 * from the oldest one within `window` s to the newest. Still, if none.
 */
export function panVelocity(samples: readonly { t: number; at: Vec2 }[], window: number): Vec2 {
  const last = samples[samples.length - 1];
  if (!last) return [0, 0];
  const first = samples.find((sample) => last.t - sample.t <= window);
  if (!first || last.t - first.t <= 0) return [0, 0];
  const dt = last.t - first.t;
  return [(last.at[0] - first.at[0]) / dt, (last.at[1] - first.at[1]) / dt];
}
