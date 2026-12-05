import { Rng } from '../core/rng';
import type { Camp, CampBuilding, CampPiece, GameData } from './schema';

// The castle camp laid out from its data (src/data/camp.ts): where every wall piece, prop, stake
// and tap box goes, in the world's metres. Pure, so it's tested without a renderer, and the view
// (src/camp3d/view) only draws what this says. The houses are laid as the siege castle's keep is
// (castleLayout.ts): facade letters along each side, one 2 m kit module each.

type Vec2 = [number, number];
type Vec3 = [number, number, number];

const DEG = Math.PI / 180;

/** A kit piece or a model in the world: its origin, turn (radians) and scale. */
export interface CampPlaced {
  node?: string;
  model?: string;
  /** A chopping stump's radius (m); its height is `height`. */
  stump?: number;
  at: Vec3;
  turn: number;
  scale: number;
  /** A model's height (m), when it's fitted to one. */
  height?: number;
  decor: boolean;
  /** The building it's a prop of (none for an outside spot's), so a build can raise it with it. */
  building?: string;
}

/** A house's walls, corners and roof, placed. */
export interface LaidHouse {
  id: string;
  /** The station it is, if it's one (its roof lifts when its pile is collected). */
  station?: string;
  min: Vec2;
  max: Vec2;
  /** Its walls' height (m) to the roof's foot. */
  height: number;
  walls: string;
  pieces: CampPlaced[];
  corners: Vec2[];
  roof: { node: string; turn: number; overhang: number; gables: boolean };
}

/** A house's shape: a building's, or the gate towers'. */
type HouseShape = Pick<
  Extract<CampBuilding, { kind: 'house' }>,
  'walls' | 'modules' | 'storeys' | 'facades' | 'roof'
>;

/** A canvas tent standing about `at`, `size` (x, z, height). */
export interface LaidTent {
  id: string;
  at: Vec2;
  size: Vec3;
  color: string;
}

/** One palisade stake: where it stands, how tall, and which way and how far it leans (radians). */
export interface Stake {
  x: number;
  z: number;
  height: number;
  leanTurn: number;
  lean: number;
  turn: number;
}

/** What a tap opens: a station, its box on the ground (min, max x and z) and its height. */
export interface CampTap {
  station: string;
  name: string;
  min: Vec2;
  max: Vec2;
  height: number;
  /** Where its sign hangs (x, y, z): over the middle of its box, `signs.lift` over its top. */
  sign: Vec3;
  /** Where its workers' pile shows as a heap (x, y, z), on the ground. */
  heap: Vec3;
  /** Where a collected pile flies from (x, y, z): over its middle, `collect.from` over its top. */
  from: Vec3;
}

/**
 * The keep: its box on the ground (min, max x and z) and height, and the warchest's chest at its
 * door (x, y, z, turned `turn` radians). A tap on it opens the warchest.
 */
export interface CampKeep {
  min: Vec2;
  max: Vec2;
  height: number;
  chest: { at: Vec3; turn: number };
}

/** Where a station's workers stand (x, z in the camp, facing in radians) and what they play. */
export interface CampWork {
  station: string;
  clip: string;
  spots: [number, number, number][];
  /** How high they stand (m). */
  y: number;
  /** What each of them holds (the characters' tools, by id). */
  tools: string[];
}

/** A brew in a pot in the camp (the cauldron's): its surface's middle (x, y, z) and radius. */
export interface CampBrew {
  at: Vec3;
  radius: number;
  station: string | undefined;
}

/** A fire burning in the camp (the fire pit's): where (x, y, z), how big, and whose station it is. */
export interface CampFire {
  at: Vec3;
  /** Times the camp's fire. */
  scale: number;
  station: string | undefined;
}

/**
 * Which building stands on each plot (plot id → building id; none, an empty plot). The camp's data
 * gives the default; build mode (C2) will keep the player's own in the save, where a station may
 * not be built yet or may have been moved. Everything the camp draws, its taps, signs and fires
 * come from the plan, so the layout never assumes a building is on a given plot, or there at all.
 */
export type CampPlan = Readonly<Record<string, string | undefined>>;

/** The camp's own plan, from its data: each plot's `building` (its station's tier 1). */
export function defaultCampPlan(camp: Camp): CampPlan {
  return Object.fromEntries(camp.plots.map((plot) => [plot.id, plot.building]));
}

/**
 * The camp's plan with each station at its tier (`tierOf`, 1 the first): a plot whose building is a
 * station's tier 1 gets that station's building at its tier instead (src/data/stationTiers.ts).
 */
export function tieredCampPlan(
  data: Pick<GameData, 'camp' | 'stationTiers'>,
  tierOf: (station: string) => number,
): CampPlan {
  return Object.fromEntries(
    data.camp.plots.map((plot) => {
      const entry = data.stationTiers.find((one) => one.tiers[0]?.building === plot.building);
      if (!entry) return [plot.id, plot.building];
      const index = Math.min(Math.max(Math.round(tierOf(entry.station)), 1), entry.tiers.length);
      return [plot.id, entry.tiers[index - 1]?.building ?? plot.building];
    }),
  );
}

export interface CampLayout {
  houses: LaidHouse[];
  tents: LaidTent[];
  props: CampPlaced[];
  stakes: Stake[];
  /** The gate: its towers, and its leaves' hinges (x, z) and which way each swings (-1 left). */
  gate: { towers: LaidHouse[]; hinges: { at: Vec2; side: -1 | 1 }[]; z: number };
  plots: { id: string; min: Vec2; max: Vec2; empty: boolean }[];
  taps: CampTap[];
  /** The farm's field's beds (one per farm plot). */
  beds: number;
  /** Each station's workers' spots, and where the free ones stand idle. */
  work: CampWork[];
  idle: [number, number, number][];
  keep: CampKeep;
  fires: CampFire[];
  brews: CampBrew[];
}

/** Turns (x, z) by `turn` radians about y, as three.js does (+z toward +x for a positive turn). */
function turned([x, z]: Vec2, turn: number): Vec2 {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return [x * cos + z * sin, -x * sin + z * cos];
}

function place(piece: CampPiece, origin: Vec2, decorDefault = false): CampPlaced {
  const placed: CampPlaced = {
    at: [origin[0] + piece.at[0], piece.at[1], origin[1] + piece.at[2]],
    turn: piece.turn * DEG,
    scale: piece.scale,
    decor: piece.decor || decorDefault,
  };
  if (piece.node !== undefined) placed.node = piece.node;
  if (piece.model !== undefined) placed.model = piece.model;
  if (piece.stump !== undefined) placed.stump = piece.stump;
  if (piece.height !== undefined) placed.height = piece.height;
  return placed;
}

/** A side's outward direction, its pieces' turn (the kit's pieces face +z), and its axis. */
const SIDES = {
  front: { turn: 0, axis: 0 },
  back: { turn: Math.PI, axis: 0 },
  left: { turn: -Math.PI / 2, axis: 1 },
  right: { turn: Math.PI / 2, axis: 1 },
} as const;

/** A house's footprint about `at`. */
export function houseBox(
  building: Pick<HouseShape, 'modules'>,
  at: Vec2,
  module: number,
): { min: Vec2; max: Vec2 } {
  const halfX = (building.modules[0] * module) / 2;
  const halfZ = (building.modules[1] * module) / 2;
  return { min: [at[0] - halfX, at[1] - halfZ], max: [at[0] + halfX, at[1] + halfZ] };
}

function layHouse(camp: Camp, id: string, building: HouseShape, at: Vec2): LaidHouse {
  const kit = camp.wallKits[building.walls];
  if (!kit) throw new Error(`Unknown wall kit "${building.walls}"`);
  const box = houseBox(building, at, camp.module);
  const pieces: CampPlaced[] = [];
  for (const side of ['front', 'back', 'left', 'right'] as const) {
    const frame = SIDES[side];
    building.facades[side].forEach((storey, level) => {
      Array.from(storey).forEach((letter, index) => {
        const offset = camp.module * (index + 0.5);
        // Each module's middle on the side's outer face, left to right as seen from outside.
        const middle: Vec2 =
          side === 'front'
            ? [box.min[0] + offset, box.max[1]]
            : side === 'back'
              ? [box.max[0] - offset, box.min[1]]
              : side === 'left'
                ? [box.min[0], box.min[1] + offset]
                : [box.max[0], box.max[1] - offset];
        for (const piece of kit.letters[letter] ?? []) {
          const turn = frame.turn + piece.turn * DEG;
          const [ox, oz] = turned([piece.offset[0], piece.offset[2]], turn);
          pieces.push({
            node: piece.node,
            at: [middle[0] + ox, level * camp.storey + piece.offset[1], middle[1] + oz],
            turn,
            scale: 1,
            decor: false,
          });
        }
      });
    });
  }
  return {
    id,
    min: box.min,
    max: box.max,
    height: building.storeys * camp.storey,
    walls: building.walls,
    pieces,
    corners: [
      [box.min[0], box.min[1]],
      [box.max[0], box.min[1]],
      [box.min[0], box.max[1]],
      [box.max[0], box.max[1]],
    ],
    roof: {
      node: building.roof.node,
      turn: building.roof.turn * DEG,
      overhang: building.roof.overhang,
      gables: building.roof.gables,
    },
  };
}

/** The point `distance` m round the palisade's outline (from the front middle, toward +x). */
export function palisadePoint(camp: Camp, distance: number): { at: Vec2; out: Vec2 } {
  const { middle, halfSize, corner } = camp.palisade;
  const [hx, hz] = halfSize;
  const sx = hx - corner;
  const sz = hz - corner;
  const arc = (Math.PI / 2) * corner;
  // The outline's pieces in order: front right half, the corner, the right side, and so on.
  const pieces: { length: number; at: (t: number) => { at: Vec2; out: Vec2 } }[] = [];
  const straight = (from: Vec2, to: Vec2, out: Vec2) => ({
    length: Math.hypot(to[0] - from[0], to[1] - from[1]),
    at: (t: number) => ({
      at: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t] as Vec2,
      out,
    }),
  });
  const round = (centre: Vec2, start: number) => ({
    length: arc,
    at: (t: number) => {
      const angle = start + (Math.PI / 2) * t;
      const out: Vec2 = [Math.sin(angle), Math.cos(angle)];
      return { at: [centre[0] + out[0] * corner, centre[1] + out[1] * corner] as Vec2, out };
    },
  });
  pieces.push(straight([0, hz], [sx, hz], [0, 1]));
  pieces.push(round([sx, sz], 0));
  pieces.push(straight([hx, sz], [hx, -sz], [1, 0]));
  pieces.push(round([sx, -sz], Math.PI / 2));
  pieces.push(straight([sx, -hz], [-sx, -hz], [0, -1]));
  pieces.push(round([-sx, -sz], Math.PI));
  pieces.push(straight([-hx, -sz], [-hx, sz], [-1, 0]));
  pieces.push(round([-sx, sz], (3 * Math.PI) / 2));
  pieces.push(straight([-sx, hz], [0, hz], [0, 1]));
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  let left = ((distance % total) + total) % total;
  for (const piece of pieces) {
    if (left <= piece.length) {
      const point = piece.at(piece.length === 0 ? 0 : left / piece.length);
      return { at: [middle[0] + point.at[0], middle[1] + point.at[1]], out: point.out };
    }
    left -= piece.length;
  }
  return { at: [middle[0], middle[1] + hz], out: [0, 1] };
}

/** The palisade's outline's length (m). */
export function palisadeLength(camp: Camp): number {
  const { halfSize, corner } = camp.palisade;
  return 4 * (halfSize[0] - corner) + 4 * (halfSize[1] - corner) + 2 * Math.PI * corner;
}

/** Whether (x, z) is inside the palisade's outline. */
export function insidePalisade(camp: Camp, [x, z]: Vec2, margin = 0): boolean {
  const { middle, halfSize, corner } = camp.palisade;
  const dx = Math.abs(x - middle[0]);
  const dz = Math.abs(z - middle[1]);
  const hx = halfSize[0] - margin;
  const hz = halfSize[1] - margin;
  const r = Math.max(corner - margin, 0);
  if (dx > hx || dz > hz) return false;
  const cx = hx - r;
  const cz = hz - r;
  if (dx <= cx || dz <= cz) return true;
  return Math.hypot(dx - cx, dz - cz) <= r;
}

function layStakes(camp: Camp): Stake[] {
  const { stake, gate, seed } = camp.palisade;
  const rng = new Rng(seed);
  const total = palisadeLength(camp);
  const count = Math.round(total / stake.every);
  const gap = gate.width / 2 + (gate.tower.modules[0] * camp.module) / 2;
  const stakes: Stake[] = [];
  for (let index = 0; index < count; index++) {
    const { at } = palisadePoint(camp, (index + 0.5) * (total / count));
    // Draw the randoms whether or not the stake stands, so moving the gate keeps the others.
    const height = stake.height * (1 + rng.range(-stake.vary, stake.vary));
    const leanTurn = rng.range(0, Math.PI * 2);
    const lean = rng.range(0, stake.lean) * DEG;
    const turn = rng.range(0, Math.PI * 2);
    const front = at[1] > camp.palisade.middle[1];
    if (front && Math.abs(at[0] - camp.palisade.middle[0]) < gap) continue;
    stakes.push({ x: at[0], z: at[1], height, leanTurn, lean, turn });
  }
  return stakes;
}

/** Where each building stands, by the plan: its plot's middle, or the keep's spot. */
function buildingSpots(camp: Camp, plan: CampPlan): Map<string, Vec2> {
  const spots = new Map<string, Vec2>();
  spots.set(camp.keep.building, camp.keep.at);
  for (const plot of camp.plots) {
    const building = plan[plot.id];
    if (building !== undefined) spots.set(building, plot.at);
  }
  return spots;
}

/** The ground box a building covers (for taps): a house's walls, a tent or an open spot's size. */
function buildingTapBox(camp: Camp, building: CampBuilding, at: Vec2): CampTap['min'][] {
  if (building.kind === 'house') {
    const box = houseBox(building, at, camp.module);
    return [box.min, box.max];
  }
  const [sx, , sz] = building.size;
  return [
    [at[0] - sx / 2, at[1] - sz / 2],
    [at[0] + sx / 2, at[1] + sz / 2],
  ];
}

/** A tap box's sign spot: over its middle, `lift` m over its top. */
function signOver(camp: Camp, min: Vec2, max: Vec2, height: number): Vec3 {
  return [(min[0] + max[0]) / 2, height + camp.signs.lift, (min[1] + max[1]) / 2];
}

/** Lays the camp out by `plan` (which building is on which plot; the data's own by default). */
/**
 * The farm's field for `beds` beds: its beds' box (x, z min and max), growing back (-z) from its
 * front at `at`, and the box round its fence.
 */
export function fieldBox(
  spot: Pick<
    Extract<Camp['outside'][number], { kind: 'fields' }>,
    'at' | 'width' | 'bed' | 'fence'
  >,
  beds: number,
): { min: Vec2; max: Vec2; fenced: { min: Vec2; max: Vec2 } } {
  const [x, z] = spot.at;
  const half = spot.width / 2;
  const depth = beds * spot.bed;
  const min: Vec2 = [x - half, z - depth];
  const max: Vec2 = [x + half, z];
  const out = spot.fence.out;
  return {
    min,
    max,
    fenced: { min: [min[0] - out, min[1] - out], max: [max[0] + out, max[1] + out] },
  };
}

/** The farm's scarecrow, in its field's middle for `beds` beds. */
export function scarecrowOf(
  spot: Pick<
    Extract<Camp['outside'][number], { kind: 'fields' }>,
    'at' | 'width' | 'bed' | 'fence' | 'scarecrow'
  >,
  beds: number,
): CampPlaced {
  const { min, max } = fieldBox(spot, beds);
  return {
    node: spot.scarecrow.node,
    at: [(min[0] + max[0]) / 2 + spot.scarecrow.across, 0, (min[1] + max[1]) / 2],
    turn: spot.scarecrow.turn * DEG,
    scale: 1,
    decor: false,
  };
}

/**
 * The camp laid out for `plan`, with `beds` beds in the farm's field (the player's farm plots;
 * the data's `beds` until known).
 */
export function layoutCamp(
  camp: Camp,
  plan: CampPlan = defaultCampPlan(camp),
  beds?: number,
): CampLayout {
  const spots = buildingSpots(camp, plan);
  const houses: LaidHouse[] = [];
  const tents: LaidTent[] = [];
  const props: CampPlaced[] = [];
  const taps: CampTap[] = [];
  const fires: CampFire[] = [];
  const brews: CampBrew[] = [];
  const work: CampWork[] = [];
  /** A station's work spots, from `origin` (its middle; the fields' front) into the camp. */
  const layWork = (
    station: string,
    spec:
      { clip: string; spots: [number, number, number][]; y: number; tools: string[] } | undefined,
    origin: Vec2,
  ) => {
    if (!spec) return;
    work.push({
      station,
      clip: spec.clip,
      y: spec.y,
      tools: spec.tools,
      spots: spec.spots.map(([x, z, turn]) => [origin[0] + x, origin[1] + z, turn * DEG]),
    });
  };
  let keep: CampKeep | undefined;
  for (const building of camp.buildings) {
    const at = spots.get(building.id);
    // Not on the plan (not built yet): nothing of it is drawn, tapped or signed.
    if (!at) continue;
    if (building.fire) {
      const [x, y, z] = building.fire.at;
      fires.push({
        at: [at[0] + x, y, at[1] + z],
        scale: building.fire.scale,
        station: building.station,
      });
    }
    if (building.brew) {
      const [x, y, z] = building.brew.at;
      brews.push({
        at: [at[0] + x, y, at[1] + z],
        radius: building.brew.radius,
        station: building.station,
      });
    }
    if (building.kind === 'house') {
      const laid = layHouse(camp, building.id, building, at);
      if (building.station) laid.station = building.station;
      houses.push(laid);
    }
    if (building.kind === 'tent') {
      tents.push({ id: building.id, at, size: building.size, color: building.color });
    }
    for (const piece of building.props) props.push({ ...place(piece, at), building: building.id });
    const [min, max] = buildingTapBox(camp, building, at) as [Vec2, Vec2];
    const height =
      building.kind === 'house'
        ? building.storeys * camp.storey + camp.module * Math.min(...building.modules) * 0.6
        : building.size[1];
    if (building.id === camp.keep.building) {
      const { chest } = camp.collect;
      keep = {
        min,
        max,
        height,
        chest: {
          at: [at[0] + chest.at[0], chest.at[1], at[1] + chest.at[2]],
          turn: chest.turn * DEG,
        },
      };
    }
    if (building.station) layWork(building.station, building.work, at);
    if (building.station) {
      // The props out front count too: a tap on the bench opens the shed. The sign is over the
      // building itself.
      taps.push({
        station: building.station,
        name: building.name,
        min,
        max: [max[0], Math.max(max[1], at[1] + maxPropZ(building))],
        height,
        sign: signOver(camp, min, max, height),
        heap: heapAt(building.heap, at, max),
        from: fromOver(camp, min, max, height),
      });
    }
  }
  for (const spot of camp.outside) {
    for (const piece of spot.props) props.push(place(piece, spot.at));
    if (spot.kind === 'fields') props.push(scarecrowOf(spot, beds ?? spot.beds));
    layWork(spot.station, spot.work, spot.at);
    let min: Vec2;
    let max: Vec2;
    let height: number;
    if (spot.kind === 'fields') {
      const field = fieldBox(spot, beds ?? spot.beds);
      [min, max, height] = [field.fenced.min, field.fenced.max, spot.tapHeight];
    } else {
      const [tx, tz] = spot.tap;
      min = [spot.at[0] - tx / 2, spot.at[1] - tz / 2];
      max = [spot.at[0] + tx / 2, spot.at[1] + tz / 2];
      height = spot.tap[2];
    }
    taps.push({
      station: spot.station,
      name: spot.name,
      min,
      max,
      height,
      sign: signOver(camp, min, max, height),
      heap: heapAt(spot.heap, spot.at, max),
      from: fromOver(camp, min, max, height),
    });
  }
  // The data's checks make sure the keep is a building, so it's always laid.
  if (!keep) throw new Error(`The keep "${camp.keep.building}" isn't a building`);
  const { middle, halfSize, gate } = camp.palisade;
  const gateZ = middle[1] + halfSize[1];
  const towerX = gate.width / 2 + (gate.tower.modules[0] * camp.module) / 2;
  return {
    houses,
    tents,
    props,
    stakes: layStakes(camp),
    gate: {
      towers: [
        layHouse(camp, 'gate_left', gate.tower, [middle[0] - towerX, gateZ]),
        layHouse(camp, 'gate_right', gate.tower, [middle[0] + towerX, gateZ]),
      ],
      hinges: [
        { at: [middle[0] - gate.width / 2, gateZ], side: -1 },
        { at: [middle[0] + gate.width / 2, gateZ], side: 1 },
      ],
      z: gateZ,
    },
    plots: camp.plots.map((plot) => ({
      id: plot.id,
      min: [plot.at[0] - plot.size[0] / 2, plot.at[1] - plot.size[1] / 2],
      max: [plot.at[0] + plot.size[0] / 2, plot.at[1] + plot.size[1] / 2],
      empty: plan[plot.id] === undefined,
    })),
    taps,
    beds: beds ?? camp.outside.find((spot) => spot.kind === 'fields')?.beds ?? 0,
    work,
    idle: camp.idle.spots.map(([x, z, turn]) => [x, z, turn * DEG]),
    keep,
    fires,
    brews,
  };
}

/** A heap's spot: its own (from `at`), or else by the front right of its tap box. */
function heapAt(own: Vec3 | undefined, at: Vec2, max: Vec2): Vec3 {
  if (own) return [at[0] + own[0], own[1], at[1] + own[2]];
  return [max[0] - 0.6, 0, max[1] - 0.4];
}

/** Where a collected pile flies from: over the middle of its box, `collect.from` over its top. */
function fromOver(camp: Camp, min: Vec2, max: Vec2, height: number): Vec3 {
  return [(min[0] + max[0]) / 2, height + camp.collect.from, (min[1] + max[1]) / 2];
}

/** How far in front of its middle a building's props reach (m), with a little to spare. */
function maxPropZ(building: CampBuilding): number {
  return Math.max(0, ...building.props.map((piece) => piece.at[2] + 0.6));
}

/** A problem with the camp's data: where it is and what's wrong. */
export interface CampProblem {
  path: (string | number)[];
  message: string;
}

/**
 * Checks the camp against itself and the stations: every station is on exactly one building or
 * outside spot, every building is placed once, plots sit inside the palisade without overlapping,
 * houses fit their plots, facades are as long as their sides, every letter and kit piece is known.
 */
export function campProblems(data: GameData): CampProblem[] {
  const camp = data.camp;
  const problems: CampProblem[] = [];
  const problem = (path: (string | number)[], message: string) => {
    problems.push({ path: ['camp', ...path], message });
  };
  const stationIds = new Set(data.stations.map((station) => station.id));
  const unique = (list: readonly { id: string }[], key: string) => {
    const seen = new Set<string>();
    list.forEach((entry, index) => {
      if (seen.has(entry.id)) problem([key, index, 'id'], `Duplicate id "${entry.id}"`);
      seen.add(entry.id);
    });
  };
  unique(camp.buildings, 'buildings');
  unique(camp.plots, 'plots');
  unique(camp.outside, 'outside');
  unique(camp.paths, 'paths');

  // Each station once, on a building on a plot (its tier 1; its later tiers stand there in its
  // place) or an outside spot.
  const placedStations = new Map<string, number>();
  const count = (station: string, path: (string | number)[]) => {
    if (!stationIds.has(station)) problem(path, `Unknown station "${station}"`);
    placedStations.set(station, (placedStations.get(station) ?? 0) + 1);
  };
  const buildingIds = new Set(camp.buildings.map((building) => building.id));
  const onPlots = new Set(camp.plots.map((plot) => plot.building));
  camp.buildings.forEach((building, index) => {
    if (!building.station) return;
    if (onPlots.has(building.id)) count(building.station, ['buildings', index, 'station']);
    else if (!stationIds.has(building.station)) {
      problem(['buildings', index, 'station'], `Unknown station "${building.station}"`);
    }
  });
  camp.outside.forEach((spot, index) => {
    count(spot.station, ['outside', index, 'station']);
  });
  for (const station of data.stations) {
    const times = placedStations.get(station.id) ?? 0;
    if (times !== 1) {
      problem(['buildings'], `Station "${station.id}" is in the camp ${String(times)} times`);
    }
  }

  // Each building placed once: the keep, on a plot, or as a station's later tier.
  const placements = new Map<string, number>();
  for (const entry of data.stationTiers) {
    for (const tier of entry.tiers.slice(1)) {
      placements.set(tier.building, (placements.get(tier.building) ?? 0) + 1);
    }
  }
  if (!buildingIds.has(camp.keep.building)) {
    problem(['keep', 'building'], `Unknown building "${camp.keep.building}"`);
  }
  placements.set(camp.keep.building, 1);
  camp.plots.forEach((plot, index) => {
    if (!plot.building) return;
    if (!buildingIds.has(plot.building)) {
      problem(['plots', index, 'building'], `Unknown building "${plot.building}"`);
    }
    placements.set(plot.building, (placements.get(plot.building) ?? 0) + 1);
  });
  camp.buildings.forEach((building, index) => {
    const times = placements.get(building.id) ?? 0;
    if (times !== 1) {
      problem(
        ['buildings', index, 'id'],
        `Building "${building.id}" is placed ${String(times)} times`,
      );
    }
  });

  // The keep is the warchest's, never a station's: a tap on it opens the warchest.
  const keepBuilding = camp.buildings.find((building) => building.id === camp.keep.building);
  if (keepBuilding?.station) problem(['keep', 'building'], 'The keep is no station');
  // Its taps share the stations' (its box and sign go by its building's id).
  if (stationIds.has(camp.keep.building)) {
    problem(['keep', 'building'], "The keep must not share a station's id");
  }
  // Every station with workers has spots for them, and every clip they play is a character's.
  const clipIds = new Set(data.characters.clips.map((clip) => clip.id));
  const working = new Set(
    data.workers.jobs.map((job) =>
      'plots' in job ? job.plots : data.recipes.find((recipe) => recipe.id === job.recipe)?.station,
    ),
  );
  const spots = [
    ...camp.buildings.map((building, index) => ({ path: ['buildings', index], spot: building })),
    ...camp.outside.map((spot, index) => ({ path: ['outside', index], spot })),
  ];
  for (const station of working) {
    if (station && !spots.some(({ spot }) => spot.station === station && spot.work)) {
      problem(['buildings'], `Station "${station}" has workers but nowhere for them to stand`);
    }
  }
  // At every tier: a spot for each worker it takes (what you see is what counts).
  for (const entry of data.stationTiers) {
    if (!working.has(entry.station)) continue;
    entry.tiers.forEach((tier, index) => {
      const building = camp.buildings.find((one) => one.id === tier.building);
      if (building && (building.work?.spots.length ?? 0) < tier.slots) {
        problem(
          ['buildings'],
          `"${building.id}" (${entry.station} tier ${String(index + 1)}) has fewer work spots than its ${String(tier.slots)} slots`,
        );
      }
    });
  }
  const toolIds = new Set(data.characters.tools.map((tool) => tool.id));
  for (const { path, spot } of spots) {
    if (spot.work && !clipIds.has(spot.work.clip)) {
      problem([...path, 'work', 'clip'], `Unknown clip "${spot.work.clip}"`);
    }
    spot.work?.tools.forEach((tool, index) => {
      if (!toolIds.has(tool)) problem([...path, 'work', 'tools', index], `Unknown tool "${tool}"`);
    });
  }
  camp.idle.clips.forEach((clip, index) => {
    if (!clipIds.has(clip)) problem(['idle', 'clips', index], `Unknown clip "${clip}"`);
  });
  // The farm's field starts with as many beds as the farm has plots at the start.
  const startPlots = data.farming.plots[0]?.count;
  camp.outside.forEach((spot, index) => {
    if (spot.kind === 'fields' && spot.beds !== startPlots) {
      problem(['outside', index, 'beds'], `The farm starts with ${String(startPlots)} plots`);
    }
  });
  // Every item can fly into the chest and sit in a heap.
  for (const item of data.items) {
    if (!(item.look in camp.collect.pieces)) {
      problem(['collect', 'pieces'], `No piece for the "${item.look}" look (${item.id})`);
    }
  }

  // Houses: known walls and letters, facades as long as their sides, as many as their storeys.
  const nodes: { node: string; path: (string | number)[] }[] = [];
  camp.buildings.forEach((building, index) => {
    building.props.forEach((piece, at) => {
      if (piece.node) nodes.push({ node: piece.node, path: ['buildings', index, 'props', at] });
      if (piece.model && !(piece.model in camp.models)) {
        problem(['buildings', index, 'props', at, 'model'], `Unknown model "${piece.model}"`);
      }
    });
    if (building.kind !== 'house') return;
    nodes.push({ node: building.roof.node, path: ['buildings', index, 'roof', 'node'] });
    const kit = camp.wallKits[building.walls];
    if (!kit) {
      problem(['buildings', index, 'walls'], `Unknown wall kit "${building.walls}"`);
      return;
    }
    for (const side of ['front', 'back', 'left', 'right'] as const) {
      const storeys = building.facades[side];
      const length = building.modules[SIDES[side].axis];
      if (storeys.length !== building.storeys) {
        problem(['buildings', index, 'facades', side], `Needs ${String(building.storeys)} storeys`);
      }
      storeys.forEach((storey, level) => {
        if (storey.length !== length) {
          problem(
            ['buildings', index, 'facades', side, level],
            `Needs ${String(length)} modules, not ${String(storey.length)}`,
          );
        }
        for (const letter of storey) {
          if (!(letter in kit.letters)) {
            problem(
              ['buildings', index, 'facades', side, level],
              `"${letter}" isn't in ${building.walls}`,
            );
          }
        }
      });
    }
  });
  camp.outside.forEach((spot, index) => {
    spot.props.forEach((piece, at) => {
      if (piece.node) nodes.push({ node: piece.node, path: ['outside', index, 'props', at] });
      if (piece.model && !(piece.model in camp.models)) {
        problem(['outside', index, 'props', at, 'model'], `Unknown model "${piece.model}"`);
      }
    });
    if (spot.kind === 'fields') {
      nodes.push({ node: spot.fence.node, path: ['outside', index, 'fence'] });
      nodes.push({ node: spot.scarecrow.node, path: ['outside', index, 'scarecrow', 'node'] });
    }
    if (insidePalisade(camp, spot.at))
      problem(['outside', index, 'at'], 'Must be outside the palisade');
  });
  nodes.push({
    node: camp.palisade.gate.tower.roof.node,
    path: ['palisade', 'gate', 'tower', 'roof', 'node'],
  });
  nodes.push(
    { node: camp.collect.chest.base, path: ['collect', 'chest', 'base'] },
    { node: camp.collect.chest.lid, path: ['collect', 'chest', 'lid'] },
  );
  // Every kit piece named is one the build script puts in the kit (it fails loudly if not, when the
  // camp loads; this is only the names' shape).
  for (const { node, path } of nodes) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(node)) problem(path, `"${node}" isn't a kit node's name`);
  }

  // Plots inside the palisade, apart, each big enough for its building.
  const layout = problems.length === 0 ? layoutCamp(camp) : undefined;
  camp.plots.forEach((plot, index) => {
    const [hx, hz] = [plot.size[0] / 2, plot.size[1] / 2];
    const corners: Vec2[] = [
      [plot.at[0] - hx, plot.at[1] - hz],
      [plot.at[0] + hx, plot.at[1] - hz],
      [plot.at[0] - hx, plot.at[1] + hz],
      [plot.at[0] + hx, plot.at[1] + hz],
    ];
    if (!corners.every((corner) => insidePalisade(camp, corner, camp.palisade.stake.radius * 2))) {
      problem(['plots', index], 'Must be inside the palisade');
    }
    camp.plots.forEach((other, otherIndex) => {
      if (otherIndex <= index) return;
      const apartX = Math.abs(plot.at[0] - other.at[0]) >= (plot.size[0] + other.size[0]) / 2;
      const apartZ = Math.abs(plot.at[1] - other.at[1]) >= (plot.size[1] + other.size[1]) / 2;
      if (!apartX && !apartZ) problem(['plots', index], `Overlaps plot "${other.id}"`);
    });
    // Its building, and every later tier of its station that stands there in its place.
    const tiers = data.stationTiers.find((entry) => entry.tiers[0]?.building === plot.building);
    const ids = tiers ? tiers.tiers.map((tier) => tier.building) : [plot.building];
    for (const id of ids) {
      const building = camp.buildings.find((candidate) => candidate.id === id);
      if (!building) continue;
      const [min, max] = buildingTapBox(camp, building, plot.at) as [Vec2, Vec2];
      const eps = 1e-6;
      if (
        min[0] < plot.at[0] - hx - eps ||
        max[0] > plot.at[0] + hx + eps ||
        min[1] < plot.at[1] - hz - eps ||
        max[1] > plot.at[1] + hz + eps
      ) {
        problem(['plots', index, 'building'], `"${building.id}" doesn't fit the plot`);
      }
    }
  });
  const keep = camp.buildings.find((building) => building.id === camp.keep.building);
  if (keep?.kind === 'house') {
    const box = houseBox(keep, camp.keep.at, camp.module);
    if (!insidePalisade(camp, box.min) || !insidePalisade(camp, box.max)) {
      problem(['keep', 'at'], 'The keep must be inside the palisade');
    }
  }

  // Paths start at the gate; the camera pans over the camp.
  const gate: Vec2 = [camp.palisade.middle[0], camp.palisade.middle[1] + camp.palisade.halfSize[1]];
  camp.paths.forEach((path, index) => {
    const first = path.points[0];
    if (first && Math.hypot(first[0] - gate[0], first[1] - gate[1]) > 0.01) {
      problem(['paths', index, 'points', 0], 'A path starts at the gate');
    }
  });
  const { pan, start } = camp.camera;
  if (pan.min[0] > pan.max[0] || pan.min[1] > pan.max[1]) {
    problem(['camera', 'pan'], 'min must not be more than max');
  }
  if (
    start[0] < pan.min[0] ||
    start[0] > pan.max[0] ||
    start[1] < pan.min[1] ||
    start[1] > pan.max[1]
  ) {
    problem(['camera', 'start'], 'Must be inside pan');
  }
  if (layout && layout.stakes.length === 0) problem(['palisade'], 'No stakes');
  return problems;
}

/**
 * Checks the stations' tiers against the camp: each is an inside station's (its tier 1 the building
 * on its plot, every inside station has them), each tier's building is that station's, tier 1 is
 * free from level 1, and later tiers never need less or take fewer workers. Paths from the data's
 * root.
 */
export function stationTierProblems(data: GameData): CampProblem[] {
  const problems: CampProblem[] = [];
  const problem = (path: (string | number)[], message: string) => {
    problems.push({ path: ['stationTiers', ...path], message });
  };
  const items = new Set(data.items.map((item) => item.id));
  const seen = new Set<string>();
  data.stationTiers.forEach((entry, index) => {
    if (seen.has(entry.station))
      problem([index, 'station'], `Duplicate station "${entry.station}"`);
    seen.add(entry.station);
    if (!data.stations.some((station) => station.id === entry.station)) {
      problem([index, 'station'], `Unknown station "${entry.station}"`);
    }
    const first = entry.tiers[0];
    if (first && !data.camp.plots.some((plot) => plot.building === first.building)) {
      problem([index, 'tiers', 0, 'building'], 'Tier 1 must be the building on a plot');
    }
    entry.tiers.forEach((tier, at) => {
      const path = [index, 'tiers', at];
      const building = data.camp.buildings.find((one) => one.id === tier.building);
      if (!building) problem([...path, 'building'], `Unknown building "${tier.building}"`);
      else if (building.station !== entry.station) {
        problem([...path, 'building'], `"${tier.building}" isn't ${entry.station}'s`);
      }
      tier.cost.forEach((stack, stackAt) => {
        if (!items.has(stack.item)) {
          problem([...path, 'cost', stackAt, 'item'], `Unknown item "${stack.item}"`);
        }
      });
      const before = entry.tiers[at - 1];
      if (!before) {
        if (tier.level !== 1 || tier.cost.length > 0) problem(path, 'Tier 1 is free, from level 1');
      } else if (tier.level < before.level || tier.slots < before.slots) {
        problem(path, 'A later tier never needs a lower level or takes fewer workers');
      }
    });
  });
  // Every inside station has its tiers.
  for (const plot of data.camp.plots) {
    const building = data.camp.buildings.find((one) => one.id === plot.building);
    if (building?.station && !seen.has(building.station)) {
      problems.push({
        path: ['stationTiers'],
        message: `Station "${building.station}" is on a plot but has no tiers`,
      });
    }
  }
  return problems;
}
