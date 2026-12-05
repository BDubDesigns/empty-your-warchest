import * as THREE from 'three';
import { Rng } from '../../core';
import type { Camp } from '../../data';
import { puffTexture } from './brew';

// Dust kicked up as a building's pieces land (C2a): soft puffs, a sprite each from a small pool
// (the oldest is reused when they run out), growing, drifting out and up and fading. Only looks,
// and only while something's being built: nothing is drawn when the pool's idle.

type DustLook = Camp['build']['dust'];

interface Puff {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  from: THREE.Vector3;
  drift: THREE.Vector3;
  age: number;
}

export class CampDust {
  readonly group = new THREE.Group();
  readonly #look: DustLook;
  readonly #perLanding: number;
  readonly #map: THREE.Texture;
  readonly #puffs: Puff[] = [];
  readonly #rng = new Rng('camp-dust');
  #next = 0;

  /**
   * A pool of `look.pool` puffs, `perLanding` thrown at each landing (the tier's). `after` is the
   * render order of the last see-through ground: the dust, which writes no depth, draws after it.
   */
  constructor(look: DustLook, perLanding: number, after: number) {
    this.#look = look;
    this.#perLanding = perLanding;
    this.#map = puffTexture();
    this.group.name = 'dust';
    for (let index = 0; index < look.pool; index++) {
      const material = new THREE.SpriteMaterial({
        map: this.#map,
        color: look.color,
        transparent: true,
        depthWrite: false,
        opacity: 0,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = after + 5;
      this.group.add(sprite);
      this.#puffs.push({
        sprite,
        material,
        from: new THREE.Vector3(),
        drift: new THREE.Vector3(),
        age: Infinity,
      });
    }
  }

  /** Throws the tier's puffs round `at` (the foot of what landed), out to `reach` m more. */
  kick(at: THREE.Vector3, reach = 0): void {
    for (let index = 0; index < this.#perLanding; index++) {
      const puff = this.#puffs[this.#next];
      this.#next = (this.#next + 1) % this.#puffs.length;
      if (!puff) continue;
      const angle = this.#rng.range(0, Math.PI * 2);
      const out = reach * this.#rng.range(0.4, 1);
      puff.from.set(at.x + Math.cos(angle) * out, at.y + 0.2, at.z + Math.sin(angle) * out);
      const spread = this.#look.spread * this.#rng.range(0.5, 1);
      puff.drift.set(Math.cos(angle) * spread, this.#look.rise, Math.sin(angle) * spread);
      puff.age = 0;
      puff.sprite.visible = true;
    }
  }

  /** Each puff on by `dt` s. */
  animate(dt: number): void {
    const { life, size, opacity } = this.#look;
    for (const puff of this.#puffs) {
      if (puff.age >= life) continue;
      puff.age += dt;
      const t = Math.min(puff.age / life, 1);
      if (t >= 1) {
        puff.sprite.visible = false;
        continue;
      }
      // Out fast, then slowing; growing; fading after a quick start.
      const out = 1 - (1 - t) * (1 - t);
      puff.sprite.position.copy(puff.from).addScaledVector(puff.drift, out);
      puff.sprite.scale.setScalar(size * (0.35 + 0.65 * out));
      puff.material.opacity = opacity * Math.min(t * 6, 1) * (1 - t);
    }
  }

  /** Every puff gone at once (a build skipped to its end). */
  clear(): void {
    for (const puff of this.#puffs) {
      puff.age = Infinity;
      puff.sprite.visible = false;
    }
  }

  dispose(): void {
    for (const puff of this.#puffs) puff.material.dispose();
    this.#map.dispose();
    this.group.removeFromParent();
  }
}
