import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundMesh, groundTextures, wornGround } from '../../app/ground';
import { loadModel } from '../../app/models';
import { scatter, type Placement } from '../../app/scatter';
import { BARK_TINT, barkTextures, barkUvs, drawEndGrain } from '../../app/woodGrain';
import { textureBytes } from '../../bench/logic/stats';
import { Batch } from '../../castle/view/batch';
import { block, drum, tidy, type Skin } from '../../castle/view/stonework';
import type { StepKind } from '../logic/assemble';
import type { AssemblyStep } from './assembly';
import { buildBrews } from './brew';
import { buildFires } from './fire';
import { Rng } from '../../core';
import type { GraphicsTier } from '../../core/graphics';
import {
  fieldBox,
  insidePalisade,
  layoutCamp,
  type Camp,
  type CampLayout,
  type CampPlaced,
  type CampPlan,
  type LaidHouse,
} from '../../data';

// The castle camp in three.js, built from its layout (src/data/campLayout.ts): the kit's pieces
// where the layout puts them, merged into one mesh per material (as the siege castle's statics
// are), the palisade's stakes as instances of one stake, the trees as instances of one tree, and
// the trodden ground (the lane, the path out, the plots) as one soft-edged mesh. So the whole camp
// is a couple of dozen draw calls on either tier. Only looks: the layout says where everything is.

export interface CampScene {
  scene: THREE.Scene;
  layout: CampLayout;
  /**
   * The roofs that lift, by station: each its own mesh, on a hinge along its back (the group's
   * origin, at the roof's back edge), so collecting its pile can lift it open.
   */
  roofs: Map<string, THREE.Object3D>;
  /**
   * The lid of the warchest's chest at the keep's door, on its hinge (rotate it about x to open
   * it); the chest's base is merged with the camp.
   */
  chestLid: THREE.Object3D;
  /** The last of the see-through ground layers' draw order: what lies on the ground draws after. */
  groundOrder: number;
  /** Texture memory (MB) and the camp's own triangles and meshes, once its textures are in. */
  measure(): { textureMB: number; geometryMB: number; triangles: number; meshes: number };
  /**
   * The building being built (`assembling`), its pieces apart in the order they go up (walls,
   * corners, roof, inside, props), each in its place: an Assembly moves them. `finish` merges them
   * back into a few meshes once it's done (its roof stays apart if it lifts).
   */
  assembly?: { building: string; steps: AssemblyStep[]; finish: () => void };
  /** Moves what moves on its own (the fire) to `t` s. */
  animate(t: number): void;
  dispose(): void;
}

/** One mesh of a piece: its shape, material and place in the piece. */
interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrix: THREE.Matrix4;
}

const UP = new THREE.Vector3(0, 1, 0);
/** How far inside a house's walls its dark inside sits (m), behind the open windows. */
const INSIDE_INSET = 0.35;
const textureKeys = ['map', 'alphaMap'] as const;

function texturesOf(material: THREE.Material): THREE.Texture[] {
  const record = material as unknown as Partial<Record<string, unknown>>;
  return textureKeys
    .map((key) => record[key])
    .filter((value): value is THREE.Texture => value instanceof THREE.Texture);
}

/** A matrix placing a piece at `at`, turned `turn` radians about y, scaled. */
function placed(at: readonly [number, number, number], turn: number, scale = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromAxisAngle(UP, turn),
    new THREE.Vector3(scale, scale, scale),
  );
}

/** The fade at the trodden ground's edges, by its second uv set: 0 at the rim, 1 inside. */
function edgeFade(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2D canvas');
  const image = context.createImageData(size, size);
  const ramp = (t: number) => {
    const k = Math.min(1, Math.max(0, t / 0.32));
    return k * k * (3 - 2 * k);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const value = Math.round(ramp(Math.min(u, 1 - u)) * ramp(Math.min(v, 1 - v)) * 255);
      const index = (y * size + x) * 4;
      image.data[index] = image.data[index + 1] = image.data[index + 2] = value;
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.channel = 1;
  return texture;
}

/**
 * Builds the camp for a graphics tier, by `plan` (which building is on which plot). `anisotropy`
 * sharpens the ground and the walls seen at a slant (at most what the GPU has). The roofs of the
 * stations in `lifting` can lift open (their piles are collected). The farm's field has `beds` beds
 * (the player's farm plots; the data's starting count without one). The building `assembling` (one
 * just upgraded) is built in pieces, to go up one by one (the scene's `assembly`).
 */
export async function buildCampScene(
  camp: Camp,
  plan: CampPlan,
  tier: GraphicsTier,
  anisotropy: number,
  lifting: ReadonlySet<string> = new Set(),
  beds?: number,
  assembling?: string,
): Promise<CampScene> {
  const look = camp.tiers[tier];
  const manager = new THREE.LoadingManager();
  // The kit's images are named tex/<name>: each from the folder of the size this tier gives it.
  manager.setURLModifier((url) => {
    const match = /\/tex\/([^/?#]+)$/.exec(url);
    const image = match?.[1];
    if (!image) return url;
    const size = look.textureSizes[image] ?? look.textureSize;
    return url.replace(/\/tex\/[^/?#]+$/, `/tex-${String(size)}/${image}`);
  });
  const modelKeys = Object.keys(camp.models);
  const [kit, tree, ...models] = await Promise.all([
    new GLTFLoader(manager).loadAsync(camp.kit),
    loadModel(look.trees.model),
    ...modelKeys.map((key) => loadModel(camp.models[key] ?? '')),
  ]);
  const modelByKey = new Map(modelKeys.map((key, index) => [key, models[index]]));
  const layout = layoutCamp(camp, plan, beds);

  // The kit's materials, matte (Lambert, colour map only), by name.
  const materials = new Map<string, THREE.Material>();
  kit.scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    for (const source of [child.material as THREE.Material | THREE.Material[]].flat()) {
      if (materials.has(source.name) || !(source instanceof THREE.MeshStandardMaterial)) continue;
      if (source.map) source.map.anisotropy = anisotropy;
      materials.set(
        source.name,
        new THREE.MeshLambertMaterial({
          name: source.name,
          color: source.color,
          map: source.map,
          // The props kit's potions, carrots and banners take their colour from their vertices.
          vertexColors: source.vertexColors,
          side: source.side,
          alphaTest: source.alphaTest,
        }),
      );
      source.dispose();
    }
  });
  const material = (name: string): THREE.Material => {
    const found = materials.get(name);
    if (!found) throw new Error(`The camp kit has no material "${name}"`);
    return found;
  };
  // The model files' materials (shared with the stations' screens, so only these copies are ours).
  const modelMaterials = new Map<THREE.Material, THREE.Material>();
  const modelMaterial = (source: THREE.Material): THREE.Material => {
    let made = modelMaterials.get(source);
    if (!made) {
      const lit = source instanceof THREE.MeshStandardMaterial ? source : undefined;
      made = new THREE.MeshLambertMaterial({
        name: source.name,
        color: lit?.color ?? 0xffffff,
        map: lit?.map ?? null,
      });
      modelMaterials.set(source, made);
    }
    return made;
  };
  const { scene: look3d } = camp;
  const own = {
    dark: new THREE.MeshBasicMaterial({ name: 'dark', color: '#1b1510' }),
    crops: new THREE.MeshLambertMaterial({ name: 'crops', color: look3d.crops }),
  };
  // The farm's beds: the trodden dirt's texture (shared with the grounds, so only this material is
  // ours), tinted darker as tilled soil (Brandon, Dec 3: a flat brown looked wrong by the rest).
  const soil = groundTextures('troddenDirt');
  const earth = new THREE.MeshLambertMaterial({
    name: 'earth',
    color: look3d.earth,
    map: soil.map,
  });
  const tents = new Map<string, THREE.Material>();
  // The chopping stumps, in the woodcutting screen's bark (its texture is shared, so only this
  // material is ours) with an end grain of their own: made with the first stump.
  let stumpLook: { bark: THREE.Material; end: THREE.Material } | undefined;
  const stumpMaterials = () => {
    if (!stumpLook) {
      const grain = new THREE.CanvasTexture(drawEndGrain(128, 16, 5));
      grain.colorSpace = THREE.SRGBColorSpace;
      stumpLook = {
        bark: new THREE.MeshLambertMaterial({
          name: 'stump bark',
          color: BARK_TINT,
          map: barkTextures().map,
        }),
        end: new THREE.MeshLambertMaterial({ name: 'stump end', map: grain }),
      };
    }
    return stumpLook;
  };
  const timber = {
    material: material(look3d.timber.material),
    skin: { tile: look3d.timber.tile, band: look3d.timber.band } satisfies Skin,
  };

  // Each piece (a kit node or a model file) as its parts, in its own space.
  const pieces = new Map<string, Part[]>();
  const partsOfRoot = (
    root: THREE.Object3D,
    ownMaterial: (source: THREE.Material) => THREE.Material,
  ) => {
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    const parts: Part[] = [];
    root.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const list = child.material as THREE.Material | THREE.Material[];
      const source = Array.isArray(list) ? list[0] : list;
      if (!source) return;
      parts.push({
        geometry: tidy(child.geometry as THREE.BufferGeometry),
        material: ownMaterial(source),
        matrix: inverse.clone().multiply(child.matrixWorld),
      });
    });
    return parts;
  };
  const partsOf = (node: string): Part[] => {
    const cached = pieces.get(node);
    if (cached) return cached;
    const root = kit.scene.getObjectByName(node);
    if (!root) throw new Error(`The camp kit has no piece "${node}"`);
    const parts = partsOfRoot(root, (source) => material(source.name));
    pieces.set(node, parts);
    return parts;
  };
  const partsOfModel = (key: string): Part[] => {
    const cacheKey = `model:${key}`;
    const cached = pieces.get(cacheKey);
    if (cached) return cached;
    const root = modelByKey.get(key);
    if (!root) throw new Error(`The camp has no model "${key}"`);
    const parts = partsOfRoot(root, modelMaterial);
    pieces.set(cacheKey, parts);
    return parts;
  };
  const boundsOfParts = (parts: Part[], matrix = new THREE.Matrix4()): THREE.Box3 => {
    const box = new THREE.Box3();
    for (const part of parts) {
      part.geometry.computeBoundingBox();
      const own = part.geometry.boundingBox?.clone();
      if (own) box.union(own.applyMatrix4(matrix.clone().multiply(part.matrix)));
    }
    return box;
  };

  const batch = new Batch();
  const putParts = (parts: Part[], matrix: THREE.Matrix4, into = batch) => {
    for (const part of parts) {
      into.add(
        part.material,
        part.geometry.clone().applyMatrix4(matrix.clone().multiply(part.matrix)),
      );
    }
  };
  const put = (node: string, matrix: THREE.Matrix4, into = batch) => {
    putParts(partsOf(node), matrix, into);
  };
  const putPlaced = (piece: CampPlaced, into = batch) => {
    if (piece.decor && !look.decor) return;
    if (piece.node !== undefined) {
      put(piece.node, placed(piece.at, piece.turn, piece.scale), into);
      return;
    }
    if (piece.stump !== undefined) {
      // Bark round the side, flaring a little at its foot, and end grain on top.
      const radius = piece.stump * piece.scale;
      const height = (piece.height ?? radius * 2) * piece.scale;
      const look = stumpMaterials();
      const matrix = placed(piece.at, piece.turn);
      const side = new THREE.CylinderGeometry(radius, radius * 1.08, height, 16, 1, true);
      barkUvs(side, radius, height, 0, Math.PI * 2);
      side.translate(0, height / 2, 0);
      const top = new THREE.CircleGeometry(radius, 16)
        .rotateX(-Math.PI / 2)
        .translate(0, height, 0);
      into.add(look.bark, tidy(side).applyMatrix4(matrix));
      into.add(look.end, tidy(top).applyMatrix4(matrix));
      side.dispose();
      top.dispose();
      return;
    }
    if (piece.model === undefined) return;
    const parts = partsOfModel(piece.model);
    // A model comes in its own size: fitted to its height, standing on its spot.
    const box = boundsOfParts(parts);
    const tall = Math.max(box.max.y - box.min.y, 1e-6);
    const scale = ((piece.height ?? tall) / tall) * piece.scale;
    const lift = new THREE.Matrix4().makeTranslation(0, -box.min.y, 0);
    putParts(parts, placed(piece.at, piece.turn, scale).multiply(lift), into);
  };
  const timberBlock = (
    size: [number, number, number],
    at: [number, number, number],
    turn = 0,
    into = batch,
  ) => {
    into.add(timber.material, block(size, placed(at, turn), timber.skin));
  };

  // The building being built: its pieces in steps, each its own batch, in the order they go up.
  const steps: { kind: StepKind; batch: Batch }[] = [];
  const step = (kind: StepKind): Batch => {
    const into = new Batch();
    steps.push({ kind, batch: into });
    return into;
  };

  // A roof that lifts (`lifting`: the stations whose workers make piles) is its own batch, built
  // round its hinge: the middle of its back edge, where its walls stop (so lifting it opens the
  // front, like a lid). The rest stay merged: each lifting roof costs a draw call or two.
  const roofs = new Map<string, THREE.Object3D>();
  const roofBatches: { station: string; batch: Batch; hinge: THREE.Vector3 }[] = [];

  // The houses (and the gate's towers): the walls the layout lays, a post at each corner, a dark
  // inside behind the open windows, and the roof stretched over the walls, its pitch kept.
  const house = (laid: LaidHouse) => {
    const building = laid.id === assembling;
    if (building) {
      // Each storey's sides rise in turn, the back first and the front (its door) last.
      const sides = new Map<number, CampPlaced[]>();
      for (const piece of laid.pieces) {
        const quarter = Math.round((((piece.turn % TAU) + TAU) % TAU) / (Math.PI / 2)) % 4;
        const order = Math.round(piece.at[1] / camp.storey) * 4 + (SIDE_ORDER[quarter] ?? 0);
        sides.set(order, [...(sides.get(order) ?? []), piece]);
      }
      for (const order of [...sides.keys()].sort((a, b) => a - b)) {
        const into = step('rise');
        for (const piece of sides.get(order) ?? []) putPlaced(piece, into);
      }
    } else {
      for (const piece of laid.pieces) putPlaced(piece);
    }
    const kit = camp.wallKits[laid.walls];
    if (!kit) throw new Error(`Unknown wall kit "${laid.walls}"`);
    const storeys = Math.round(laid.height / camp.storey);
    const cornerInto = building ? step('rise') : batch;
    for (const [x, z] of laid.corners) {
      for (let level = 0; level < storeys; level++) {
        put(kit.corner, placed([x, level * camp.storey, z], 0), cornerInto);
      }
    }
    const width = laid.max[0] - laid.min[0];
    const depth = laid.max[1] - laid.min[1];
    const mid: [number, number] = [
      (laid.min[0] + laid.max[0]) / 2,
      (laid.min[1] + laid.max[1]) / 2,
    ];
    const inside = block(
      [width - INSIDE_INSET * 2, laid.height, depth - INSIDE_INSET * 2],
      placed([mid[0], 0, mid[1]], 0),
      { tile: 1 },
    );
    const { roof } = laid;
    let roofBatch = building ? step('drop') : batch;
    let hinge = new THREE.Matrix4();
    if (laid.station && lifting.has(laid.station)) {
      const at = new THREE.Vector3(mid[0], laid.height, laid.min[1] - roof.overhang);
      // Built, the lifting roof is the roof's step too: it drops in on its hinge.
      roofBatch = building ? roofBatch : new Batch();
      roofBatches.push({ station: laid.station, batch: roofBatch, hinge: at });
      hinge = new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z);
    }
    // The dark inside shows the moment the roof is on (moving, it would be a black box).
    (building ? step('appear') : batch).add(own.dark, inside);
    const parts = partsOf(roof.node);
    const bounds = boundsOfParts(parts, placed([0, 0, 0], roof.turn));
    const size = bounds.getSize(new THREE.Vector3());
    const centre = bounds.getCenter(new THREE.Vector3());
    const scaleX = (width + roof.overhang * 2) / size.x;
    const scaleZ = (depth + roof.overhang * 2) / size.z;
    const span = Math.min(scaleX, scaleZ);
    putParts(
      parts,
      hinge
        .clone()
        .multiply(
          new THREE.Matrix4().makeTranslation(
            mid[0] - centre.x * scaleX,
            laid.height,
            mid[1] - centre.z * scaleZ,
          ),
        )
        .multiply(new THREE.Matrix4().makeScale(scaleX, span, scaleZ))
        .multiply(placed([0, 0, 0], roof.turn)),
      roofBatch,
    );
    if (!roof.gables) return;
    // Gables close the roof's ends, across the ridge.
    const ridgeAlongX = roof.turn !== 0;
    const gableParts = partsOf(kit.gable);
    const gableBounds = boundsOfParts(gableParts);
    const gableScale = (ridgeAlongX ? depth : width) / (gableBounds.max.x - gableBounds.min.x);
    for (const sign of [-1, 1]) {
      const at: [number, number, number] = ridgeAlongX
        ? [sign > 0 ? laid.max[0] : laid.min[0], laid.height, mid[1]]
        : [mid[0], laid.height, sign > 0 ? laid.max[1] : laid.min[1]];
      const turn = ridgeAlongX ? (sign * Math.PI) / 2 : sign > 0 ? 0 : Math.PI;
      putParts(gableParts, hinge.clone().multiply(placed(at, turn, gableScale)), roofBatch);
    }
  };
  for (const laid of layout.houses) house(laid);
  for (const laid of layout.gate.towers) house(laid);

  // The tents: a canvas ridge tent, its ridge front to back, a dark door in front, a pole along
  // the top.
  for (const tent of layout.tents) {
    const building = tent.id === assembling;
    const canvasInto = building ? step('rise') : batch;
    const [width, height, depth] = tent.size;
    const shape = new THREE.Shape([
      new THREE.Vector2(-width / 2, 0),
      new THREE.Vector2(width / 2, 0),
      new THREE.Vector2(0, height),
    ]);
    const extruded = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    const geometry = tidy(extruded);
    extruded.dispose();
    geometry.translate(tent.at[0], 0, tent.at[1] - depth / 2);
    let canvas = tents.get(tent.color);
    if (!canvas) {
      canvas = new THREE.MeshLambertMaterial({ name: `tent ${tent.color}`, color: tent.color });
      tents.set(tent.color, canvas);
    }
    canvasInto.add(canvas, geometry);
    const door = tidy(
      new THREE.ShapeGeometry(
        new THREE.Shape([
          new THREE.Vector2(-width * 0.16, 0),
          new THREE.Vector2(width * 0.16, 0),
          new THREE.Vector2(0, height * 0.62),
        ]),
      ),
    );
    door.translate(tent.at[0], 0.01, tent.at[1] + depth / 2 + 0.02);
    canvasInto.add(own.dark, door);
    timberBlock(
      [0.14, 0.14, depth + 0.5],
      [tent.at[0], height - 0.05, tent.at[1]],
      0,
      building ? step('drop') : batch,
    );
  }

  // Every prop: the building's being built each a step, posts (stumps) rising, the rest dropping.
  for (const piece of layout.props) {
    if (assembling !== undefined && piece.building === assembling) {
      putPlaced(piece, step(piece.stump !== undefined ? 'rise' : 'drop'));
    } else {
      putPlaced(piece);
    }
  }

  // The gate: its leaves standing open into the camp, and the beam over the gap.
  const gate = camp.palisade.gate;
  for (const hinge of layout.gate.hinges) {
    const half = gate.width / 2;
    // A leaf from its hinge toward the middle, swung in (toward -z) about the hinge.
    const turn = (-hinge.side * gate.open * Math.PI) / 180;
    const leaf = block(
      [half, gate.leaf.height, gate.leaf.thickness],
      new THREE.Matrix4()
        .makeTranslation(hinge.at[0], 0, hinge.at[1])
        .multiply(new THREE.Matrix4().makeRotationY(turn))
        .multiply(new THREE.Matrix4().makeTranslation((-hinge.side * half) / 2, 0, 0)),
      timber.skin,
    );
    batch.add(timber.material, leaf);
  }
  timberBlock(
    [gate.width + 0.6, gate.beam.size, gate.beam.size],
    [camp.palisade.middle[0], gate.beam.at, layout.gate.z],
  );

  // The outside spots' own pieces: the hunting stand's posts, platform and rail; the fields'
  // furrows, crops and fence.
  const cropAt: THREE.Matrix4[] = [];
  for (const spot of camp.outside) {
    const [x, z] = spot.at;
    if (spot.kind === 'stand') {
      const [sx, sz] = spot.size;
      const rail = 1;
      for (const [cx, cz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        timberBlock([0.2, spot.height + rail, 0.2], [x + (cx * sx) / 2, 0, z + (cz * sz) / 2]);
      }
      timberBlock([sx + 0.3, 0.18, sz + 0.3], [x, spot.height, z]);
      for (const [rx, rz, along] of [
        [0, -1, true],
        [-1, 0, false],
        [1, 0, false],
      ] as const) {
        timberBlock(along ? [sx, 0.1, 0.1] : [0.1, 0.1, sz], [
          x + (rx * sx) / 2,
          spot.height + rail - 0.1,
          z + (rz * sz) / 2,
        ]);
      }
    }
    if (spot.kind === 'fields') {
      // A bed per farm plot the player has, back from the field's front.
      const field = fieldBox(spot, layout.beds);
      const sx = spot.width;
      const sz = field.max[1] - field.min[1];
      const row = spot.bed;
      const fz = (field.min[1] + field.max[1]) / 2;
      for (let index = 0; index < layout.beds; index++) {
        const rz = field.min[1] + row * (index + 0.5);
        batch.add(earth, block([sx, 0.16, row * 0.55], placed([x, 0, rz], 0), { tile: soil.tile }));
        for (let px = -sx / 2 + 0.4; px < sx / 2 - 0.2; px += 0.6) {
          cropAt.push(placed([x + px, 0.22, rz], (index * 7 + px) % Math.PI, 1));
        }
      }
      // The fence round it, a panel every `every` m along each side, a gap in the front for the
      // path's side.
      const { fence } = spot;
      const hx = sx / 2 + fence.out;
      const hz = sz / 2 + fence.out;
      const side = (from: [number, number], to: [number, number], turn: number, gap: boolean) => {
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const count = Math.max(1, Math.round(length / fence.every));
        for (let index = 0; index < count; index++) {
          if (gap && index === count - 1) continue;
          const t = (index + 0.5) / count;
          put(
            fence.node,
            placed([from[0] + (to[0] - from[0]) * t, 0, from[1] + (to[1] - from[1]) * t], turn),
          );
        }
      };
      side([x - hx, fz - hz], [x + hx, fz - hz], 0, false);
      side([x - hx, fz + hz], [x + hx, fz + hz], 0, true);
      side([x - hx, fz - hz], [x - hx, fz + hz], Math.PI / 2, false);
      side([x + hx, fz - hz], [x + hx, fz + hz], Math.PI / 2, false);
    }
  }
  // The empty plot: a short stake at each corner, staked out for the next station.
  for (const plot of layout.plots) {
    if (!plot.empty) continue;
    for (const [px, pz] of [
      [plot.min[0] + 0.3, plot.min[1] + 0.3],
      [plot.max[0] - 0.3, plot.min[1] + 0.3],
      [plot.min[0] + 0.3, plot.max[1] - 0.3],
      [plot.max[0] - 0.3, plot.max[1] - 0.3],
    ] as const) {
      timberBlock([0.14, 0.7, 0.14], [px, 0, pz]);
    }
  }

  // The warchest's chest at the keep's door: its base merged with the rest (it never moves), and
  // its lid its own, on a hinge along the lid's back bottom edge (the kit's lid sits in place over
  // the base, in the same space).
  const { chest: chestLook } = camp.collect;
  const chestAt = placed(layout.keep.chest.at, layout.keep.chest.turn, chestLook.scale);
  putParts(partsOf(chestLook.base), chestAt);

  const campGroup = batch.build();
  campGroup.name = 'camp';
  const builtRoofs = new Map<Batch, THREE.Object3D>();
  for (const { station, batch: roofBatch, hinge } of roofBatches) {
    const roof = roofBatch.build();
    roof.name = `roof ${station}`;
    roof.position.copy(hinge);
    campGroup.add(roof);
    roofs.set(station, roof);
    builtRoofs.set(roofBatch, roof);
  }
  const assembly = assembling === undefined ? undefined : buildSteps(assembling, steps, builtRoofs);
  if (assembly) for (const one of assembly.steps) campGroup.add(one.object);
  const lidParts = partsOf(chestLook.lid);
  const lidBounds = boundsOfParts(lidParts);
  const lidHinge = new THREE.Vector3(0, lidBounds.min.y, lidBounds.min.z);
  const lidBatch = new Batch();
  putParts(lidParts, new THREE.Matrix4().makeTranslation(0, -lidHinge.y, -lidHinge.z), lidBatch);
  const chestLid = lidBatch.build();
  chestLid.name = 'chest lid';
  // The lid's hinge, in the camp: the chest's place, then the hinge within it.
  const hingeAt = new THREE.Group();
  hingeAt.applyMatrix4(chestAt);
  hingeAt.add(chestLid);
  chestLid.position.copy(lidHinge);
  campGroup.add(hingeAt);

  // The palisade's stakes: one stake, drawn at every place in one call.
  const { stake } = camp.palisade;
  const body = drum(0, 0, 0, stake.radius, stake.height - stake.tip, stake.sides, timber.skin, {
    open: true,
  });
  const tip = tidy(new THREE.ConeGeometry(stake.radius, stake.tip, stake.sides, 1, true));
  tip.translate(0, stake.height - stake.tip / 2, 0);
  const stakeGeometry = mergeGeometries([body, tip]) as THREE.BufferGeometry | null;
  body.dispose();
  tip.dispose();
  if (!stakeGeometry) throw new Error("The stake's pieces don't merge");
  const stakes = new THREE.InstancedMesh(stakeGeometry, timber.material, layout.stakes.length);
  const matrix = new THREE.Matrix4();
  layout.stakes.forEach((one, index) => {
    const axis = new THREE.Vector3(Math.cos(one.leanTurn), 0, Math.sin(one.leanTurn));
    const lean = new THREE.Quaternion().setFromAxisAngle(axis, one.lean);
    const turn = new THREE.Quaternion().setFromAxisAngle(UP, one.turn);
    matrix.compose(
      new THREE.Vector3(one.x, 0, one.z),
      lean.multiply(turn),
      new THREE.Vector3(1, one.height / stake.height, 1),
    );
    stakes.setMatrixAt(index, matrix);
  });
  stakes.instanceMatrix.needsUpdate = true;
  stakes.castShadow = stakes.receiveShadow = true;
  stakes.computeBoundingSphere();
  campGroup.add(stakes);

  // The crops in the furrows: little tufts, as instances.
  if (cropAt.length > 0) {
    const tuft = tidy(new THREE.IcosahedronGeometry(0.26, 0));
    tuft.scale(1, 0.8, 1);
    const crops = new THREE.InstancedMesh(tuft, own.crops, cropAt.length);
    cropAt.forEach((at, index) => {
      crops.setMatrixAt(index, at);
    });
    crops.instanceMatrix.needsUpdate = true;
    crops.computeBoundingSphere();
    campGroup.add(crops);
  }

  // The kit's own copies are only patterns, now merged: free them.
  for (const [key, parts] of pieces) {
    if (key.startsWith('model:')) continue;
    for (const part of parts) part.geometry.dispose();
  }
  kit.scene.traverse((child) => {
    if (child instanceof THREE.Mesh) (child.geometry as THREE.BufferGeometry).dispose();
  });

  // The scene round it: the siege's sky, haze and light.
  const scene = new THREE.Scene();
  const [mx, mz] = camp.palisade.middle;
  scene.background = new THREE.Color(look3d.sky);
  scene.fog = new THREE.Fog(look3d.sky, look3d.fog[0], look3d.fog[1]);
  scene.add(new THREE.HemisphereLight(look3d.skyLight, look3d.groundLight, look3d.hemisphere));
  const sun = new THREE.DirectionalLight(look3d.sun.color, look3d.sun.intensity);
  const middle: [number, number] = [
    (camp.camera.pan.min[0] + camp.camera.pan.max[0]) / 2,
    (camp.camera.pan.min[1] + camp.camera.pan.max[1]) / 2,
  ];
  sun.position.set(
    middle[0] + look3d.sun.from[0],
    look3d.sun.from[1],
    middle[1] + look3d.sun.from[2],
  );
  sun.target.position.set(middle[0], 0, middle[1]);
  sun.castShadow = look.shadows;
  const map = look3d.shadowMap;
  sun.shadow.mapSize.set(map.size, map.size);
  const shadowCamera = sun.shadow.camera;
  shadowCamera.left = shadowCamera.bottom = -map.halfWidth;
  shadowCamera.right = shadowCamera.top = map.halfWidth;
  shadowCamera.near = 1;
  shadowCamera.far = 200;
  sun.shadow.bias = map.bias;
  scene.add(sun, sun.target, campGroup);

  // The grass, the camp's trodden yard, and the ways and plots worn into it.
  const ground = groundMesh('meadowGrass', look3d.ground, look3d.ground);
  ground.position.set(middle[0], 0, middle[1]);
  const [hx, hz] = camp.palisade.halfSize;
  const yard = wornGround('troddenDirt', hx * 2, hz * 2, { cover: 0.45, round: true, seed: 3 });
  yard.position.set(mx, yard.position.y, mz);
  const dirt = trodden(camp, layout);
  scene.add(ground, yard, dirt);
  const grounds = [ground, yard, dirt];

  // Trees: the woods by the tree line, and more round the camp (clear of the camp, the path and
  // the places along it), from the seed.
  const placements: Placement[] = [];
  const treeRng = new Rng(look3d.trees.seed);
  const [low, high] = look3d.trees.height;
  const nearPath = (point: [number, number], margin: number) =>
    camp.paths.some((path) =>
      path.points.some((from, index) => {
        const to = path.points[index + 1];
        if (!to) return false;
        return segmentDistance(point, from, to) < path.width / 2 + margin;
      }),
    );
  // Each outside station's tap box as laid (the farm's grows with its beds).
  const outsideTaps = layout.taps.filter((tap) =>
    camp.outside.some((spot) => spot.station === tap.station),
  );
  const nearSpot = (point: [number, number], margin: number, except?: string) =>
    outsideTaps.some(
      (tap) =>
        tap.station !== except &&
        point[0] > tap.min[0] - margin &&
        point[0] < tap.max[0] + margin &&
        point[1] > tap.min[1] - margin &&
        point[1] < tap.max[1] + margin,
    );
  for (const spot of camp.outside) {
    if (spot.kind !== 'forest') continue;
    const { woods } = spot;
    // The trees its workers are felling first, where they stand, a middling height.
    // (Turned by their place in the list, not from the seed, so the rest of the woods stay put.)
    woods.fell.forEach(([x, z], index) => {
      placements.push({
        x: spot.at[0] + x,
        z: spot.at[1] + z,
        height: (low + high) / 2,
        turn: index * 2.4,
      });
    });
    let tries = 0;
    let made = 0;
    while (made < look.trees.woods && tries++ < look.trees.woods * 40) {
      const point: [number, number] = [
        woods.at[0] + treeRng.range(-woods.size[0] / 2, woods.size[0] / 2),
        woods.at[1] + treeRng.range(-woods.size[1] / 2, woods.size[1] / 2),
      ];
      if (Math.hypot(point[0] - spot.at[0], point[1] - spot.at[1]) < woods.clear) continue;
      // Clear of the path, the camp and the other stations (a tree had stood in the farm's field).
      if (nearPath(point, 1.5) || insidePalisade(camp, point, -3)) continue;
      if (nearSpot(point, look3d.trees.spotGap, spot.station)) continue;
      // None in front of a woodcutter (toward the camera, +z): its canopy would hide him.
      const hides = layout.work.some(
        (work) =>
          work.station === spot.station &&
          work.spots.some(
            ([x, z]) => Math.abs(point[0] - x) < 3 && point[1] - z > 0.5 && point[1] - z < 7,
          ),
      );
      if (hides) continue;
      placements.push({
        x: point[0],
        z: point[1],
        height: treeRng.range(low, high),
        turn: treeRng.range(0, Math.PI * 2),
      });
      made++;
    }
  }
  const { near, far } = look3d.trees;
  const { pan } = camp.camera;
  let tries = 0;
  let made = 0;
  while (made < look.trees.round && tries++ < look.trees.round * 60) {
    const angle = treeRng.range(0, Math.PI * 2);
    const distance = treeRng.range(near, far);
    const point: [number, number] = [
      mx + Math.sin(angle) * distance,
      mz + Math.cos(angle) * distance,
    ];
    // Not in the strip the camera pans over (but at its sides, and behind the camp).
    const inStrip =
      Math.abs(point[0] - (pan.min[0] + pan.max[0]) / 2) < (pan.max[0] - pan.min[0]) / 2 + 7 &&
      point[1] > pan.min[1] - 10;
    if (
      inStrip ||
      nearPath(point, 3) ||
      nearSpot(point, look3d.trees.spotGap) ||
      insidePalisade(camp, point, -4)
    ) {
      continue;
    }
    placements.push({
      x: point[0],
      z: point[1],
      height: treeRng.range(low, high),
      turn: treeRng.range(0, Math.PI * 2),
    });
    made++;
  }
  const treeGroup = scatter(tree, placements);
  treeGroup.traverse((child) => {
    child.castShadow = false;
  });
  scene.add(treeGroup);

  const fires = buildFires(camp, layout.fires, {
    light: look.fireLight,
    embers: look.embers,
    after: Math.max(...grounds.map((one) => one.renderOrder)),
  });
  scene.add(fires.group);
  const brews = buildBrews(camp, layout.brews, {
    steam: tier === 'low' ? camp.brew.steam.low : camp.brew.steam.count,
    after: Math.max(...grounds.map((one) => one.renderOrder)),
  });
  scene.add(brews.group);

  const ownedMaterials = new Set<THREE.Material>([
    ...materials.values(),
    ...Object.values(own),
    ...tents.values(),
    ...(stumpLook ? [stumpLook.end] : []),
  ]);
  const MB = 1024 * 1024;
  const round = (bytes: number) => Math.round((bytes / MB) * 10) / 10;
  return {
    scene,
    layout,
    roofs,
    chestLid,
    groundOrder: Math.max(...grounds.map((one) => one.renderOrder)),
    ...(assembly && {
      assembly: {
        building: assembly.building,
        steps: assembly.steps,
        finish: () => {
          // Back into one mesh per material, the lifting roof (already on its hinge) apart.
          const merged = new Batch();
          for (const one of assembly.steps) {
            if (builtRoofs.has(one.batch)) continue;
            one.object.updateMatrixWorld(true);
            one.object.traverse((child) => {
              if (!(child instanceof THREE.Mesh)) return;
              const geometry = (child.geometry as THREE.BufferGeometry).applyMatrix4(
                child.matrixWorld,
              );
              merged.add(child.material as THREE.Material, geometry);
            });
            one.object.removeFromParent();
          }
          const group = merged.build();
          group.name = `built ${assembly.building}`;
          campGroup.add(group);
        },
      },
    }),
    measure() {
      const textures = new Set<THREE.Texture>();
      const geometries = new Set<THREE.BufferGeometry>();
      let triangles = 0;
      let meshes = 0;
      scene.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        const geometry = child.geometry as THREE.BufferGeometry;
        geometries.add(geometry);
        const copies = child instanceof THREE.InstancedMesh ? child.count : 1;
        const count = geometry.index?.count ?? geometry.getAttribute('position').count;
        triangles += (count / 3) * copies;
        meshes++;
        for (const used of [child.material as THREE.Material | THREE.Material[]].flat()) {
          for (const texture of texturesOf(used)) textures.add(texture);
          const normal = (used as Partial<THREE.MeshLambertMaterial>).normalMap;
          if (normal) textures.add(normal);
        }
      });
      let textureTotal = 0;
      for (const texture of textures) {
        const image = texture.image as { width?: number; height?: number } | null;
        const mipmaps = texture.generateMipmaps && texture.minFilter !== THREE.LinearFilter;
        textureTotal += textureBytes(image?.width ?? 0, image?.height ?? 0, { mipmaps });
      }
      if (look.shadows) textureTotal += textureBytes(map.size, map.size, { mipmaps: false });
      let geometryBytes = 0;
      for (const geometry of geometries) {
        for (const attribute of Object.values(geometry.attributes)) {
          if ('array' in attribute) geometryBytes += attribute.array.byteLength;
        }
        geometryBytes += geometry.index?.array.byteLength ?? 0;
      }
      return {
        textureMB: round(textureTotal),
        geometryMB: round(geometryBytes),
        triangles: Math.round(triangles),
        meshes,
      };
    },
    animate(t) {
      fires.animate(t);
      brews.animate(t);
    },
    dispose() {
      fires.dispose();
      brews.dispose();
      campGroup.traverse((child) => {
        if (child instanceof THREE.Mesh) (child.geometry as THREE.BufferGeometry).dispose();
        if (child instanceof THREE.InstancedMesh) child.dispose();
      });
      for (const used of ownedMaterials) {
        for (const texture of texturesOf(used)) texture.dispose();
        used.dispose();
      }
      // The models' textures are shared with the stations' screens: only our copies go. So is the
      // stumps' bark.
      for (const used of modelMaterials.values()) used.dispose();
      stumpLook?.bark.dispose();
      earth.dispose();
      // The grounds' textures are shared too: only their meshes, materials and own masks go.
      for (const mesh of grounds) {
        mesh.geometry.dispose();
        const used = mesh.material as THREE.MeshLambertMaterial;
        used.alphaMap?.dispose();
        used.dispose();
      }
      treeGroup.traverse((child) => {
        if (child instanceof THREE.InstancedMesh) {
          for (const used of [child.material as THREE.Material | THREE.Material[]].flat())
            used.dispose();
          child.dispose();
        }
      });
    },
  };
}

const TAU = Math.PI * 2;
/** A house's sides by their turn (in quarter turns from the front) to the order they go up. */
const SIDE_ORDER = [3, 2, 0, 1];

/**
 * The building being built's steps, each built as a group in its place (a lifting roof is the one
 * already built on its hinge), with how far each rises and where its dust goes. Empty steps (a
 * decor prop on Low) are left out.
 */
function buildSteps(
  building: string,
  steps: readonly { kind: StepKind; batch: Batch }[],
  roofs: ReadonlyMap<Batch, THREE.Object3D>,
): { building: string; steps: (AssemblyStep & { batch: Batch })[] } {
  const built: (AssemblyStep & { batch: Batch })[] = [];
  for (const { kind, batch } of steps) {
    const object = roofs.get(batch) ?? batch.build();
    if (object.children.length === 0) continue;
    if (!roofs.has(batch)) object.name = `${building} ${String(built.length)}`;
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const middle = box.getCenter(new THREE.Vector3());
    built.push({
      object,
      kind,
      batch,
      height: Math.max(box.max.y, 0.1),
      foot: new THREE.Vector3(middle.x, Math.max(box.min.y, 0), middle.z),
      reach: Math.max(size.x, size.z) / 2,
    });
  }
  return { building, steps: built };
}

/** How far a point is from a segment (m). */
function segmentDistance(
  point: readonly [number, number],
  a: readonly [number, number],
  b: readonly [number, number],
): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const length = dx * dx + dz * dz;
  const t =
    length === 0
      ? 0
      : Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / length));
  return Math.hypot(point[0] - (a[0] + dx * t), point[1] - (a[1] + dz * t));
}

/**
 * The trodden ground, one mesh: each path a strip along its points (a little past each end, so
 * the strips meet), and each plot a patch, all fading out at their edges (a second set of uvs
 * into a fade mask) over the grass and the yard.
 */
function trodden(camp: Camp, layout: CampLayout): THREE.Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const fades: number[] = [];
  const indices: number[] = [];
  const { tile, map, normalMap } = groundTextures('troddenDirt');
  /** A flat quad through four corners (x, z), each with its fade uv. */
  const quad = (corners: [number, number][], fade: [number, number][]) => {
    const base = positions.length / 3;
    corners.forEach(([x, z], index) => {
      positions.push(x, 0.012, z);
      uvs.push(x / tile, -z / tile);
      const [u, v] = fade[index] ?? [0.5, 0.5];
      fades.push(u, v);
    });
    // Wound to face up, whichever way round the corners come.
    const [p0, p1, p2] = corners as [[number, number], [number, number], [number, number]];
    const up = (p1[1] - p0[1]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[1] - p0[1]) > 0;
    if (up) indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    else indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  };
  for (const path of camp.paths) {
    path.points.forEach((from, index) => {
      const to = path.points[index + 1];
      if (!to) return;
      const dx = to[0] - from[0];
      const dz = to[1] - from[1];
      const length = Math.hypot(dx, dz) || 1;
      const [ax, az] = [dx / length, dz / length];
      const [nx, nz] = [-az * (path.width / 2), ax * (path.width / 2)];
      const past = path.width / 3;
      const a: [number, number] = [from[0] - ax * past, from[1] - az * past];
      const b: [number, number] = [to[0] + ax * past, to[1] + az * past];
      quad(
        [
          [a[0] - nx, a[1] - nz],
          [a[0] + nx, a[1] + nz],
          [b[0] - nx, b[1] - nz],
          [b[0] + nx, b[1] + nz],
        ],
        [
          [0, 0.5],
          [1, 0.5],
          [0, 0.5],
          [1, 0.5],
        ],
      );
    });
  }
  for (const plot of layout.plots) {
    const grow = 0.5;
    quad(
      [
        [plot.min[0] - grow, plot.min[1] - grow],
        [plot.max[0] + grow, plot.min[1] - grow],
        [plot.min[0] - grow, plot.max[1] + grow],
        [plot.max[0] + grow, plot.max[1] + grow],
      ],
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
    );
  }
  // The farm's field trodden inside its fence, a worn lane round the beds where its workers stand
  // (Brandon, Dec 3: a solid earth floor made it a brown patch with outlined rows).
  for (const spot of camp.outside) {
    if (spot.kind !== 'fields') continue;
    const { min, max } = fieldBox(spot, layout.beds).fenced;
    quad(
      [
        [min[0], min[1]],
        [max[0], min[1]],
        [min[0], max[1]],
        [max[0], max[1]],
      ],
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      positions.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(fades, 2));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshLambertMaterial({
      map,
      normalMap,
      alphaMap: edgeFade(),
      transparent: true,
      depthWrite: false,
    }),
  );
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  return mesh;
}
