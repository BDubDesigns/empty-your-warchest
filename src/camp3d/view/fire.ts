import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Camp, CampFire } from '../../data';
import { emberAge, emberAt, flicker } from '../logic/fire';

// The camp's fires (the fire pit's): crossed flame cards that glow on their own (additive, unlit,
// so they need no light), a warm glow on the ground, embers rising (one draw call of points), and,
// on High only, a flickering point light. All of it only looks, moved by the clock.

export interface CampFires {
  group: THREE.Group;
  /** Moves the flames, embers and light to `t` s. */
  animate(t: number): void;
  dispose(): void;
}

/** A canvas texture drawn once: `draw` paints a `size` px square. */
function painted(size: number, draw: (context: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2D canvas');
  draw(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A flame's shape: a teardrop, `core` at its foot to `tip` at its point, soft at the edges. */
function flameTexture(core: string, tip: string): THREE.Texture {
  return painted(64, (context) => {
    const gradient = context.createLinearGradient(0, 64, 0, 0);
    gradient.addColorStop(0, core);
    gradient.addColorStop(0.2, core);
    gradient.addColorStop(0.7, tip);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = gradient;
    context.filter = 'blur(3px)';
    context.beginPath();
    context.moveTo(32, 2);
    context.bezierCurveTo(44, 22, 56, 36, 54, 48);
    context.bezierCurveTo(52, 60, 40, 63, 32, 63);
    context.bezierCurveTo(24, 63, 12, 60, 10, 48);
    context.bezierCurveTo(8, 36, 20, 22, 32, 2);
    context.fill();
  });
}

/** A round glow, `color` in the middle fading to nothing. */
function glowTexture(color: string): THREE.Texture {
  return painted(64, (context) => {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  });
}

/**
 * The fires the layout lays, for a tier: `light` and `embers` from the tier. `after` is the render
 * order of the last see-through ground laid over the floor (the trodden earth): the fire draws
 * after it. Its glow and flames write no depth, so a ground drawn later would paint over them
 * wherever nothing solid stood nearer (the flames showed only on the bench behind the brazier).
 */
export function buildFires(
  camp: Camp,
  fires: readonly CampFire[],
  options: { light: boolean; embers: boolean; after: number },
): CampFires {
  const look = camp.fire;
  const group = new THREE.Group();
  group.name = 'fires';
  const flameMap = flameTexture(look.core, look.tip);
  const glowMap = glowTexture(look.glow.color);
  const glowing = {
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  } as const;
  const flameMaterial = new THREE.MeshBasicMaterial({
    ...glowing,
    map: flameMap,
    side: THREE.DoubleSide,
  });
  const glowMaterial = new THREE.MeshBasicMaterial({
    ...glowing,
    map: glowMap,
    opacity: look.glow.opacity,
  });
  const emberMaterial = new THREE.PointsMaterial({
    ...glowing,
    color: look.core,
    size: look.embers.size,
    sizeAttenuation: true,
  });
  // The flame cards, crossed round the upright, their feet on the ground: one mesh.
  const [width, height] = look.size;
  const cards = Array.from({ length: look.flames }, (_, index) => {
    const card = new THREE.PlaneGeometry(width, height);
    card.translate(0, height / 2, 0);
    card.rotateY((index / look.flames) * Math.PI);
    return card;
  });
  const flameGeometry = mergeGeometries(cards);
  for (const card of cards) card.dispose();
  const glowGeometry = new THREE.PlaneGeometry(look.glow.size, look.glow.size).rotateX(
    -Math.PI / 2,
  );
  const emberCount = options.embers ? look.embers.count : 0;

  const lit = fires.map((fire, index) => {
    const at = new THREE.Vector3(...fire.at);
    const flames = new THREE.Mesh(flameGeometry, flameMaterial);
    flames.position.copy(at);
    flames.renderOrder = options.after + 2;
    const glow = new THREE.Mesh(glowGeometry, glowMaterial);
    // On the ground under it.
    glow.position.set(at.x, 0.03, at.z);
    glow.renderOrder = options.after + 1;
    group.add(flames, glow);
    let embers: THREE.Points | undefined;
    if (emberCount > 0) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(emberCount * 3), 3),
      );
      embers = new THREE.Points(geometry, emberMaterial);
      embers.position.copy(at);
      embers.frustumCulled = false;
      embers.renderOrder = options.after + 3;
      group.add(embers);
    }
    let light: THREE.PointLight | undefined;
    if (options.light) {
      light = new THREE.PointLight(look.light.color, look.light.intensity, look.light.distance);
      light.position.set(at.x, at.y + look.light.height, at.z);
      group.add(light);
    }
    if (embers) embers.scale.setScalar(fire.scale);
    return { flames, glow, embers, light, phase: index * 0.37, scale: fire.scale };
  });

  return {
    group,
    animate(t) {
      const { speed, amount } = look.flicker;
      for (const fire of lit) {
        const a = flicker(t, speed, fire.phase);
        const b = flicker(t, speed * 1.3, fire.phase + 0.5);
        const k = fire.scale;
        fire.flames.scale.set(
          k * (1 + b * amount * 0.4),
          k * (1 + a * amount),
          k * (1 + b * amount * 0.4),
        );
        fire.flames.rotation.y = b * amount;
        fire.flames.rotation.z = a * amount * 0.15;
        fire.glow.scale.setScalar(k * (1 + a * amount * 0.5));
        if (fire.light) {
          fire.light.intensity = look.light.intensity * (1 + a * look.light.flicker);
        }
        const embers = fire.embers;
        if (embers) {
          const position = embers.geometry.getAttribute('position') as THREE.BufferAttribute;
          for (let index = 0; index < emberCount; index++) {
            // Near its end an ember sinks out of sight under the ground (points have no fade).
            const [x, y, z] = emberAt(t, index, look.embers);
            const gone = emberAge(t, index, look.embers.life) > 0.92;
            position.setXYZ(index, x, gone ? -100 : y + height * 0.3, z);
          }
          position.needsUpdate = true;
        }
      }
    },
    dispose() {
      flameGeometry.dispose();
      glowGeometry.dispose();
      for (const fire of lit) fire.embers?.geometry.dispose();
      for (const used of [flameMaterial, glowMaterial, emberMaterial]) used.dispose();
      flameMap.dispose();
      glowMap.dispose();
    },
  };
}
