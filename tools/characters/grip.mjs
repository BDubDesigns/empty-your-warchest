// Measures where a character's hands are through a clip, to fit a tool to a hand bone
// (src/data/characters.ts `tools`; tools/characters/HOLDING.md says how to use it). Reads the shipped
// clips GLB and a character's GLB (their JSON and buffers only: no images), poses the skeleton with
// three.js's own mixer, and prints for `samples` times through the clip:
//   - each finger's joints in the hand bone's frame (where the fist's hole is, and whether it
//     closes: a closed fist's tips come back toward -x on the right hand, +x on the left);
//   - the other hand's grip in this hand's frame (constant through the clip if both hands hold one
//     rigid tool; drifting a lot means a one-handed clip);
//   - the hand's axes in the world (the figure faces +z, y up), to see which way a held tool points.
// usage (from the repo root): node tools/characters/grip.mjs <clip> [r|l] [samples] [model]
import fs from 'node:fs';
import path from 'node:path';

const [clipName, side = 'r', samples = '4', model = 'worker'] = process.argv.slice(2);
if (!clipName)
  throw new Error('usage: node tools/characters/grip.mjs <clip> [r|l] [samples] [model]');
const root = process.cwd();
const THREE = await import(path.join(root, 'node_modules/three/build/three.module.js'));
const { GLTFLoader } = await import(
  path.join(root, 'node_modules/three/examples/jsm/loaders/GLTFLoader.js')
);
const bytes = (file) => {
  const data = fs.readFileSync(file);
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
};
const glbJson = (file) => {
  const data = fs.readFileSync(file);
  return JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8'));
};
const clips = await new GLTFLoader().parseAsync(
  bytes(path.join(root, 'public/models/characters/clips.glb')),
  '',
);
const clip = clips.animations.find((entry) => entry.name === clipName);
if (!clip)
  throw new Error(`No clip "${clipName}": ${clips.animations.map((a) => a.name).join(', ')}`);

// The character's node tree (its bones' rest lengths), without its meshes.
const gltf = glbJson(path.join(root, `public/models/characters/${model}-high.glb`));
const nodes = gltf.nodes.map((node) => {
  const object = new THREE.Object3D();
  object.name = node.name ?? '';
  if (node.translation) object.position.fromArray(node.translation);
  if (node.rotation) object.quaternion.fromArray(node.rotation);
  if (node.scale) object.scale.fromArray(node.scale);
  return object;
});
gltf.nodes.forEach((node, index) => {
  for (const child of node.children ?? []) nodes[index].add(nodes[child]);
});
const figure = new THREE.Group();
for (const index of gltf.scenes[0].nodes) figure.add(nodes[index]);
const mixer = new THREE.AnimationMixer(figure);
mixer.clipAction(clip).play();

const other = side === 'r' ? 'l' : 'r';
const bone = (name) => figure.getObjectByName(name);
const fmt = (vector) =>
  vector
    .toArray()
    .map((value) => value.toFixed(3))
    .join(', ');
const inHand = (object, inverse) =>
  object.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);

console.log(`${clip.name}: ${clip.duration.toFixed(2)} s, hand_${side}`);
for (let index = 0; index < Number(samples); index++) {
  const time = (clip.duration * index) / Number(samples);
  mixer.setTime(time);
  figure.updateMatrixWorld(true);
  const hand = bone(`hand_${side}`);
  const inverse = hand.matrixWorld.clone().invert();
  console.log(`\nt = ${time.toFixed(2)} s`);
  for (const finger of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
    const joints = [1, 2, 3].map((joint) =>
      fmt(inHand(bone(`${finger}_0${joint}_${side}`), inverse)),
    );
    console.log(`  ${finger.padEnd(6)} ${joints.join('   ')}`);
  }
  console.log(
    `  hand_${other} in this hand's frame: ${fmt(inHand(bone(`hand_${other}`), inverse))}`,
  );
  const turn = hand.getWorldQuaternion(new THREE.Quaternion());
  for (const [axis, unit] of [
    ['x', [1, 0, 0]],
    ['y', [0, 1, 0]],
    ['z', [0, 0, 1]],
  ]) {
    console.log(
      `  hand ${axis} points to ${fmt(new THREE.Vector3(...unit).applyQuaternion(turn))} (world)`,
    );
  }
}
