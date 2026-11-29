import * as THREE from 'three';
import { Rng } from '../../../core';

interface Clod {
  at: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  size: number;
  /** Seconds left in the air; it settles (and fades) on landing. */
  life: number;
  /** Where it stops falling (m). */
  floor: number;
  shade: number;
}

const GRAVITY = 9.8;

/**
 * Clods of dirt flying (only looks): off the shovel's blade onto the pile, kicked back into the
 * hole, or tumbling in ahead of a push. One instanced draw for them all, in the soil's colours;
 * `most` of them in the air at once (a graphics tier's). Seeded, so a replay looks the same too.
 */
export class Clods {
  readonly mesh: THREE.InstancedMesh;
  readonly #clods: Clod[] = [];
  readonly #rng = new Rng('farming:clods');
  readonly #matrix = new THREE.Matrix4();
  readonly #quaternion = new THREE.Quaternion();
  readonly #color = new THREE.Color();
  readonly #dark: THREE.Color;
  readonly #light: THREE.Color;
  #most: number;

  constructor(capacity: number, dark: string, light: string) {
    this.#dark = new THREE.Color(dark);
    this.#light = new THREE.Color(light);
    this.mesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.5, 0),
      new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
      Math.max(capacity, 1),
    );
    this.mesh.setColorAt(0, this.#dark);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.#most = capacity;
  }

  /** How many may be in the air at once (a graphics tier's). */
  setMost(most: number): void {
    this.#most = Math.min(most, this.mesh.instanceMatrix.count);
  }

  /**
   * Throws `count` clods from `from` toward `to` (landing round it, `spread` m about), arcing
   * `lift` m up; they stop at `floor` (m).
   */
  throw(
    from: THREE.Vector3,
    to: THREE.Vector3,
    count: number,
    spread: number,
    lift: number,
    floor: number,
  ): void {
    const rng = this.#rng;
    for (let index = 0; index < count; index++) {
      if (this.#clods.length >= this.#most) this.#clods.shift();
      const land = to
        .clone()
        .add(new THREE.Vector3(rng.range(-spread, spread), 0, rng.range(-spread, spread)));
      const time = 0.32 + rng.range(0, 0.18);
      const up = lift * rng.range(0.7, 1.3);
      // Up `up` and down onto `land` in `time` seconds.
      const velocity = new THREE.Vector3(
        (land.x - from.x) / time,
        (land.y - from.y + 0.5 * GRAVITY * time * time) / time + up * 0.5,
        (land.z - from.z) / time,
      );
      this.#clods.push({
        at: from.clone().add(new THREE.Vector3(rng.range(-0.03, 0.03), 0, rng.range(-0.03, 0.03))),
        velocity,
        spin: new THREE.Vector3(rng.range(-9, 9), rng.range(-9, 9), rng.range(-9, 9)),
        size: rng.range(0.018, 0.045),
        life: time + 0.6,
        floor: Math.min(floor, land.y),
        shade: rng.range(0, 1),
      });
    }
  }

  update(dt: number): void {
    let shown = 0;
    for (let index = this.#clods.length - 1; index >= 0; index--) {
      const clod = this.#clods[index];
      if (!clod) continue;
      clod.life -= dt;
      if (clod.life <= 0) {
        this.#clods.splice(index, 1);
        continue;
      }
      if (clod.at.y > clod.floor || clod.velocity.y > 0) {
        clod.velocity.y -= GRAVITY * dt;
        clod.at.addScaledVector(clod.velocity, dt);
        if (clod.at.y < clod.floor) {
          clod.at.y = clod.floor;
          clod.velocity.set(0, 0, 0);
        }
      }
    }
    for (const clod of this.#clods) {
      const fade = Math.min(clod.life / 0.3, 1);
      const spin = clod.spin.clone().multiplyScalar(clod.life);
      this.#quaternion.setFromEuler(new THREE.Euler(spin.x, spin.y, spin.z));
      const size = clod.size * fade;
      this.#matrix.compose(clod.at, this.#quaternion, new THREE.Vector3(size, size * 0.8, size));
      this.mesh.setMatrixAt(shown, this.#matrix);
      this.mesh.setColorAt(shown, this.#color.copy(this.#dark).lerp(this.#light, clod.shade));
      shown++;
    }
    this.mesh.count = shown;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear(): void {
    this.#clods.length = 0;
    this.mesh.count = 0;
  }
}

/**
 * The seeds going in (only looks): each drops from over the hole and lies where it lands, until
 * the dirt covers them.
 */
export class Seeds {
  readonly mesh: THREE.InstancedMesh;
  readonly #seeds: { at: THREE.Vector3; fall: number; floor: number; turn: number }[] = [];
  readonly #matrix = new THREE.Matrix4();

  constructor(color: string) {
    const geometry = new THREE.SphereGeometry(0.5, 8, 6);
    geometry.scale(0.55, 0.4, 1);
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ color }), 8);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }

  /** Drops a seed from `from` to land at `floor` m. */
  drop(from: THREE.Vector3, floor: number, turn: number): void {
    if (this.#seeds.length >= this.mesh.instanceMatrix.count) return;
    this.#seeds.push({ at: from.clone(), fall: 0, floor, turn });
  }

  update(dt: number): void {
    this.#seeds.forEach((seed, index) => {
      if (seed.at.y > seed.floor) {
        seed.fall += GRAVITY * dt;
        seed.at.y = Math.max(seed.at.y - seed.fall * dt, seed.floor);
      }
      this.#matrix.compose(
        seed.at,
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, seed.turn, 0.3)),
        new THREE.Vector3(0.05, 0.05, 0.05),
      );
      this.mesh.setMatrixAt(index, this.#matrix);
    });
    this.mesh.count = this.#seeds.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.#seeds.length = 0;
    this.mesh.count = 0;
  }
}
