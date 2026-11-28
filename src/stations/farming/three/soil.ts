import * as THREE from 'three';
import { Rng } from '../../../core';
import type { Farming } from '../../../data';

/**
 * What a plot's soil shows, in metres from the plot's middle (only looks: the rules' numbers drawn).
 * A hole of radius `hole`, open `open` of its depth (1 just dug, 0 filled back in); the dug dirt
 * round its rim in heaps (`heaps[k]` of heap k left, as the cover's), `pile` of the highest a pile
 * gets; and the planted mound of radius `mound`, `rise` of its height. Moisture: `wet(x, z)` (an
 * even wetting is 1), else `wetAll` everywhere.
 */
export interface SoilShape {
  hole: number;
  open: number;
  pile: number;
  heaps: readonly number[];
  mound: number;
  rise: number;
  wet?: (x: number, z: number) => number;
  wetAll: number;
}

export const FLAT: SoilShape = {
  hole: 0,
  open: 0,
  pile: 0,
  heaps: [],
  mound: 0,
  rise: 0,
  wetAll: 0,
};

/**
 * One plot's soil, built in code over the farm-soil photo (public/textures/ground): a grid of
 * `segments` squares a side whose heights are bent into the dug hole, the heaps of dirt round it
 * and the planted mound, with fine tilth bumps everywhere; tinted per corner pale when dry, dark
 * when wet and rich brown where freshly dug. Over it, a glossy film: a faint sheen on wet soil and
 * shiny puddles past the wet band (corner by corner see-through, so the light glints on them).
 */
export class SoilPatch {
  readonly group = new THREE.Group();
  readonly #looks: Farming['looks'];
  readonly #water: Farming['water'];
  readonly #size: number;
  readonly #seed: number;
  readonly #soil: THREE.Mesh;
  readonly #film: THREE.Mesh;
  readonly #material: THREE.MeshLambertMaterial;
  #geometry = new THREE.BufferGeometry();
  #filmGeometry = new THREE.BufferGeometry();
  /** Each corner's tilth bump (m) and its lumpiness (0 to 1, for heaps of dug dirt), fixed. */
  #tilth = new Float32Array(0);
  #lumps = new Float32Array(0);
  #segments = 0;
  #shape: SoilShape = FLAT;
  readonly #tints: { dry: THREE.Color; wet: THREE.Color; dug: THREE.Color; puddle: THREE.Color };
  readonly #color = new THREE.Color();

  constructor(
    looks: Farming['looks'],
    water: Farming['water'],
    segments: number,
    map: THREE.Texture | null,
    seed: number,
  ) {
    this.#looks = looks;
    this.#water = water;
    this.#size = looks.plotSize;
    this.#seed = seed;
    this.#tints = {
      dry: new THREE.Color(looks.soil.dry),
      wet: new THREE.Color(looks.soil.wet),
      dug: new THREE.Color(looks.soil.dug),
      puddle: new THREE.Color(looks.soil.puddle),
    };
    this.#material = new THREE.MeshLambertMaterial({ vertexColors: true, map });
    // Lifted, as the photo's own browns darken it: the dry tint can then read pale and dusty.
    this.#material.color.setScalar(looks.soilLift);
    this.#soil = new THREE.Mesh(undefined, this.#material);
    this.#soil.receiveShadow = true;
    this.#film = new THREE.Mesh(
      undefined,
      new THREE.MeshPhongMaterial({
        vertexColors: true,
        transparent: true,
        shininess: 110,
        specular: 0xdfe8f0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      }),
    );
    this.#film.renderOrder = 1;
    this.group.add(this.#soil, this.#film);
    this.setSegments(segments);
  }

  /** Rebuilds the grid at `segments` squares a side (a graphics tier's). */
  setSegments(segments: number): void {
    if (segments === this.#segments) return;
    this.#segments = segments;
    this.#geometry.dispose();
    this.#filmGeometry.dispose();
    const size = this.#size;
    const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    // The photo's 2 m repeat over the plot, shifted per plot so neighbours don't match.
    const uv = geometry.getAttribute('uv');
    const rng = new Rng(`${String(this.#looks.seed)}:soil:${String(this.#seed)}`);
    const shift = { u: rng.range(0, 1), v: rng.range(0, 1) };
    const repeat = size / 2;
    for (let index = 0; index < uv.count; index++) {
      uv.setXY(index, uv.getX(index) * repeat + shift.u, uv.getY(index) * repeat + shift.v);
    }
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    // The film shares the soil's corners, with its own colour and see-through-ness.
    const film = new THREE.BufferGeometry();
    film.setIndex(geometry.getIndex());
    film.setAttribute('position', geometry.getAttribute('position'));
    film.setAttribute('normal', geometry.getAttribute('normal'));
    film.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 4), 4));
    this.#geometry = geometry;
    this.#filmGeometry = film;
    this.#soil.geometry = geometry;
    this.#film.geometry = film;
    // Tilth: fine crumbs everywhere and a few bigger clods, seeded per plot.
    this.#tilth = new Float32Array(count);
    this.#lumps = new Float32Array(count);
    const position = geometry.getAttribute('position');
    for (let index = 0; index < count; index++) {
      this.#lumps[index] = rng.range(0, 1);
      const x = position.getX(index);
      const z = position.getZ(index);
      const crumb = rng.range(-1, 1) * 0.004;
      const clod = Math.max(Math.sin(x * 23 + rng.range(0, 0.6)) * Math.sin(z * 19), 0) * 0.008;
      this.#tilth[index] = crumb + clod;
    }
    this.update(this.#shape);
  }

  /** Shadows on the soil, and from its heaps and hole's rim onto it (the high tier). */
  setShadows(on: boolean): void {
    this.#soil.receiveShadow = on;
    this.#soil.castShadow = on;
  }

  /** The soil's height at (x, z) from the plot's middle (m above the bed's floor), for `shape`. */
  heightAt(x: number, z: number, shape: SoilShape = this.#shape): number {
    return this.#looks.bedHeight + this.#bend(x, z, shape).height;
  }

  /** Bends and tints the soil to `shape`. */
  update(shape: SoilShape): void {
    this.#shape = shape;
    const geometry = this.#geometry;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const color = geometry.getAttribute('color') as THREE.BufferAttribute;
    const film = this.#filmGeometry.getAttribute('color') as THREE.BufferAttribute;
    const { dry, wet, dug, puddle } = this.#tints;
    const { band } = this.#water;
    const puddleAt = this.#water.puddle;
    const top = this.#looks.bedHeight;
    const deepest = Math.max(this.#looks.bedHeight - 0.03, 0.01);
    let filmed = 0;
    for (let index = 0; index < position.count; index++) {
      const x = position.getX(index);
      const z = position.getZ(index);
      const bend = this.#bend(x, z, shape, this.#lumps[index] ?? 0.5);
      position.setY(index, top + bend.height + (this.#tilth[index] ?? 0));
      const moisture = shape.wet ? shape.wet(x, z) : shape.wetAll;
      const wetness = Math.min(Math.max(moisture, 0), 1) ** 0.8;
      this.#color.copy(dry).lerp(dug, bend.fresh).lerp(wet, wetness);
      // Down in the hole it's darker (less light gets in).
      if (bend.height < 0)
        this.#color.multiplyScalar(1 - 0.5 * Math.min(-bend.height / deepest, 1));
      color.setXYZ(index, this.#color.r, this.#color.g, this.#color.b);
      // The film: a dark sheen as it wets, a puddle past the band, the sky glinting in it.
      let alpha = 0;
      let glint = 0;
      if (moisture > band.low) alpha = 0.16 * Math.min((moisture - band.low) / (1 - band.low), 1);
      // Eased in from a little under the band's top, so a puddle's edge isn't a hard step.
      const from = band.high - (puddleAt - band.high);
      if (moisture > from) {
        const t = Math.min((moisture - from) / (puddleAt + (puddleAt - band.high) - from), 1);
        glint = t * t * (3 - 2 * t);
        alpha = Math.max(alpha, 0.16 + 0.46 * glint);
      }
      this.#color.copy(wet).lerp(puddle, glint);
      film.setXYZW(index, this.#color.r, this.#color.g, this.#color.b, alpha);
      filmed = Math.max(filmed, alpha);
    }
    // Dry soil has no film to draw.
    this.#film.visible = filmed > 0.005;
    position.needsUpdate = true;
    color.needsUpdate = true;
    film.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }

  /** The height a shape gives at (x, z) above the bed's top, and how freshly dug it is (0 to 1). */
  #bend(x: number, z: number, shape: SoilShape, lump = 0.5): { height: number; fresh: number } {
    const looks = this.#looks;
    const r = Math.hypot(x, z);
    let height = 0;
    let fresh = 0;
    const hole = shape.hole;
    if (hole > 0) {
      // The bowl: as deep as the data's share of its radius, never through the bed.
      const depth = Math.min(hole * looks.holeDepth, looks.bedHeight - 0.03) * shape.open;
      if (r < hole) {
        const t = r / hole;
        height -= depth * (1 - t * t) ** 0.8 * (0.9 + 0.2 * lump);
        fresh = Math.max(fresh, shape.open > 0.05 ? 1 : 0.6);
      }
      // The heaps round the rim, moving in as they're pushed.
      const width = Math.max(hole * 0.45, 0.06);
      const sectors = shape.heaps.length;
      const spread = ((Math.PI * 2) / Math.max(sectors, 1)) * 0.62;
      const angle = Math.atan2(z, x);
      const amp = looks.pileHeight * shape.pile;
      shape.heaps.forEach((left, heap) => {
        if (left <= 0.001) return;
        const pushed = 1 - left;
        const at = hole + width * 0.9 + (hole * 0.25 - (hole + width * 0.9)) * pushed;
        const turn = wrap(angle - (heap / sectors) * Math.PI * 2);
        const across = (r - at) / width;
        const rise = amp * Math.sqrt(left) * Math.exp(-((turn / spread) ** 2) - across * across);
        // Dug dirt is clods, not a smooth hump.
        height += rise * (0.7 + 0.6 * lump);
        fresh = Math.max(fresh, Math.min(Math.max((rise - 0.008) / 0.03, 0), 1));
      });
    }
    if (shape.mound > 0 && r < shape.mound) {
      const t = r / shape.mound;
      height += looks.moundHeight * shape.rise * (1 - t * t) ** 2;
      fresh = Math.max(fresh, (1 - t) * 0.7 * shape.rise);
    }
    return { height, fresh };
  }

  dispose(): void {
    this.#geometry.dispose();
    this.#filmGeometry.dispose();
    this.#material.dispose();
    (this.#film.material as THREE.Material).dispose();
  }
}

/** An angle wrapped into −π to π. */
function wrap(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}
