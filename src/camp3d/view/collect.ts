import * as THREE from 'three';
import type { Stack } from '../../core';
import { byId, type CampTap, type GameData } from '../../data';
import {
  arcPoint,
  bump,
  flightSeconds,
  heapPieces,
  heapSlots,
  openness,
  pourPieces,
  type Vec3,
} from '../logic/collect';
import type { CampScene } from './campScene';

// Collecting in the castle camp (C1c): the heap of each station's pile by its building, and the
// pour when it's collected. The building's roof lifts on its hinge, the goods fly out of it one
// after another and arc over the camp into the chest at the keep's door, whose lid opens and which
// bumps as each lands; then the lid and the roof shut. Heaps and flying pieces are each one
// instanced mesh of a little six-sided rod, sized and coloured per item look from data, so they
// cost a draw call apiece however much there is. Only looks: the pile's items are in the warchest
// the moment it's collected (the rules), and this shows them getting there.

/** How many pieces may be in the air at once (more wait their turn: a Collect all of everything). */
const FLYING = 256;

/** A piece on its way: what it looks like, where it goes from and to, and when. */
interface Flight {
  item: string;
  share: number;
  from: Vec3;
  leaves: number;
  lands: number;
  spin: number;
  station: string;
  landed: boolean;
}

/** A building's pour: when it started, and when its roof starts to shut (its last piece is out). */
interface Opening {
  start: number;
  closeAt: number;
}

export interface PourEvents {
  /** A piece landed in the chest, carrying `share` of the pile's items. */
  land: (share: number) => void;
  /** Every piece of every pour so far has landed. */
  settled: () => void;
}

export class CampCollect {
  readonly #data: GameData;
  readonly #built: CampScene;
  readonly #events: PourEvents;
  readonly #geometry: THREE.BufferGeometry;
  readonly #material: THREE.MeshLambertMaterial;
  readonly #heaps: THREE.InstancedMesh;
  readonly #flying: THREE.InstancedMesh;
  readonly #taps: Map<string, CampTap>;
  readonly #target: Vec3;
  readonly #matrix = new THREE.Matrix4();
  readonly #color = new THREE.Color();
  readonly #quaternion = new THREE.Quaternion();
  readonly #axis = new THREE.Vector3(1, 0, 0);
  #flights: Flight[] = [];
  readonly #openings = new Map<string, Opening>();
  #lidOpening: Opening | undefined;
  #lastLanding = -Infinity;
  /** The chest lid's resting height on its hinge (each landing knocks it up from there). */
  readonly #lidY: number;
  #now = 0;

  constructor(data: GameData, built: CampScene, events: PourEvents) {
    this.#data = data;
    this.#built = built;
    this.#events = events;
    this.#taps = new Map(built.layout.taps.map((tap) => [tap.station, tap]));
    this.#lidY = built.chestLid.position.y;
    // Each roof's resting height, to lift it from and settle it back to.
    for (const roof of built.roofs.values()) roof.userData.hingeY = roof.position.y;
    // A unit rod along x: scaled per piece to its look's (length, height, width).
    const rod = new THREE.CylinderGeometry(0.5, 0.5, 1, 6);
    rod.rotateZ(Math.PI / 2);
    this.#geometry = rod;
    this.#material = new THREE.MeshLambertMaterial({ name: 'pieces' });
    const heapCount = built.layout.taps.length * data.camp.collect.heap.max;
    this.#heaps = this.#instances('heaps', heapCount);
    this.#flying = this.#instances('pour', FLYING);
    // Into the chest's middle, a little over its base.
    const chest = built.layout.keep.chest.at;
    this.#target = [chest[0], chest[1] + 0.4 * data.camp.collect.chest.scale, chest[2]];
  }

  #instances(name: string, count: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.#geometry, this.#material, Math.max(count, 1));
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    // Moved every frame or rebuilt often: no shadows, nothing to cull against.
    mesh.frustumCulled = false;
    this.#built.scene.add(mesh);
    return mesh;
  }

  /** The look of an item's piece: its size (length, height, width) and colour. */
  #look(item: string) {
    const { look } = byId(this.#data.items, item);
    const piece = this.#data.camp.collect.pieces[look];
    if (!piece) throw new Error(`No camp piece for the "${look}" look`);
    return piece;
  }

  /** Lays every station's heap for its pile now (`piles`, by station). */
  setHeaps(piles: ReadonlyMap<string, readonly Stack[]>): void {
    const { heap } = this.#data.camp.collect;
    let index = 0;
    for (const tap of this.#built.layout.taps) {
      const items = heapPieces(piles.get(tap.station) ?? [], heap);
      const [first] = items;
      if (!first) continue;
      // Every piece in a pile's slots sized as its first (the pile reads as one stack).
      const slots = heapSlots(items.length, heap, this.#look(first).size);
      items.forEach((item, at) => {
        const slot = slots[at];
        if (!slot) return;
        const { size, color } = this.#look(item);
        this.#matrix.compose(
          new THREE.Vector3(tap.heap[0] + slot[0], tap.heap[1] + slot[1], tap.heap[2] + slot[2]),
          this.#quaternion.identity(),
          new THREE.Vector3(...size),
        );
        this.#heaps.setMatrixAt(index, this.#matrix);
        this.#heaps.setColorAt(index, this.#color.set(color));
        index++;
      });
    }
    this.#heaps.count = index;
    this.#heaps.visible = index > 0;
    this.#heaps.instanceMatrix.needsUpdate = true;
    if (this.#heaps.instanceColor) this.#heaps.instanceColor.needsUpdate = true;
  }

  /** Whether a pour is still under way (a piece in the air, a roof or the lid not shut). */
  get busy(): boolean {
    return this.#flights.length > 0;
  }

  /**
   * Pours `items` (just collected from `station`) into the chest, starting `delay` s from now: its
   * roof lifts, then the pieces fly. The pour's numbers are the workers' `pour` and the camp's
   * `collect`.
   */
  pour(station: string, items: readonly Stack[], delay = 0): void {
    const tap = this.#taps.get(station);
    if (!tap) return;
    const { collect } = this.#data.camp;
    const start = this.#now + delay;
    // A house opens its roof first; anything else pours at once.
    const lift = this.#built.roofs.has(station) ? collect.roof.seconds : 0;
    const pieces = pourPieces(items, this.#data.workers.pour, start + lift);
    if (pieces.length === 0) return;
    const distance = Math.hypot(this.#target[0] - tap.from[0], this.#target[2] - tap.from[2]);
    const seconds = flightSeconds(collect.flight, distance);
    let last = start;
    for (const piece of pieces) {
      this.#flights.push({
        item: piece.item,
        share: piece.share,
        from: tap.from,
        leaves: piece.delay,
        lands: piece.delay + seconds,
        // Half one way, half the other: the pour tumbles.
        spin: (this.#flights.length % 2 === 0 ? 1 : -1) * collect.flight.spin * Math.PI * 2,
        station,
        landed: false,
      });
      last = Math.max(last, piece.delay);
    }
    // Overlapping an earlier pour from here, the roof stays open for both.
    const opening = this.#openings.get(station);
    this.#openings.set(station, {
      start: opening && opening.closeAt > start ? opening.start : start,
      closeAt: Math.max(opening?.closeAt ?? 0, last + collect.roof.seconds * 0.5),
    });
    const firstLands = Math.min(...pieces.map((piece) => piece.delay)) + seconds;
    const lastLands = last + seconds;
    const lid = this.#lidOpening;
    this.#lidOpening = {
      start:
        lid && lid.closeAt > firstLands - collect.roof.seconds
          ? lid.start
          : firstLands - collect.roof.seconds,
      closeAt: Math.max(lid?.closeAt ?? 0, lastLands + collect.roof.seconds),
    };
  }

  /** Moves the pour on to `t` s (the camp's clock). */
  animate(t: number): void {
    this.#now = t;
    const { collect } = this.#data.camp;
    // The roofs lift and shut.
    for (const [station, opening] of this.#openings) {
      const roof = this.#built.roofs.get(station);
      const open = openness(
        t - opening.start,
        opening.closeAt - opening.start,
        collect.roof.seconds,
      );
      if (roof) {
        roof.rotation.x = (-collect.roof.open * Math.PI * open) / 180;
        roof.position.y = this.#hingeY(roof) + collect.roof.rise * open;
      }
      if (t > opening.closeAt + collect.roof.seconds) {
        if (roof) {
          roof.rotation.x = 0;
          roof.position.y = this.#hingeY(roof);
        }
        this.#openings.delete(station);
      }
    }
    // The chest's lid, and its bump as each piece lands.
    const lid = this.#built.chestLid;
    const lidOpening = this.#lidOpening;
    if (lidOpening) {
      const open = openness(
        t - lidOpening.start,
        lidOpening.closeAt - lidOpening.start,
        collect.roof.seconds,
      );
      lid.rotation.x = (-collect.chest.open * Math.PI * open) / 180;
      if (t > lidOpening.closeAt + collect.roof.seconds) {
        lid.rotation.x = 0;
        this.#lidOpening = undefined;
      }
    }
    lid.position.y = this.#lidY + bump(collect.chest, t - this.#lastLanding);

    // The pieces in the air.
    let shown = 0;
    let landedNow = false;
    for (const flight of this.#flights) {
      if (t >= flight.lands) {
        if (!flight.landed) {
          flight.landed = true;
          this.#lastLanding = t;
          landedNow = true;
          this.#events.land(flight.share);
        }
        continue;
      }
      if (t < flight.leaves || shown >= FLYING) continue;
      const along = (t - flight.leaves) / (flight.lands - flight.leaves);
      const at = arcPoint(collect.flight, flight.from, this.#target, along);
      const { size, color } = this.#look(flight.item);
      const scale = collect.flyScale * (1 - 0.3 * along);
      this.#quaternion.setFromAxisAngle(this.#axis.set(0, 0, 1), flight.spin * along);
      this.#matrix.compose(
        new THREE.Vector3(...at),
        this.#quaternion,
        new THREE.Vector3(size[0] * scale, size[1] * scale, size[2] * scale),
      );
      this.#flying.setMatrixAt(shown, this.#matrix);
      this.#flying.setColorAt(shown, this.#color.set(color));
      shown++;
    }
    this.#flying.count = shown;
    this.#flying.visible = shown > 0;
    this.#flying.instanceMatrix.needsUpdate = true;
    if (this.#flying.instanceColor) this.#flying.instanceColor.needsUpdate = true;
    if (landedNow) {
      this.#flights = this.#flights.filter((flight) => !flight.landed);
      if (this.#flights.length === 0) this.#events.settled();
    }
  }

  /** A roof group's resting height, as the scene built it. */
  #hingeY(roof: THREE.Object3D): number {
    return (roof.userData.hingeY as number | undefined) ?? 0;
  }

  /**
   * Every piece lands at once and the roofs and the lid shut, unheard: the camp is leaving
   * mid-pour (the items are already in the warchest).
   */
  settle(): void {
    this.#flights = [];
    for (const station of this.#openings.keys()) {
      const roof = this.#built.roofs.get(station);
      if (!roof) continue;
      roof.rotation.x = 0;
      roof.position.y = this.#hingeY(roof);
    }
    this.#openings.clear();
    this.#built.chestLid.rotation.x = 0;
    this.#built.chestLid.position.y = this.#lidY;
    this.#lidOpening = undefined;
    this.#flying.count = 0;
    this.#flying.visible = false;
  }

  dispose(): void {
    for (const mesh of [this.#heaps, this.#flying]) {
      this.#built.scene.remove(mesh);
      mesh.dispose();
    }
    this.#geometry.dispose();
    this.#material.dispose();
  }
}
