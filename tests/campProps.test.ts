import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layoutCamp, tieredCampPlan, type CampLayout, type CampPlaced } from '../src/data';
import { data } from './helpers';

// The castle camp's props, against the built kit's real sizes (public/models/camp/kit.glb and
// the model files): none stands in a door's way or inside a building's walls. Brandon, Dec 2:
// a table had sat across the fletcher's door, and a bench before a workshop's. Positions are only
// data, so this is what catches the next one. Checked with the stations at every mix of their
// tiers (C2a), as each tier's building stands on the same plot.

const camp = data.camp;

type Box = { min: [number, number, number]; max: [number, number, number] };

interface Gltf {
  nodes: { name?: string; mesh?: number; children?: number[] }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min?: number[]; max?: number[] }[];
}

function readGlb(path: string): Gltf {
  const bytes = readFileSync(path);
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')) as Gltf;
}

/** The box round some nodes' meshes and their children's (no transforms: the kit has none). */
function boundsOf(gltf: Gltf, indices: readonly number[]): Box | undefined {
  let box: Box | undefined;
  const visit = (index: number): void => {
    const node = gltf.nodes[index];
    if (!node) return;
    if (node.mesh !== undefined) {
      for (const primitive of gltf.meshes[node.mesh]?.primitives ?? []) {
        const accessor = gltf.accessors[primitive.attributes.POSITION];
        const [x0 = 0, y0 = 0, z0 = 0] = accessor?.min ?? [];
        const [x1 = 0, y1 = 0, z1 = 0] = accessor?.max ?? [];
        box = box
          ? {
              min: [Math.min(box.min[0], x0), Math.min(box.min[1], y0), Math.min(box.min[2], z0)],
              max: [Math.max(box.max[0], x1), Math.max(box.max[1], y1), Math.max(box.max[2], z1)],
            }
          : { min: [x0, y0, z0], max: [x1, y1, z1] };
      }
    }
    for (const child of node.children ?? []) visit(child);
  };
  for (const index of indices) visit(index);
  return box;
}

const kit = readGlb(`public/${camp.kit}`);
const models = Object.fromEntries(
  Object.entries(camp.models).map(([key, path]) => {
    const gltf = readGlb(`public/${path}`);
    return [
      key,
      boundsOf(
        gltf,
        gltf.nodes.map((_, index) => index),
      ),
    ];
  }),
);

/** A placed prop's footprint on the ground (x, z min and max), turned and scaled. */
function footprint(piece: CampPlaced): { min: [number, number]; max: [number, number] } {
  let box: Box | undefined;
  let scale = piece.scale;
  if (piece.node !== undefined) {
    // The kit's root node of that name (the one with children, not its mesh node).
    const index = kit.nodes.findIndex((node) => node.name === piece.node && node.children);
    box = boundsOf(kit, [index]);
  } else if (piece.model !== undefined) {
    box = models[piece.model];
    if (box && piece.height !== undefined) scale *= piece.height / (box.max[1] - box.min[1]);
  } else if (piece.stump !== undefined) {
    // Its foot flares 8% wider than its top.
    const r = piece.stump * 1.08;
    box = { min: [-r, 0, -r], max: [r, piece.height ?? 0, r] };
  }
  if (!box) throw new Error(`No size for ${piece.node ?? piece.model ?? '?'}`);
  const cos = Math.cos(piece.turn);
  const sin = Math.sin(piece.turn);
  const xs: number[] = [];
  const zs: number[] = [];
  for (const x of [box.min[0], box.max[0]]) {
    for (const z of [box.min[2], box.max[2]]) {
      // As three.js turns about y.
      xs.push(piece.at[0] + scale * (x * cos + z * sin));
      zs.push(piece.at[2] + scale * (-x * sin + z * cos));
    }
  }
  return { min: [Math.min(...xs), Math.min(...zs)], max: [Math.max(...xs), Math.max(...zs)] };
}

function overlaps(
  a: { min: [number, number]; max: [number, number] },
  b: { min: [number, number]; max: [number, number] },
): boolean {
  return a.min[0] < b.max[0] && a.max[0] > b.min[0] && a.min[1] < b.max[1] && a.max[1] > b.min[1];
}

/** How far a point is from a segment (m). */
function distanceToSegment(
  [x, z]: readonly [number, number],
  [ax, az]: readonly [number, number],
  [bx, bz]: readonly [number, number],
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - (ax + t * dx), z - (az + t * dz));
}

/** Every mix of the stations' tiers: each station's tier, by its place in the data. */
function tierMixes(): number[][] {
  let mixes: number[][] = [[]];
  for (const entry of data.stationTiers) {
    mixes = mixes.flatMap((mix) => entry.tiers.map((_, index) => [...mix, index + 1]));
  }
  return mixes;
}

/**
 * The camp at a mix of tiers, and its props on the ground (not hung on a wall, a roof or a table,
 * nor sat on a low one), each named for the message.
 */
const cases = tierMixes().map((mix) => {
  const layout: CampLayout = layoutCamp(
    camp,
    tieredCampPlan(data, (station) => {
      const index = data.stationTiers.findIndex((entry) => entry.station === station);
      return mix[index] ?? 1;
    }),
  );
  const grounded = layout.props
    .filter((piece) => piece.at[1] < 0.3)
    .map((piece) => ({ piece, name: piece.node ?? piece.model ?? '?', box: footprint(piece) }));
  return { tiers: mix.join(''), layout, grounded };
});

/** How far out from a door its way in is kept clear (m), and how wide (m). */
const DOOR_REACH = 1.6;
const DOOR_WIDTH = 1.2;

describe.each(cases)("the castle camp's props, tiers $tiers", ({ layout, grounded }) => {
  it('stand clear of every door on the ground floor', () => {
    const blocked: string[] = [];
    for (const house of layout.houses) {
      for (const door of house.pieces.filter(
        (piece) => piece.node?.includes('_Door') === true && piece.at[1] === 0,
      )) {
        // Out from the door, the way its wall faces (the kit's pieces face +z before turning).
        const out: [number, number] = [Math.sin(door.turn), Math.cos(door.turn)];
        const along: [number, number] = [Math.abs(out[1]), Math.abs(out[0])];
        const middle: [number, number] = [
          door.at[0] + (out[0] * DOOR_REACH) / 2,
          door.at[2] + (out[1] * DOOR_REACH) / 2,
        ];
        const half: [number, number] = [
          (along[0] * DOOR_WIDTH + Math.abs(out[0]) * DOOR_REACH) / 2,
          (along[1] * DOOR_WIDTH + Math.abs(out[1]) * DOOR_REACH) / 2,
        ];
        const way = {
          min: [middle[0] - half[0], middle[1] - half[1]] as [number, number],
          max: [middle[0] + half[0], middle[1] + half[1]] as [number, number],
        };
        for (const prop of grounded) {
          if (overlaps(prop.box, way)) blocked.push(`${prop.name} blocks ${house.id}'s door`);
        }
      }
    }
    expect(blocked).toEqual([]);
  });

  it('stand apart from each other, but for those meant to go together', () => {
    // The cauldron's pot hangs in its tripod.
    const together = new Set(['Cauldron+CampfireTripod', 'CampfireTripod+Cauldron']);
    const clash: string[] = [];
    grounded.forEach((a, index) => {
      for (const b of grounded.slice(index + 1)) {
        if (together.has(`${a.name}+${b.name}`)) continue;
        // A hand's breadth of overlap is two props touching, not one inside the other.
        const shrunk = {
          min: [a.box.min[0] + 0.1, a.box.min[1] + 0.1] as [number, number],
          max: [a.box.max[0] - 0.1, a.box.max[1] - 0.1] as [number, number],
        };
        if (overlaps(shrunk, b.box)) {
          const at = a.piece.at.map((value) => value.toFixed(1)).join(', ');
          clash.push(`${a.name} and ${b.name} at ${at}`);
        }
      }
    });
    expect(clash).toEqual([]);
  });

  it("put each station's heap on clear ground", () => {
    const buried: string[] = [];
    for (const tap of layout.taps) {
      const [x, , z] = tap.heap;
      const spot = {
        min: [x - 0.3, z - 0.3] as [number, number],
        max: [x + 0.3, z + 0.3] as [number, number],
      };
      for (const prop of grounded) {
        if (overlaps(prop.box, spot)) buried.push(`${tap.station}'s heap is in ${prop.name}`);
      }
      for (const house of layout.houses) {
        if (overlaps(house, spot)) buried.push(`${tap.station}'s heap is in ${house.id}`);
      }
    }
    expect(buried).toEqual([]);
  });

  it('leave room for every worker, at a station or idle (Brandon, Dec 3: one stood in a barrel)', () => {
    const inside: string[] = [];
    const stands = [
      ...layout.work.flatMap((work) =>
        work.spots.map(([x, z]) => ({ who: `${work.station}'s worker`, x, z })),
      ),
      ...layout.idle.map(([x, z]) => ({ who: 'an idle worker', x, z })),
    ];
    for (const { who, x, z } of stands) {
      // A body's width round where he stands.
      const body = {
        min: [x - 0.25, z - 0.25] as [number, number],
        max: [x + 0.25, z + 0.25] as [number, number],
      };
      const at = `${x.toFixed(1)}, ${z.toFixed(1)}`;
      for (const prop of grounded) {
        if (overlaps(prop.box, body)) inside.push(`${who} at ${at} is in ${prop.name}`);
      }
      for (const house of layout.houses) {
        if (overlaps(house, body)) inside.push(`${who} at ${at} is in ${house.id}`);
      }
    }
    expect(inside).toEqual([]);
  });

  it('keep off the paths (the lane and the way out)', () => {
    const onPath: string[] = [];
    for (const path of camp.paths) {
      for (const prop of grounded) {
        const { min, max } = prop.box;
        const points: [number, number][] = [
          [min[0], min[1]],
          [max[0], min[1]],
          [min[0], max[1]],
          [max[0], max[1]],
          [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2],
        ];
        const near = path.points.slice(1).some((end, index) => {
          const start = path.points[index];
          if (!start) return false;
          return points.some((point) => distanceToSegment(point, start, end) < path.width / 2);
        });
        if (near) onPath.push(`${prop.name} is on the ${path.id} path`);
      }
    }
    expect(onPath).toEqual([]);
  });

  it('stand outside every building', () => {
    const inside: string[] = [];
    for (const house of layout.houses) {
      // A little in from the walls: a prop may stand against one.
      const walls = {
        min: [house.min[0] + 0.15, house.min[1] + 0.15] as [number, number],
        max: [house.max[0] - 0.15, house.max[1] - 0.15] as [number, number],
      };
      for (const prop of grounded) {
        if (overlaps(prop.box, walls)) inside.push(`${prop.name} is inside ${house.id}`);
      }
    }
    expect(inside).toEqual([]);
  });
});
