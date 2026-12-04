import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { textureBytes } from '../../bench/logic/stats';
import type { GraphicsTier } from '../../core';
import type { CharacterClip, Characters, CharacterTool } from '../../data';

// The characters' models and clips on one graphics tier, loaded once and shared: each placed
// character is a clone (`place`) with its own mixer, playing the shared clips by bone name, and
// holding its tools (an axe, a bow) fixed to its hand bones, so they follow every clip.

/** A character placed in a scene: its model, and the mixer that plays its clips. */
export interface PlacedCharacter {
  /** Turned to face +z, its feet at the origin. */
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  /** Plays a clip, blending from what it was playing (from `offset` s into it). */
  play(clip: string, offset?: number): void;
  /** What it's playing. */
  readonly clip: string;
}

export interface CharacterKit {
  tier: GraphicsTier;
  /** A copy of a character, playing the idle clip, holding `tools` (ids; the kit must have them). */
  place(model: string, tools?: readonly string[]): PlacedCharacter;
  /** Each character's triangles (its GLB on this tier), by model id. */
  triangles: Map<string, number>;
  /** The skeleton's bone count. */
  bones: number;
  /** A clip's length (s). */
  clipSeconds(clip: string): number;
  /** GPU memory (MB) of the colour maps, with their mipmaps. */
  textureMB(): number;
  dispose(): void;
}

/**
 * A matte copy of `source` (its colour map and colour only), one per material name: several characters share a
 * map (the guards' looks), and each GLB loads its own copy of the image, so the first is kept for
 * all of them and the others freed (one texture on the graphics card per map, not one per GLB).
 */
function lambert(
  source: THREE.MeshStandardMaterial,
  anisotropy: number,
  shared: Map<string, THREE.MeshLambertMaterial>,
): THREE.MeshLambertMaterial {
  const known = shared.get(source.name);
  if (known) {
    if (source.map !== known.map) source.map?.dispose();
    source.dispose();
    return known;
  }
  if (source.map) source.map.anisotropy = anisotropy;
  // Its colour too: a model without a map (the archery's bow) is coloured by it alone.
  const material = new THREE.MeshLambertMaterial({
    name: source.name,
    map: source.map,
    color: source.color,
  });
  source.dispose();
  shared.set(source.name, material);
  return material;
}

/** The models a screen asks for (by id), or every one. */
function chosen(characters: Characters, only?: readonly string[]): Characters['models'] {
  return only ? characters.models.filter((model) => only.includes(model.id)) : characters.models;
}

/** The tools a screen asks for (by id). */
function chosenTools(characters: Characters, tools: readonly string[]): CharacterTool[] {
  return characters.tools.filter((tool) => tools.includes(tool.id));
}

/**
 * The files `loadCharacterKit` fetches on `tier` (to warm the browser's cache ahead of it), for
 * `only` those models (by id) or every one, and those `tools`.
 */
export function characterFiles(
  characters: Characters,
  tier: GraphicsTier,
  only?: readonly string[],
  tools: readonly string[] = [],
): string[] {
  const sizes = characters.tiers[tier].textureSizes;
  const models = chosen(characters, only);
  const held = chosenTools(characters, tools);
  const maps = new Set([
    ...models.flatMap((model) => model.maps),
    ...held.flatMap((tool) => (tool.map ? [tool.map] : [])),
  ]);
  return [
    characters.clipFile,
    ...models.map((model) => model.files[tier]),
    ...new Set(held.map((tool) => tool.file)),
    ...[...maps].map((map) => `models/characters/tex-${String(sizes[map] ?? 1024)}/${map}.jpg`),
  ];
}

/**
 * Loads the characters for `tier`: each one's GLB (its colour maps from the size folder the tier
 * gives them) and the clips, for `only` those models (by id; the camp its workers, the siege its
 * guards and captain) or every one, and those `tools` (by id) they may hold. Throws if a clip the
 * data names isn't in the clips GLB, or a tool's node isn't in its file.
 */
export async function loadCharacterKit(
  characters: Characters,
  tier: GraphicsTier,
  anisotropy: number,
  only?: readonly string[],
  tools: readonly string[] = [],
): Promise<CharacterKit> {
  const wanted = chosen(characters, only);
  const held = chosenTools(characters, tools);
  const toolFiles = [...new Set(held.map((tool) => tool.file))];
  const look = characters.tiers[tier];
  const manager = new THREE.LoadingManager();
  // The GLBs name their images tex/<map>.jpg: each from the folder of the size this tier gives it.
  manager.setURLModifier((url) => {
    const match = /\/tex\/([\w-]+)\.jpg$/.exec(url);
    const map = match?.[1];
    const size = map === undefined ? undefined : look.textureSizes[map];
    if (map === undefined || size === undefined) return url;
    return url.replace(/\/tex\/[^/?#]+$/, `/tex-${String(size)}/${map}.jpg`);
  });
  const loader = new GLTFLoader(manager);
  const [clipFile, loadedTools, ...files] = await Promise.all([
    loader.loadAsync(characters.clipFile),
    Promise.all(toolFiles.map((file) => loader.loadAsync(file))),
    ...wanted.map((model) => loader.loadAsync(model.files[tier])),
  ]);
  const clips = new Map(clipFile.animations.map((clip) => [clip.name, clip]));
  for (const clip of characters.clips) {
    if (!clips.has(clip.id)) throw new Error(`${characters.clipFile} has no clip "${clip.id}"`);
  }
  const plays = new Map<string, CharacterClip>(characters.clips.map((clip) => [clip.id, clip]));

  const models = new Map<string, THREE.Object3D>();
  const triangles = new Map<string, number>();
  const materials = new Set<THREE.MeshLambertMaterial>();
  // One material (and colour map) per map, whichever GLBs use it.
  const shared = new Map<string, THREE.MeshLambertMaterial>();
  const geometries = new Set<THREE.BufferGeometry>();
  let bones = 0;
  wanted.forEach((model, index) => {
    const scene = files[index]?.scene;
    if (!scene) throw new Error(`No scene in ${model.files[tier]}`);
    let count = 0;
    scene.traverse((child) => {
      if (!(child instanceof THREE.SkinnedMesh)) return;
      const material = child.material as THREE.Material;
      if (!(material instanceof THREE.MeshStandardMaterial)) {
        throw new Error(`${model.files[tier]}: expected its materials to be glTF's standard ones`);
      }
      const matte = lambert(material, anisotropy, shared);
      child.material = matte;
      materials.add(matte);
      const geometry = child.geometry as THREE.BufferGeometry;
      geometries.add(geometry);
      count += (geometry.index?.count ?? 0) / 3;
      bones = Math.max(bones, child.skeleton.bones.length);
    });
    triangles.set(model.id, count);
    models.set(model.id, scene);
  });

  // Each tool's node, matte, ready to copy into a hand (its file's other nodes left unused).
  const toolNodes = new Map<string, THREE.Object3D>();
  for (const tool of held) {
    const scene = loadedTools[toolFiles.indexOf(tool.file)]?.scene;
    const node = scene?.getObjectByName(tool.node);
    if (!node) throw new Error(`${tool.file} has no node "${tool.node}"`);
    node.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const material = child.material as THREE.Material;
      if (!(material instanceof THREE.MeshStandardMaterial)) {
        throw new Error(`${tool.file}: expected its materials to be glTF's standard ones`);
      }
      const matte = lambert(material, anisotropy, shared);
      child.material = matte;
      materials.add(matte);
      const geometry = child.geometry as THREE.BufferGeometry;
      geometries.add(geometry);
    });
    toolNodes.set(tool.id, node);
  }

  /** Fixes a copy of each of `tools` to its bone in `figure` (a character's copy). */
  function hold(figure: THREE.Object3D, tools: readonly string[]): void {
    for (const id of tools) {
      const tool = held.find((entry) => entry.id === id);
      const node = toolNodes.get(id);
      if (!tool || !node) throw new Error(`Tool "${id}" isn't loaded`);
      const bone = figure.getObjectByName(tool.bone);
      if (!bone) throw new Error(`No bone "${tool.bone}" to hold "${id}"`);
      // A frame in the bone's (where the grip goes), the tool's own placing in its file inside it.
      const grip = new THREE.Group();
      grip.name = `tool:${id}`;
      grip.position.fromArray(tool.at);
      grip.rotation.set(
        THREE.MathUtils.degToRad(tool.turn[0]),
        THREE.MathUtils.degToRad(tool.turn[1]),
        THREE.MathUtils.degToRad(tool.turn[2]),
      );
      grip.scale.setScalar(tool.scale);
      const copy = node.clone();
      copy.traverse((child) => {
        child.castShadow = true;
      });
      grip.add(copy);
      bone.add(grip);
    }
  }

  function place(id: string, tools: readonly string[] = []): PlacedCharacter {
    const source = models.get(id);
    const model = characters.models.find((entry) => entry.id === id);
    if (!source || !model) throw new Error(`Unknown character "${id}"`);
    const copy = SkeletonUtils.clone(source);
    copy.rotation.y = THREE.MathUtils.degToRad(model.turn);
    copy.traverse((child) => {
      if (!(child instanceof THREE.SkinnedMesh)) return;
      child.castShadow = true;
      // A clip carries him past his bind pose's bounds (he falls a body length): always drawn.
      child.frustumCulled = false;
    });
    hold(copy, tools);
    const root = new THREE.Group();
    root.name = id;
    root.add(copy);
    const mixer = new THREE.AnimationMixer(copy);
    const actions = new Map<string, THREE.AnimationAction>();
    const action = (name: string): THREE.AnimationAction => {
      let made = actions.get(name);
      if (!made) {
        const clip = clips.get(name);
        if (!clip) throw new Error(`Unknown clip "${name}"`);
        made = mixer.clipAction(clip);
        const play = plays.get(name)?.play ?? 'loop';
        if (play !== 'loop') {
          made.setLoop(THREE.LoopOnce, 1);
          made.clampWhenFinished = true;
        }
        actions.set(name, made);
      }
      return made;
    };
    let current = '';
    const placed: PlacedCharacter = {
      root,
      mixer,
      get clip() {
        return current;
      },
      play(name, offset = 0) {
        const next = action(name);
        const previous = actions.get(current);
        next.reset();
        next.time = offset;
        next.play();
        if (previous && previous !== next)
          next.crossFadeFrom(previous, characters.fadeSeconds, false);
        current = name;
      },
    };
    // A clip played once goes back to idle; one held stays on its last frame.
    mixer.addEventListener('finished', (event) => {
      const done = (event as unknown as { action: THREE.AnimationAction }).action.getClip().name;
      if (done === current && plays.get(done)?.play === 'once') placed.play(characters.idleClip);
    });
    placed.play(characters.idleClip);
    return placed;
  }

  return {
    tier,
    place,
    triangles,
    bones,
    clipSeconds: (clip) => clips.get(clip)?.duration ?? 0,
    textureMB() {
      const textures = new Set<THREE.Texture>();
      for (const material of materials) {
        const map = material.map;
        if (map) textures.add(map);
      }
      let bytes = 0;
      for (const texture of textures) {
        const image = texture.image as { width?: number; height?: number } | null;
        bytes += textureBytes(image?.width ?? 0, image?.height ?? 0);
      }
      return Math.round((bytes / (1024 * 1024)) * 10) / 10;
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
    },
  };
}
