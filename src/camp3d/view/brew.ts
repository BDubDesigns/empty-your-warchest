import * as THREE from 'three';
import type { Camp, CampBrew } from '../../data';
import { bubbleAt, steamAt } from '../logic/brew';

// The cauldron's brew (Brandon, Dec 3: the kit's pot is an empty metal bowl, and the fire under it
// lit its inside, a bucket of flames): a glowing surface just under the rim that hides the pot's
// inside, bubbles swelling and popping on it (one instanced draw), and puffs of steam rising (a
// sprite each). All of it only looks, moved by the clock.

export interface CampBrews {
  group: THREE.Group;
  /** Moves the swirl, bubbles and steam to `t` s. */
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

/** The surface: bright in the middle, `edge` at the wall, with a few pale swirls. */
function surfaceTexture(color: string, edge: string, swirl: string): THREE.Texture {
  return painted(128, (context) => {
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, color);
    gradient.addColorStop(0.6, color);
    gradient.addColorStop(1, edge);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
    context.strokeStyle = swirl;
    context.globalAlpha = 0.35;
    context.lineWidth = 3;
    context.filter = 'blur(1.5px)';
    for (let arm = 0; arm < 3; arm++) {
      context.beginPath();
      for (let step = 0; step <= 20; step++) {
        const share = step / 20;
        const angle = (arm / 3) * Math.PI * 2 + share * 2.6;
        const out = 8 + share * 44;
        const x = 64 + Math.cos(angle) * out;
        const y = 64 + Math.sin(angle) * out;
        if (step === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.stroke();
    }
  });
}

/** A soft round puff, white in the middle fading to nothing (tinted by the material). */
export function puffTexture(): THREE.Texture {
  return painted(64, (context) => {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  });
}

/**
 * The brews the layout lays, `steam` puffs over each (the tier's). `after` is the render order of
 * the last see-through ground: the steam, which writes no depth, draws after it.
 */
export function buildBrews(
  camp: Camp,
  brews: readonly CampBrew[],
  options: { steam: number; after: number },
): CampBrews {
  const look = camp.brew;
  const group = new THREE.Group();
  group.name = 'brews';
  const surfaceMap = surfaceTexture(look.color, look.edge, look.bubbles.color);
  const glow = new THREE.Color(look.color).multiplyScalar(look.glow);
  const surfaceMaterial = new THREE.MeshLambertMaterial({
    map: surfaceMap,
    emissive: glow,
  });
  const bubbleMaterial = new THREE.MeshLambertMaterial({
    color: look.bubbles.color,
    emissive: new THREE.Color(look.bubbles.color).multiplyScalar(look.glow),
  });
  const puffMap = puffTexture();
  // One material for every puff would fade them together: each gets its own (a handful).
  const puffMaterials: THREE.SpriteMaterial[] = [];
  const surfaceGeometry = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
  // A dome, flat side down, 1 m across.
  const bubbleGeometry = new THREE.SphereGeometry(0.5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  const bubbleCount = look.bubbles.count;
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const place = new THREE.Matrix4();

  const pots = brews.map((brew) => {
    const at = new THREE.Vector3(...brew.at);
    const surface = new THREE.Mesh(surfaceGeometry, surfaceMaterial);
    surface.position.copy(at);
    surface.scale.setScalar(brew.radius);
    group.add(surface);
    let bubbles: THREE.InstancedMesh | undefined;
    if (bubbleCount > 0) {
      bubbles = new THREE.InstancedMesh(bubbleGeometry, bubbleMaterial, bubbleCount);
      bubbles.position.copy(at);
      bubbles.frustumCulled = false;
      for (let index = 0; index < bubbleCount; index++) bubbles.setMatrixAt(index, hidden);
      group.add(bubbles);
    }
    const puffs = Array.from({ length: options.steam }, () => {
      const material = new THREE.SpriteMaterial({
        map: puffMap,
        color: look.steam.color,
        transparent: true,
        depthWrite: false,
        opacity: 0,
      });
      puffMaterials.push(material);
      const puff = new THREE.Sprite(material);
      puff.renderOrder = options.after + 4;
      group.add(puff);
      return puff;
    });
    return { surface, bubbles, puffs, at, radius: brew.radius };
  });

  return {
    group,
    animate(t) {
      const turn = (t / 60) * look.swirl * Math.PI * 2;
      for (const pot of pots) {
        pot.surface.rotation.y = turn;
        const bubbles = pot.bubbles;
        if (bubbles) {
          for (let index = 0; index < bubbleCount; index++) {
            const [x, z, size] = bubbleAt(t, index, look.bubbles, pot.radius);
            if (size === 0) bubbles.setMatrixAt(index, hidden);
            else {
              // Flattened a little: a bubble on a brew, not a ball.
              place.makeScale(size, size * 0.7, size).setPosition(x, 0, z);
              bubbles.setMatrixAt(index, place);
            }
          }
          bubbles.instanceMatrix.needsUpdate = true;
        }
        pot.puffs.forEach((puff, index) => {
          const { at, size, fade } = steamAt(t, index, look.steam);
          puff.position.set(pot.at.x + at[0], pot.at.y + at[1], pot.at.z + at[2]);
          puff.scale.setScalar(size);
          puff.material.opacity = fade * look.steam.opacity;
        });
      }
    },
    dispose() {
      surfaceGeometry.dispose();
      bubbleGeometry.dispose();
      for (const pot of pots) pot.bubbles?.dispose();
      for (const used of [surfaceMaterial, bubbleMaterial, ...puffMaterials]) used.dispose();
      surfaceMap.dispose();
      puffMap.dispose();
    },
  };
}
