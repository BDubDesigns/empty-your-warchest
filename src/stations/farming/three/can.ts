import * as THREE from 'three';

/**
 * The watering can, built in code (only looks): a green-grey body with a rim, a long spout with a
 * rose on its end, and a handle over the top; and the stream, droplets falling from the rose's
 * holes to where it's pouring, with tiny drops splashing up there. The can's rose is its origin's reference: `place`
 * puts the rose over a point and tips the can forward while it pours.
 */
export class WateringCan {
  readonly group = new THREE.Group();
  /** The can itself (tipped while pouring), inside the group that's moved about. */
  readonly #body = new THREE.Group();
  readonly #stream = new THREE.Group();
  readonly #drops: THREE.InstancedMesh;
  readonly #splash: THREE.InstancedMesh;
  readonly #matrix = new THREE.Matrix4();
  /** Where the rose is in the body's own space. */
  readonly #rose = new THREE.Vector3();
  #tip = 0;

  constructor(most: number) {
    const metal = new THREE.MeshLambertMaterial({ color: 0x6f8f86 });
    const dark = new THREE.MeshLambertMaterial({ color: 0x4d6660 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.24, 14), metal);
    body.position.y = 0.12;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 6, 16), dark);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.24;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.016, 6, 12, Math.PI), dark);
    handle.position.set(-0.02, 0.24, 0);
    handle.rotation.y = Math.PI / 2;
    // The spout: from low on the front (+x) out and up, the rose on its end.
    const spoutLength = 0.32;
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.026, spoutLength, 8), metal);
    const angle = 0.75;
    const start = new THREE.Vector3(0.12, 0.07, 0);
    const direction = new THREE.Vector3(Math.sin(angle), Math.cos(angle), 0);
    spout.position.copy(start).addScaledVector(direction, spoutLength / 2);
    spout.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    const rose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.06, 10, 1, true), dark);
    this.#rose.copy(start).addScaledVector(direction, spoutLength + 0.02);
    rose.position.copy(this.#rose);
    rose.quaternion.copy(spout.quaternion);
    rose.rotateX(Math.PI);
    this.#body.add(body, rim, handle, spout, rose);
    for (const part of [body, rim, handle, spout, rose]) part.castShadow = true;
    this.group.add(this.#body);
    // A touch bigger than life, so it reads on a phone.
    this.#body.scale.setScalar(0.8);

    const water = new THREE.MeshPhongMaterial({
      color: 0xcfeaf8,
      emissive: 0x24506a,
      specular: 0xffffff,
      shininess: 80,
      transparent: true,
      opacity: 0.8,
    });
    this.#drops = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.012, 6, 4),
      water,
      most1(most),
    );
    this.#splash = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.008, 5, 3),
      water,
      most1(Math.ceil(most / 2)),
    );
    for (const mesh of [this.#drops, this.#splash]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.#stream.add(mesh);
    }
  }

  /** The stream and its splash: they live in the scene, not the can (they fall straight down). */
  get drops(): THREE.Object3D {
    return this.#stream;
  }

  /**
   * Puts the can so its rose is `height` over `target`, tipped forward while `pouring` (eased),
   * and draws the stream: `drops` droplets falling from the rose's holes onto the target, each
   * from its own hole a fall, and a splash of tiny drops kicking up where they land. `time` in
   * seconds.
   */
  place(
    target: THREE.Vector3,
    height: number,
    pouring: boolean,
    drops: number,
    dt: number,
    time: number,
  ): void {
    this.#tip += ((pouring ? 1 : 0) - this.#tip) * (1 - Math.exp(-dt * 14));
    this.#body.rotation.z = -0.15 - this.#tip * 0.55;
    this.#body.updateMatrix();
    const rose = this.#rose.clone().applyMatrix4(this.#body.matrix);
    this.group.position.set(target.x - rose.x, target.y + height - rose.y, target.z - rose.z);
    this.group.updateMatrixWorld(true);
    // The stream thickens as the can tips.
    const flow = pouring ? Math.min(this.#tip * 1.4, 1) : 0;
    const shown = Math.round(Math.min(drops, this.#drops.instanceMatrix.count) * flow);
    const from = this.#rose.clone().applyMatrix4(this.#body.matrixWorld);
    const fall = Math.max(from.y - target.y, 0.01);
    const at = new THREE.Vector3();
    const size = new THREE.Vector3();
    const still = new THREE.Quaternion();
    for (let index = 0; index < shown; index++) {
      const phase = (index * 0.618034) % 1;
      const run = time * FALLS + phase;
      const t = run % 1;
      // Each fall leaves from one of the rose's holes and spreads a little, picked afresh.
      const hole = hash(index * 31 + Math.floor(run) * 7);
      const turn = hole * Math.PI * 2;
      const out = 0.012 + hash(index * 17 + Math.floor(run)) * 0.03;
      const spread = 0.3 + t * 1.2;
      at.set(
        from.x + Math.cos(turn) * out * spread,
        from.y - fall * t * t,
        from.z + Math.sin(turn) * out * spread,
      );
      // Rounder near the rose, a little drawn out as they speed up.
      size.set(1, 1 + t * 0.9, 1);
      this.#matrix.compose(at, still, size);
      this.#drops.setMatrixAt(index, this.#matrix);
    }
    this.#drops.count = shown;
    this.#drops.instanceMatrix.needsUpdate = true;
    // The splash: tiny drops jumping out of where the stream lands and falling back.
    const splashes = Math.round(this.#splash.instanceMatrix.count * flow);
    for (let index = 0; index < splashes; index++) {
      const run = time * SPLASHES + ((index * 0.381966) % 1);
      const t = run % 1;
      const seed = index * 13 + Math.floor(run) * 5;
      const turn = hash(seed) * Math.PI * 2;
      const speed = 0.25 + hash(seed + 1) * 0.35;
      const up = 0.5 + hash(seed + 2) * 0.5;
      const seconds = t / SPLASHES;
      at.set(
        target.x + Math.cos(turn) * speed * seconds,
        target.y + Math.max(up * seconds - 4.9 * seconds * seconds, 0),
        target.z + Math.sin(turn) * speed * seconds,
      );
      size.setScalar(1 - t * 0.7);
      this.#matrix.compose(at, still, size);
      this.#splash.setMatrixAt(index, this.#matrix);
    }
    this.#splash.count = splashes;
    this.#splash.instanceMatrix.needsUpdate = true;
  }

  /** Hides the stream (the can's put away). */
  stopStream(): void {
    this.#tip = 0;
    this.#drops.count = 0;
    this.#splash.count = 0;
  }
}

/** Falls of each drop a second, and splashes a second. */
const FALLS = 2.6;
const SPLASHES = 4;

function most1(count: number): number {
  return Math.max(count, 1);
}

/** A steady pseudo-random 0 to 1 for an integer (only looks: the stream's scatter). */
function hash(value: number): number {
  const x = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
