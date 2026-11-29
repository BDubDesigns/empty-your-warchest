// The castle camp's camera, as numbers (no renderer): how far back it sits to fit the camp on any
// screen, where it is for what it looks at, the pan's limits, and the glide after a fling.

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

/** The point it looks at, kept within the pan's limits. */
export function clampTarget(rules: CameraRules, target: Vec2): Vec2 {
  const { min, max } = rules.pan;
  return [
    Math.min(max[0], Math.max(min[0], target[0])),
    Math.min(max[1], Math.max(min[1], target[1])),
  ];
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
