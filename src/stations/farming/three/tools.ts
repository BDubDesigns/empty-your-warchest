import * as THREE from 'three';
import type { DigTool } from '../logic/dig';

const WOOD = 0x9a6a3c;
const STEEL = 0x9aa3a8;
const LEATHER = 0x6b4426;
const SOLE = 0x3a2a1e;
const CLOTH = 0x4a5566;

/**
 * The digging tools, built in code (only looks): a long-handled shovel with a D grip, a short hand
 * spade with a pointed blade, and a leather boot. Each is drawn with its working tip at its
 * origin (the blade's edge, the boot's toe), so `pose` can put the tip where the dirt is.
 */
export class DigTools {
  readonly group = new THREE.Group();
  readonly #tools: Record<DigTool, THREE.Group>;
  #tool: DigTool = 'shovel';
  /** The dig's swing: 0 at rest over the rim, 1 down in the hole. */
  #swing = 0;

  constructor() {
    this.#tools = { shovel: shovel(), spade: spade(), boot: boot() };
    for (const tool of Object.values(this.#tools)) {
      tool.traverse((child) => {
        child.castShadow = true;
      });
      this.group.add(tool);
    }
    this.use('shovel');
  }

  use(tool: DigTool): void {
    this.#tool = tool;
    for (const [name, model] of Object.entries(this.#tools)) model.visible = name === tool;
  }

  /**
   * Places the tool at the hole: on its rim at `angle` (radians round the hole from +x toward +z),
   * `hole` m from the middle at `at`, working at `phase` (0 to 1 through a scoop or a kick; −1 when
   * resting). The shovel and spade plunge in and lift a scoop out over the rim; the boot swings in
   * from outside, toe first.
   */
  pose(at: THREE.Vector3, hole: number, angle: number, phase: number, dt: number): void {
    const working = phase >= 0;
    const target = working ? digCurve(phase) : 0;
    this.#swing += (target - this.#swing) * (1 - Math.exp(-dt * 30));
    const swing = this.#swing;
    const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    // Facing the hole's middle from the rim.
    const yaw = Math.atan2(out.x, out.z);
    const model = this.#tools[this.#tool];
    if (this.#tool === 'boot') {
      // The kick: drawn back outside the rim, then swung in over it.
      const reach = hole + 0.22 - swing * 0.26;
      model.position.copy(at).addScaledVector(out, reach);
      model.position.y += 0.05 + (1 - swing) * 0.08;
      model.rotation.set(-0.5 + swing * 0.7, yaw, 0, 'YXZ');
      return;
    }
    // A scoop: the blade's edge from just over the rim down into the hole and back out.
    const reach = hole * (1 - swing * 0.55);
    model.position.copy(at).addScaledVector(out, reach);
    model.position.y += 0.03 + (1 - swing) * 0.06 - swing * hole * 0.25;
    model.rotation.set(0.25 + swing * 0.45, yaw, 0, 'YXZ');
  }
}

/** Through a scoop or kick (0 to 1): in fast, a beat, and out. */
function digCurve(phase: number): number {
  if (phase < 0.35) return phase / 0.35;
  if (phase < 0.55) return 1;
  return 1 - (phase - 0.55) / 0.45;
}

/** A shovel, its blade's edge at the origin, the handle up and back (toward +z, the user). */
function shovel(): THREE.Group {
  const group = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: WOOD });
  const steel = new THREE.MeshPhongMaterial({ color: STEEL, shininess: 60, specular: 0x777777 });
  // The blade: a dished plate, rounded at the tip.
  const blade = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 8, 0, Math.PI), steel);
  blade.scale.set(0.2, 0.26, 0.05);
  blade.rotation.set(0, 0, 0);
  blade.position.set(0, 0.13, 0);
  // The handle, the socket where it meets the blade, and a D grip at the top.
  const length = 0.95;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, length, 8), wood);
  handle.position.set(0, 0.26 + length / 2, 0);
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.04, 0.12, 8), steel);
  socket.position.set(0, 0.29, 0);
  const grip = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 6, 14, Math.PI), wood);
  grip.position.set(0, 0.26 + length, 0);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.11, 6), wood);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 0.26 + length + 0.055, 0);
  group.add(blade, handle, socket, grip, bar);
  // Leaning back toward the camera, as it's held.
  const held = new THREE.Group();
  group.rotation.x = 0.35;
  held.add(group);
  return held;
}

/** A hand spade (a trowel): a pointed blade and a short round handle. */
function spade(): THREE.Group {
  const group = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0xb5814c });
  const steel = new THREE.MeshPhongMaterial({ color: STEEL, shininess: 70, specular: 0x888888 });
  const blade = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 3, 1), steel);
  blade.scale.set(1, 1, 0.22);
  blade.rotation.z = Math.PI;
  blade.position.set(0, 0.08, 0);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.07, 6), steel);
  neck.position.set(0, 0.19, 0.01);
  neck.rotation.x = -0.4;
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.12, 4, 8), wood);
  handle.position.set(0, 0.29, 0.03);
  group.add(blade, neck, handle);
  // Bigger than life, so it reads on a phone beside the shovel.
  group.scale.setScalar(1.6);
  const held = new THREE.Group();
  group.rotation.x = 0.3;
  held.add(group);
  return held;
}

/** A leather boot, its toe at the origin, pointing along −z (into the hole). */
function boot(): THREE.Group {
  const group = new THREE.Group();
  const leather = new THREE.MeshLambertMaterial({ color: LEATHER });
  const sole = new THREE.MeshLambertMaterial({ color: SOLE });
  const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.17, 4, 10), leather);
  foot.rotation.x = Math.PI / 2;
  foot.scale.set(1, 1, 0.8);
  foot.position.set(0, 0.05, 0.13);
  const toe = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), leather);
  toe.scale.set(1, 0.75, 1);
  toe.position.set(0, 0.045, 0.04);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.24, 12), leather);
  shaft.position.set(0, 0.2, 0.22);
  // The leg in it, so it reads as a kick and not a pipe: trousers up out of the frame.
  const leg = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.072, 0.3, 12),
    new THREE.MeshLambertMaterial({ color: CLOTH }),
  );
  leg.position.set(0, 0.42, 0.24);
  leg.rotation.x = 0.12;
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.3), sole);
  bottom.position.set(0, 0.0, 0.14);
  group.add(foot, toe, shaft, leg, bottom);
  group.scale.setScalar(1.1);
  const held = new THREE.Group();
  held.add(group);
  return held;
}
