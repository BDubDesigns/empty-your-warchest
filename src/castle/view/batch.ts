import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Shared by the siege's castle and the castle camp: what never moves is merged into one mesh per
// material, so a whole castle of kit pieces is a handful of draw calls.

/** A merged mesh's worth: the shapes in one material. */
export class Batch {
  readonly #parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(material: THREE.Material, geometry: THREE.BufferGeometry): void {
    const list = this.#parts.get(material) ?? [];
    list.push(geometry);
    this.#parts.set(material, list);
  }

  /** One mesh per material, casting and taking shadows. */
  build(): THREE.Group {
    const group = new THREE.Group();
    for (const [material, geometries] of this.#parts) {
      // (null if their attributes differ, whatever its types say.)
      const merged = mergeGeometries(geometries) as THREE.BufferGeometry | null;
      if (!merged) throw new Error(`Pieces in ${material.name} don't merge`);
      for (const geometry of geometries) geometry.dispose();
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}
