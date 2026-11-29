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
 * and the planted mound (a soft furrow round its edge), with fine tilth bumps everywhere; tinted
 * per corner pale and crumbly when dry, rich brown where freshly dug and darker down in the hole.
 *
 * Water is the soil's own: its moisture goes into a small texture over the plot (eased between the
 * rules' cells and blurred, so a wet patch feathers into dry soil as water soaks in), and the
 * soil's shader darkens the photo toward a deep wet brown and gives it a gloss as it wets. Past the
 * wet band it pools: a glossy puddle with a darker rim, the sky in it and a glint moving on it.
 */
export class SoilPatch {
  readonly group = new THREE.Group();
  readonly #looks: Farming['looks'];
  readonly #water: Farming['water'];
  readonly #size: number;
  readonly #seed: number;
  readonly #soil: THREE.Mesh;
  readonly #material: THREE.MeshPhongMaterial;
  #geometry = new THREE.BufferGeometry();
  /** Each corner's tilth bump (m) and its lumpiness (0 to 1, for heaps of dug dirt), fixed. */
  #tilth = new Float32Array(0);
  #lumps = new Float32Array(0);
  #segments = 0;
  #shape: SoilShape = FLAT;
  readonly #tints: { dry: THREE.Color; dug: THREE.Color };
  readonly #color = new THREE.Color();
  /** The plot's moisture, texel by texel (0 to 255 is 0 to `scale` wettings), and blur buffers. */
  readonly #moisture: THREE.DataTexture;
  readonly #pixels: Uint8Array;
  readonly #wet: Float32Array;
  readonly #blur: Float32Array;
  readonly #time = { value: 0 };
  /** The moisture last drawn everywhere (when it's even), so an unchanged plot isn't redrawn. */
  #evenWet: number | undefined;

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
    this.#tints = { dry: new THREE.Color(looks.soil.dry), dug: new THREE.Color(looks.soil.dug) };
    const texels = looks.wet.texels;
    this.#wet = new Float32Array(texels * texels);
    this.#blur = new Float32Array(texels * texels);
    this.#pixels = new Uint8Array(texels * texels);
    this.#moisture = new THREE.DataTexture(this.#pixels, texels, texels, THREE.RedFormat);
    this.#moisture.magFilter = THREE.LinearFilter;
    this.#moisture.minFilter = THREE.LinearFilter;
    this.#moisture.needsUpdate = true;
    this.#material = new THREE.MeshPhongMaterial({
      vertexColors: true,
      map,
      specular: new THREE.Color(looks.wet.specular),
      shininess: looks.wet.shine.puddle,
    });
    // Lifted, as the photo's own browns darken it: the dry tint can then read pale and dusty.
    this.#material.color.setScalar(looks.soilLift);
    this.#wetShader();
    this.#soil = new THREE.Mesh(undefined, this.#material);
    this.#soil.receiveShadow = true;
    this.group.add(this.#soil);
    this.setSegments(segments);
  }

  /** The soil's shader, with the water in it (see the class's note). */
  #wetShader(): void {
    const looks = this.#looks;
    const water = this.#water;
    const wet = looks.wet;
    const darken = new THREE.Color(looks.soil.wet);
    const sky = new THREE.Color(looks.soil.puddle);
    const float = (value: number) => value.toFixed(4);
    const vec3 = (color: THREE.Color) =>
      `vec3(${float(color.r)}, ${float(color.g)}, ${float(color.b)})`;
    // Puddles ease in from a little under the band's top to a little past the puddle line.
    const reach = water.puddle - water.band.high;
    this.#material.onBeforeCompile = (shader) => {
      shader.uniforms.moistureMap = { value: this.#moisture };
      shader.uniforms.wetTime = this.#time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vMoistureUv;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\nvMoistureUv = vec2(position.x, position.z) / ${float(this.#size)} + 0.5;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec2 vMoistureUv;
uniform sampler2D moistureMap;
uniform float wetTime;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
float moisture = texture2D(moistureMap, vMoistureUv).r * ${float(wet.scale)};
float soilWet = smoothstep(0.0, 1.0, moisture);
float soilPuddle = smoothstep(${float(water.band.high - reach)}, ${float(water.puddle + reach)}, moisture);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * ${vec3(darken)}, soilWet);
// A puddle's edge is darker, where the water meets the soil.
float soilRim = soilPuddle * (1.0 - soilPuddle) * 4.0;
diffuseColor.rgb *= (1.0 - ${float(wet.rim)} * soilRim) * (1.0 - 0.3 * soilPuddle);`,
        )
        .replace(
          '#include <specularmap_fragment>',
          `float specularStrength = ${float(wet.gloss)} * soilWet + ${float(wet.puddleGloss)} * soilPuddle * soilPuddle;`,
        )
        .replace(
          '#include <lights_phong_fragment>',
          `#include <lights_phong_fragment>
material.specularShininess = mix(${float(wet.shine.wet)}, shininess, soilPuddle);`,
        )
        .replace(
          '#include <envmap_fragment>',
          `#include <envmap_fragment>
// The sky in a puddle (more at a glancing look), and the sun's glint moving on it.
float soilFacing = abs(dot(normalize(vViewPosition), normal));
float soilFresnel = 0.12 + 0.88 * pow(1.0 - soilFacing, 3.0);
outgoingLight = mix(outgoingLight, ${vec3(sky)}, soilPuddle * ${float(wet.sky)} * soilFresnel);
// A few scattered twinkles, each lit for a moment, never a regular pattern.
vec2 soilSpot = floor(vMoistureUv * 140.0);
float soilTwinkle = fract(sin(dot(soilSpot + floor(wetTime * 2.5) * 0.37, vec2(12.9898, 78.233))) * 43758.5453);
float soilGlint = smoothstep(0.992, 1.0, soilTwinkle) * soilPuddle;
outgoingLight += vec3(${float(wet.glint)}) * soilGlint * soilPuddle;`,
        );
    };
  }

  /** Moves the puddles' glints on (`time` in seconds). */
  tick(time: number): void {
    this.#time.value = time;
  }

  /** Rebuilds the grid at `segments` squares a side (a graphics tier's). */
  setSegments(segments: number): void {
    if (segments === this.#segments) return;
    this.#segments = segments;
    this.#geometry.dispose();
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
    this.#geometry = geometry;
    this.#soil.geometry = geometry;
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

  /** Bends and tints the soil to `shape`, and draws its moisture. */
  update(shape: SoilShape): void {
    this.#shape = shape;
    const geometry = this.#geometry;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const color = geometry.getAttribute('color') as THREE.BufferAttribute;
    const { dry, dug } = this.#tints;
    const top = this.#looks.bedHeight;
    const deepest = Math.max(this.#looks.bedHeight - 0.03, 0.01);
    const furrow = this.#looks.wet.moundRim;
    for (let index = 0; index < position.count; index++) {
      const x = position.getX(index);
      const z = position.getZ(index);
      const bend = this.#bend(x, z, shape, this.#lumps[index] ?? 0.5);
      position.setY(index, top + bend.height + (this.#tilth[index] ?? 0));
      this.#color.copy(dry).lerp(dug, bend.fresh);
      // Down in the hole it's darker (less light gets in); a faint furrow rings the mound.
      if (bend.height < 0) {
        this.#color.multiplyScalar(1 - 0.5 * Math.min(-bend.height / deepest, 1));
      }
      this.#color.multiplyScalar(1 - bend.rim * furrow);
      color.setXYZ(index, this.#color.r, this.#color.g, this.#color.b);
    }
    position.needsUpdate = true;
    color.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    this.#drawMoisture(shape);
  }

  /**
   * Draws the moisture into the plot's texture: eased from the rules' cells (MoistureGrid.sample),
   * then blurred so wet edges feather into dry soil. The texture's own filtering smooths between
   * its texels.
   */
  #drawMoisture(shape: SoilShape): void {
    const pixels = this.#pixels;
    const { texels, blur, scale } = this.#looks.wet;
    const byte = (moisture: number) => Math.round(Math.min(Math.max(moisture / scale, 0), 1) * 255);
    const wetAt = shape.wet;
    if (!wetAt) {
      if (this.#evenWet === shape.wetAll) return;
      this.#evenWet = shape.wetAll;
      pixels.fill(byte(shape.wetAll));
      this.#moisture.needsUpdate = true;
      return;
    }
    this.#evenWet = undefined;
    const size = this.#size;
    const wet = this.#wet;
    for (let row = 0; row < texels; row++) {
      for (let col = 0; col < texels; col++) {
        const x = ((col + 0.5) / texels - 0.5) * size;
        const z = ((row + 0.5) / texels - 0.5) * size;
        wet[row * texels + col] = wetAt(x, z);
      }
    }
    let from = wet;
    let into = this.#blur;
    for (let pass = 0; pass < blur; pass++) {
      boxBlur(from, into, texels);
      [from, into] = [into, from];
    }
    for (let index = 0; index < pixels.length; index++) pixels[index] = byte(from[index] ?? 0);
    this.#moisture.needsUpdate = true;
  }

  /** The height a shape gives at (x, z) above the bed's top, how freshly dug, and the mound's rim. */
  #bend(
    x: number,
    z: number,
    shape: SoilShape,
    lump = 0.5,
  ): { height: number; fresh: number; rim: number } {
    const looks = this.#looks;
    const r = Math.hypot(x, z);
    let height = 0;
    let fresh = 0;
    let rim = 0;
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
    if (shape.mound > 0) {
      if (r < shape.mound) {
        const t = r / shape.mound;
        height += looks.moundHeight * shape.rise * (1 - t * t) ** 2;
        // Freshly turned, all over the mound, so it shows against the bed round it.
        fresh = Math.max(fresh, (1 - t ** 4) * 0.9 * shape.rise);
      }
      // The mound's edge: a soft furrow, so it shows what's been covered.
      const off = (r - shape.mound) / (shape.mound * 0.12);
      rim = Math.exp(-off * off) * shape.rise;
    }
    return { height, fresh, rim };
  }

  dispose(): void {
    this.#geometry.dispose();
    this.#material.dispose();
    this.#moisture.dispose();
  }
}

/** One pass of a 3 × 3 box blur over a `size` square (edges clamped). */
function boxBlur(from: Float32Array, into: Float32Array, size: number): void {
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      let sum = 0;
      for (let dr = -1; dr <= 1; dr++) {
        const r = Math.min(Math.max(row + dr, 0), size - 1);
        for (let dc = -1; dc <= 1; dc++) {
          const c = Math.min(Math.max(col + dc, 0), size - 1);
          sum += from[r * size + c] ?? 0;
        }
      }
      into[row * size + col] = sum / 9;
    }
  }
}

/** An angle wrapped into −π to π. */
function wrap(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}
