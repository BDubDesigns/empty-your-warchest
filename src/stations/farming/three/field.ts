import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng, type GrowthStage } from '../../../core';
import type { Crop, Farming } from '../../../data';
import type { PlotSpot } from '../logic/layout';
import { SoilPatch, type SoilShape } from './soil';

/**
 * The farm's field, built in code (only looks): raised beds in wooden frames, each with its own
 * soil (SoilPatch: the hole, the dug dirt, the mound, wet and dry), a small wooden signpost at its
 * near left corner, and the crops at their growth stage (woad's blue-green rosettes with yellow
 * flowers when ripe, sunflowers' stalks with their heads), one plant a seed on the mound. Metres,
 * y up, the ground at y = 0. Every repeat is instanced: all the leaves on the field are one draw.
 */

export const COLORS = {
  sky: 0xbfdcec,
  ground: 0x6f8d4a,
  board: 0x8a6038,
  fence: 0x9a7448,
  sign: 0xa67c4e,
  post: 0x6e4a2a,
} as const;

/** What a plot shows: its soil, and the crop in it (if any) and how far it's grown. */
export interface PlotLook {
  soil: SoilShape;
  /** Redraw the soil every frame (the plot in a round), not only when `key` changes. */
  live: boolean;
  key: string;
  crop: Crop | undefined;
  /** Plants: one a seed. */
  seeds: number;
  growth: number;
  stage: GrowthStage;
  /** 0 to 1 just after it went in or came out (a little pop), else 1. */
  pop: number;
}

/** Leaves on one rosette plant; on a stalk, two. */
const ROSETTE_LEAVES = 6;
const STALK_LEAVES = 2;
/** Florets in one woad flower head. */
const FLORETS = 5;
/** The most plants a plot shows (5 seeds a hole at most). */
const MOST_PLANTS = 5;

interface PlotParts {
  soil: SoilPatch;
  key: string;
  /** Each plant's turn and lean (seeded). */
  plants: { turn: number; lean: number }[];
}

export class Field {
  readonly group = new THREE.Group();
  readonly #looks: Farming['looks'];
  readonly #plots: PlotParts[] = [];
  readonly #spots: PlotSpot[];
  readonly #leaves: THREE.InstancedMesh;
  readonly #stems: THREE.InstancedMesh;
  readonly #petals: THREE.InstancedMesh;
  readonly #disks: THREE.InstancedMesh;
  readonly #florets: THREE.InstancedMesh;
  readonly #signs: Signposts;
  readonly #matrix = new THREE.Matrix4();
  readonly #color = new THREE.Color();

  /** The field for `spots` (the most plots it will have). */
  constructor(
    rules: Pick<Farming, 'looks' | 'water'>,
    spots: readonly PlotSpot[],
    segments: number,
    map: THREE.Texture | null,
  ) {
    const looks = rules.looks;
    this.#looks = looks;
    this.#spots = [...spots];
    const size = looks.plotSize;
    const height = looks.bedHeight;
    // The wooden frame round each bed: four boards a plot, one draw for the field.
    const boards = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: COLORS.board }),
      spots.length * 4,
    );
    const thick = 0.07;
    const tall = height + 0.04;
    spots.forEach((spot, index) => {
      const sides = [
        { x: 0, z: -size / 2, w: size + thick * 2, d: thick },
        { x: 0, z: size / 2, w: size + thick * 2, d: thick },
        { x: -size / 2, z: 0, w: thick, d: size },
        { x: size / 2, z: 0, w: thick, d: size },
      ];
      sides.forEach((side, sideIndex) => {
        this.#matrix.compose(
          new THREE.Vector3(spot.x + side.x, tall / 2, spot.z + side.z),
          new THREE.Quaternion(),
          new THREE.Vector3(side.w, tall, side.d),
        );
        boards.setMatrixAt(index * 4 + sideIndex, this.#matrix);
      });
    });
    boards.castShadow = boards.receiveShadow = true;
    this.group.add(boards);

    const rng = new Rng(`${String(looks.seed)}:plants`);
    for (const spot of spots) {
      const soil = new SoilPatch(looks, rules.water, segments, map, spot.plot);
      soil.group.position.set(spot.x, 0, spot.z);
      this.group.add(soil.group);
      const plants = Array.from({ length: MOST_PLANTS }, () => ({
        turn: rng.range(0, Math.PI * 2),
        lean: rng.range(-0.12, 0.12),
      }));
      this.#plots.push({ soil, key: '', plants });
    }
    this.#signs = new Signposts(
      looks.sign,
      spots.map((spot) => this.signBase(spot.plot)),
    );
    this.group.add(this.#signs.group);

    // The plants, every plot's, one instanced draw a part.
    const slots = spots.length * MOST_PLANTS;
    const leaf = new THREE.SphereGeometry(0.5, 8, 4);
    leaf.scale(0.34, 0.07, 1);
    leaf.translate(0, 0, 0.5);
    this.#leaves = this.#instanced(leaf, slots * ROSETTE_LEAVES, true);
    const stem = new THREE.CylinderGeometry(0.5, 0.6, 1, 6);
    stem.translate(0, 0.5, 0);
    this.#stems = this.#instanced(stem, slots, true);
    // A sunflower head: a ring of petals round a dark middle, facing up along +y.
    const petals: THREE.BufferGeometry[] = [];
    for (let index = 0; index < 12; index++) {
      const petal = new THREE.SphereGeometry(0.5, 6, 3);
      petal.scale(0.09, 0.03, 0.2);
      petal.translate(0, 0, 0.16);
      petal.rotateY((index / 12) * Math.PI * 2);
      petals.push(petal.toNonIndexed());
    }
    this.#petals = this.#instanced(merged(petals, new THREE.BufferGeometry()), slots, false);
    const disk = new THREE.CylinderGeometry(0.1, 0.1, 0.05, 12);
    this.#disks = this.#instanced(disk, slots, false);
    // Woad's flowers: a tight clutch of yellow florets on a short stalk.
    const florets: THREE.BufferGeometry[] = [];
    const floretRng = new Rng(`${String(looks.seed)}:florets`);
    for (let index = 0; index < FLORETS; index++) {
      const floret = new THREE.IcosahedronGeometry(0.045, 0);
      floret.translate(
        floretRng.range(-0.05, 0.05),
        floretRng.range(0, 0.06),
        floretRng.range(-0.05, 0.05),
      );
      florets.push(floret.toNonIndexed());
    }
    this.#florets = this.#instanced(merged(florets, new THREE.BufferGeometry()), slots, false);
  }

  get spots(): readonly PlotSpot[] {
    return this.#spots;
  }

  /** A plot's soil. */
  soil(plot: number): SoilPatch | undefined {
    return this.#plots[plot]?.soil;
  }

  /** Where a plot's signpost stands: its near left corner, just inside the frame. */
  signBase(plot: number): THREE.Vector3 {
    const spot = this.#spots[plot];
    const size = this.#looks.plotSize;
    const { inset } = this.#looks.sign;
    return new THREE.Vector3(
      (spot?.x ?? 0) - size / 2 + inset.x,
      this.#looks.bedHeight,
      (spot?.z ?? 0) + size / 2 - inset.z,
    );
  }

  /** The middle of a plot's sign board (where its picture goes), or one of its side edges. */
  signBoard(plot: number, side: -1 | 0 | 1 = 0): THREE.Vector3 {
    const { post, board } = this.#looks.sign;
    return this.signBase(plot).add(
      new THREE.Vector3((side * board.w) / 2, post - board.h / 2, 0.03),
    );
  }

  /** Grid squares a side in each plot's soil (a graphics tier's). */
  setSegments(segments: number): void {
    for (const plot of this.#plots) {
      plot.soil.setSegments(segments);
      plot.key = '';
    }
  }

  /** What a plot's sign board says (its pinned crop's icon and seeds left), painted on it. */
  signText(plot: number, words: SignWords | undefined): void {
    this.#signs.write(plot, words);
  }

  /** Whether the plants and signs cast shadows (the high tier). */
  setShadows(on: boolean): void {
    for (const mesh of [this.#leaves, this.#stems, this.#petals, this.#disks, this.#florets]) {
      mesh.castShadow = on;
    }
    this.#signs.setShadows(on);
    for (const plot of this.#plots) plot.soil.setShadows(on);
  }

  /** Shows or hides a plot's signpost and soil (plots not open yet are hidden). */
  #show(plot: number, on: boolean): void {
    const parts = this.#plots[plot];
    if (parts) parts.soil.group.visible = on;
  }

  /**
   * Draws every plot as `looks` has them (one entry a plot, `undefined` for plots not open yet:
   * hidden). `time` (seconds) sways the ripe plants.
   */
  update(looks: readonly (PlotLook | undefined)[], time: number): void {
    const counts = { leaves: 0, stems: 0, petals: 0, disks: 0, florets: 0 };
    this.#plots.forEach((parts, index) => {
      const look = looks[index];
      const spot = this.#spots[index];
      this.#show(index, Boolean(look));
      this.#signs.show(index, Boolean(look));
      if (!look || !spot) return;
      parts.soil.tick(time);
      if (look.live || look.key !== parts.key) {
        parts.soil.update(look.soil);
        parts.key = look.live ? '' : look.key;
      }
      const crop = look.crop;
      if (!crop || look.seeds < 1) return;
      const placed = plantSpots(look.seeds, Math.max(look.soil.mound, 0.2));
      placed.forEach((at, plantIndex) => {
        const plant = parts.plants[plantIndex];
        if (!plant) return;
        const base = new THREE.Vector3(
          spot.x + at.x,
          parts.soil.heightAt(at.x, at.z) - 0.01,
          spot.z + at.z,
        );
        this.#drawPlant(crop, look, base, plant, time + index * 0.7 + plantIndex, counts);
      });
    });
    this.#leaves.count = counts.leaves;
    this.#stems.count = counts.stems;
    this.#petals.count = counts.petals;
    this.#disks.count = counts.disks;
    this.#florets.count = counts.florets;
    for (const mesh of [this.#leaves, this.#stems, this.#petals, this.#disks, this.#florets]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  #drawPlant(
    crop: Crop,
    look: PlotLook,
    base: THREE.Vector3,
    plant: { turn: number; lean: number },
    time: number,
    counts: Record<'leaves' | 'stems' | 'petals' | 'disks' | 'florets', number>,
  ): void {
    const { stages } = this.#looks;
    const pop = popScale(look.pop);
    if (look.stage === 'seed') return;
    const grown = Math.min(Math.max(look.growth, 0), 1);
    const size = (0.22 + 0.78 * grown) * pop;
    const ripe = look.stage === 'ripe';
    const sway = ripe ? Math.sin(time * 1.6) * 0.06 : 0;
    const leaf = new THREE.Color(crop.look.leaf);
    const up = new THREE.Vector3(0, 1, 0);
    if (crop.look.shape === 'rosette') {
      // Long leaves round the middle, rising as they grow.
      const length = crop.look.height * size;
      for (let index = 0; index < ROSETTE_LEAVES; index++) {
        const turn = plant.turn + (index / ROSETTE_LEAVES) * Math.PI * 2;
        const rise = 0.5 + grown * 0.45 + (index % 2) * 0.12;
        const quaternion = new THREE.Quaternion()
          .setFromAxisAngle(up, turn)
          .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -rise));
        this.#set(this.#leaves, counts.leaves, base, quaternion, length, leaf);
        counts.leaves++;
      }
      // Ripe: a stalk of yellow flowers out of the middle.
      if (grown >= stages.grown) {
        const bloom = ripe ? 1 : (grown - stages.grown) / Math.max(1 - stages.grown, 0.01);
        const tall = crop.look.height * 1.15 * size;
        const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), sway);
        this.#setScaled(this.#stems, counts.stems++, base, tilt, 0.012, tall, crop.look.stem);
        const top = new THREE.Vector3(0, tall, 0).applyQuaternion(tilt).add(base);
        const flower = new THREE.Color(ripe ? crop.look.flower : crop.look.stem);
        this.#set(this.#florets, counts.florets++, top, tilt, 0.4 + bloom * 0.8 * pop, flower);
      }
      return;
    }
    // A stalk: up it grows, two leaves halfway, and its head once it's grown.
    const tall = crop.look.height * size;
    const tilt = new THREE.Quaternion()
      .setFromAxisAngle(new THREE.Vector3(0, 0, 1), plant.lean * grown + sway)
      .multiply(new THREE.Quaternion().setFromAxisAngle(up, plant.turn));
    this.#setScaled(
      this.#stems,
      counts.stems++,
      base,
      tilt,
      0.022 + grown * 0.012,
      tall,
      crop.look.stem,
    );
    for (let index = 0; index < STALK_LEAVES; index++) {
      const at = new THREE.Vector3(0, tall * (0.35 + index * 0.18), 0)
        .applyQuaternion(tilt)
        .add(base);
      const quaternion = tilt
        .clone()
        .multiply(new THREE.Quaternion().setFromAxisAngle(up, index * Math.PI + 0.4))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.5));
      this.#set(this.#leaves, counts.leaves, at, quaternion, 0.26 * size, leaf);
      counts.leaves++;
    }
    if (grown >= stages.grown) {
      const bloom = ripe
        ? 1
        : 0.35 + (0.4 * (grown - stages.grown)) / Math.max(1 - stages.grown, 0.01);
      const top = new THREE.Vector3(0, tall, 0).applyQuaternion(tilt).add(base);
      // The head turns to face the sun and the camera: up and toward +z.
      const face = tilt
        .clone()
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.85));
      const head = bloom * pop * Math.max(size, 0.6);
      this.#set(this.#disks, counts.disks++, top, face, head, new THREE.Color(crop.look.centre));
      // Petals only open once it's ripe; till then, a green bud.
      const petals = ripe ? new THREE.Color(crop.look.flower) : leaf;
      this.#set(this.#petals, counts.petals++, top, face, ripe ? head : head * 0.55, petals);
    }
  }

  #set(
    mesh: THREE.InstancedMesh,
    index: number,
    at: THREE.Vector3,
    quaternion: THREE.Quaternion,
    scale: number,
    color?: THREE.Color,
  ): void {
    if (index >= mesh.instanceMatrix.count) return;
    this.#matrix.compose(at, quaternion, new THREE.Vector3(scale, scale, scale));
    mesh.setMatrixAt(index, this.#matrix);
    if (color && mesh.instanceColor) mesh.setColorAt(index, color);
  }

  #setScaled(
    mesh: THREE.InstancedMesh,
    index: number,
    at: THREE.Vector3,
    quaternion: THREE.Quaternion,
    radius: number,
    height: number,
    color: string,
  ): void {
    if (index >= mesh.instanceMatrix.count) return;
    this.#matrix.compose(at, quaternion, new THREE.Vector3(radius * 2, height, radius * 2));
    mesh.setMatrixAt(index, this.#matrix);
    mesh.setColorAt(index, this.#color.set(color));
  }

  #instanced(geometry: THREE.BufferGeometry, count: number, tinted: boolean): THREE.InstancedMesh {
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(count, 1));
    // Every instance takes its own colour (each crop's leaves, stems, petals).
    mesh.setColorAt(0, new THREE.Color(0xffffff));
    if (!tinted) mesh.castShadow = false;
    mesh.count = 0;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  dispose(): void {
    for (const plot of this.#plots) plot.soil.dispose();
    this.#signs.dispose();
    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh) (child.geometry as THREE.BufferGeometry).dispose();
    });
  }
}

/** A sign's painted words: the canvas they're drawn on (at most this wide, px), as a texture. */
const SIGN_CANVAS = 256;
/** Dark paint soaked into the wood, with a pale lip under it so it reads as burnt in. */
const SIGN_INK = { paint: 'rgb(48 24 8 / 0.88)', lip: 'rgb(255 228 180 / 0.35)', icon: 0.85 };

/** A sign's words: its crop's icon and a count. */
export interface SignWords {
  icon: string;
  count: string;
}

/** One board's words: a small canvas texture on a quad just in front of the board. */
interface SignLabel {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  mesh: THREE.Mesh;
  text: string;
}

/**
 * A wooden signpost at each base: a post and a board, one draw each (hidden ones squashed), and
 * each board's words painted on it in the scene, so they take its tilt, perspective and light.
 */
class Signposts {
  readonly group = new THREE.Group();
  readonly #bases: readonly THREE.Vector3[];
  readonly #posts: THREE.InstancedMesh;
  readonly #boards: THREE.InstancedMesh;
  readonly #shown: boolean[];
  readonly #matrix = new THREE.Matrix4();
  /** A touch of lean, so each looks pushed in by hand. */
  readonly #lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.08, 0.12, 0.04));

  readonly #sign: Farming['looks']['sign'];
  readonly #labels: SignLabel[];

  constructor(sign: Farming['looks']['sign'], bases: readonly THREE.Vector3[]) {
    this.#sign = sign;
    this.#bases = bases;
    const { post, postWidth, board } = sign;
    this.#posts = new THREE.InstancedMesh(
      new THREE.BoxGeometry(postWidth, post, postWidth).translate(0, post / 2, 0),
      new THREE.MeshLambertMaterial({ color: COLORS.post }),
      bases.length,
    );
    this.#boards = new THREE.InstancedMesh(
      new THREE.BoxGeometry(board.w, board.h, board.d),
      new THREE.MeshLambertMaterial({ color: COLORS.sign }),
      bases.length,
    );
    this.group.add(this.#posts, this.#boards);
    // The words cover most of the board's face, just in front of it.
    const face = new THREE.PlaneGeometry(board.w * 0.94, board.h * 0.9);
    this.#labels = bases.map((base) => {
      const canvas = document.createElement('canvas');
      canvas.width = SIGN_CANVAS;
      canvas.height = Math.round((SIGN_CANVAS * board.h * 0.9) / (board.w * 0.94));
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      const mesh = new THREE.Mesh(
        face,
        new THREE.MeshLambertMaterial({ map: texture, transparent: true, depthWrite: false }),
      );
      const middle = new THREE.Vector3(0, post - board.h / 2, 0.03 + board.d / 2 + 0.002);
      mesh.position.copy(middle.applyQuaternion(this.#lean).add(base));
      mesh.quaternion.copy(this.#lean);
      mesh.visible = false;
      this.group.add(mesh);
      return { canvas, texture, mesh, text: '' };
    });
    this.#shown = bases.map(() => false);
    bases.forEach((_, index) => {
      this.show(index, true);
    });
  }

  show(index: number, on: boolean): void {
    const base = this.#bases[index];
    if (!base || this.#shown[index] === on) return;
    this.#shown[index] = on;
    const scale = new THREE.Vector3().setScalar(on ? 1 : 0);
    this.#matrix.compose(base, this.#lean, scale);
    this.#posts.setMatrixAt(index, this.#matrix);
    const { post, board: size } = this.#sign;
    const board = new THREE.Vector3(0, post - size.h / 2, 0.03)
      .applyQuaternion(this.#lean)
      .add(base);
    this.#matrix.compose(board, this.#lean, scale);
    this.#boards.setMatrixAt(index, this.#matrix);
    this.#posts.instanceMatrix.needsUpdate = true;
    this.#boards.instanceMatrix.needsUpdate = true;
    const label = this.#labels[index];
    if (label) label.mesh.visible = on && label.text !== '';
  }

  /** Paints a board's words (redrawn only when they change); none leaves it blank. */
  write(index: number, words: SignWords | undefined): void {
    const label = this.#labels[index];
    const text = words ? `${words.icon}${words.count}` : '';
    if (!label || label.text === text) return;
    label.text = text;
    label.mesh.visible = this.#shown[index] === true && text !== '';
    const { canvas } = label;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!words) return;
    // The data's share of the board's height, on a canvas that's 0.9 of it.
    const size = Math.round((canvas.height * this.#sign.text) / 0.9);
    context.font = `900 ${String(size)}px system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const { icon, count } = words;
    const iconWidth = context.measureText(icon).width;
    const countWidth = context.measureText(count).width;
    const gap = size * 0.08;
    let x = (canvas.width - iconWidth - gap - countWidth) / 2;
    const y = canvas.height / 2 + size * 0.04;
    // The icon a little faded into the wood, the count in dark paint with a pale lip under it.
    context.globalAlpha = SIGN_INK.icon;
    context.fillText(icon, x + iconWidth / 2, y);
    context.globalAlpha = 1;
    x += iconWidth + gap;
    context.fillStyle = SIGN_INK.lip;
    context.fillText(count, x + countWidth / 2, y + Math.max(size * 0.04, 1));
    context.fillStyle = SIGN_INK.paint;
    context.fillText(count, x + countWidth / 2, y);
    label.texture.needsUpdate = true;
  }

  /** The posts and boards cast shadows on the high tier; the painted words never do. */
  setShadows(on: boolean): void {
    this.#posts.castShadow = on;
    this.#boards.castShadow = on;
  }

  dispose(): void {
    for (const label of this.#labels) {
      label.texture.dispose();
      (label.mesh.material as THREE.Material).dispose();
    }
  }
}

/**
 * Where `count` plants (1 to 5) stand on a mound `radius` across, from its middle: one in the
 * middle, a pair, a triangle, a square, or a square round one.
 */
export function plantSpots(count: number, radius: number): { x: number; z: number }[] {
  const step = radius * 0.55;
  if (count <= 1) return [{ x: 0, z: 0 }];
  const ring = count === 5 ? 4 : count;
  const spots = Array.from({ length: ring }, (_, index) => {
    const angle = (index / ring) * Math.PI * 2 + (ring === 4 ? Math.PI / 4 : Math.PI / 2);
    return { x: Math.cos(angle) * step, z: Math.sin(angle) * step };
  });
  return count === 5 ? [{ x: 0, z: 0 }, ...spots] : spots;
}

/** A pop as something goes in or comes out: overshoots a touch, then settles at 1. */
function popScale(pop: number): number {
  if (pop >= 1) return 1;
  const t = Math.max(pop, 0);
  return 1 + Math.sin(t * Math.PI) * 0.25 - (1 - t) * 0.6;
}

/** Geometries merged into one (they must share their attributes), or `fallback` if they can't be. */
function merged(geometries: THREE.BufferGeometry[], fallback: THREE.BufferGeometry) {
  return (mergeGeometries(geometries) as THREE.BufferGeometry | null) ?? fallback;
}
