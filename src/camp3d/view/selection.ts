import * as THREE from 'three';
import { hex, tokens } from '../../app/ui';
import type { CampLayout } from '../../data';

// The building you've tapped in the castle camp (C1c): a soft gold ring on the ground round it,
// gently pulsing, while its card is up. One flat mesh, drawn over the ground and only while
// something's picked, so it costs a draw call only then.

/** How far past the building's box the ring sits (m), and how wide its band is (a share). */
const MARGIN = 0.6;
const BAND = 0.12;

export class CampSelection {
  readonly #mesh: THREE.Mesh;
  readonly #material: THREE.MeshBasicMaterial;
  readonly #layout: CampLayout;

  constructor(scene: THREE.Scene, layout: CampLayout, after: number) {
    this.#layout = layout;
    const ring = new THREE.RingGeometry(1 - BAND, 1, 48);
    ring.rotateX(-Math.PI / 2);
    this.#material = new THREE.MeshBasicMaterial({
      color: hex(tokens.color.gold),
      transparent: true,
      depthWrite: false,
      opacity: 0.8,
    });
    this.#mesh = new THREE.Mesh(ring, this.#material);
    this.#mesh.name = 'selection';
    this.#mesh.visible = false;
    // Over the trodden ground and the yard (both see-through, drawn in order).
    this.#mesh.renderOrder = after + 1;
    scene.add(this.#mesh);
  }

  /** Rings `station`'s building (its tap box), or nothing. */
  select(station: string | undefined): void {
    const tap = this.#layout.taps.find((one) => one.station === station);
    this.#mesh.visible = tap !== undefined;
    if (!tap) return;
    const [x0, z0] = tap.min;
    const [x1, z1] = tap.max;
    this.#mesh.position.set((x0 + x1) / 2, 0.03, (z0 + z1) / 2);
    this.#mesh.scale.set((x1 - x0) / 2 + MARGIN, 1, (z1 - z0) / 2 + MARGIN);
  }

  /** Pulses the ring at `t` s. */
  animate(t: number): void {
    if (this.#mesh.visible) this.#material.opacity = 0.6 + 0.3 * Math.sin(t * 4);
  }

  dispose(): void {
    this.#mesh.removeFromParent();
    this.#mesh.geometry.dispose();
    this.#material.dispose();
  }
}
