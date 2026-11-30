import { Rng } from '../../../core';
import {
  byId,
  type Clearing,
  type ClearingTree,
  type GameData,
  type WoodcuttingTutorial,
} from '../../../data';
import { afterChain, hitsCabin, resolveFall, type BoulderRules } from './chain';
import { chainLogs } from './score';
import { forestAt } from './unlocks';

type WoodcuttingData = GameData['woodcutting'];

/** A round's clearing, with the par its stars are judged against. */
export interface ClearingPlan {
  clearing: Clearing;
  par: number;
  /** Seed the clearing was generated from; none for a hand-made tutorial. */
  seed?: number;
  /** The guided tutorial this clearing is for, if it's one. */
  tutorial?: WoodcuttingTutorial;
  /** Whether this round has moss and mushrooms to forage (from their unlock, or laid out by hand). */
  forage: boolean;
  /**
   * The par run: the shots par was worked out from, in order (a generated clearing's only; a
   * tutorial's par comes from its lessons).
   */
  parRun?: ParShot[];
}

/** One shot of the par run: the tree felled, which way, and what its chain banked. */
export interface ParShot {
  tree: string;
  angle: number;
  /** Trees in its chain, and the logs they bank. */
  trees: number;
  logs: number;
}

/** Par and the shots it's banked with. */
export interface ParPlan {
  par: number;
  shots: ParShot[];
}

export interface BestChain {
  tree: string;
  angle: number;
  /** Trees in the chain. */
  length: number;
}

/**
 * The longest chain any standing tree can start, trying `samples` fall directions each. A chain
 * only counts at the length it keeps with the aim one step off either way, as a solid (not
 * pixel-perfect) player would find it. A chain into the cabin counts for nothing.
 */
export function bestChain(
  clearing: Clearing,
  standing: ReadonlySet<string>,
  samples: number,
  rules: BoulderRules,
): BestChain | undefined {
  let best: BestChain | undefined;
  for (const tree of clearing.trees) {
    if (!standing.has(tree.id)) continue;
    const angles = Array.from({ length: samples }, (_, index) => (index / samples) * Math.PI * 2);
    const lengths = angles.map((angle) => {
      const chain = resolveFall(clearing, standing, tree.id, angle, rules);
      return hitsCabin(chain) ? 0 : chain.steps.length;
    });
    lengths.forEach((length, index) => {
      const before = lengths[(index + samples - 1) % samples] ?? length;
      const after = lengths[(index + 1) % samples] ?? length;
      const steady = Math.min(before, length, after);
      if (!best || steady > best.length) {
        best = { tree: tree.id, angle: angles[index] ?? 0, length: steady };
      }
    });
  }
  return best;
}

/**
 * Par: the logs a solid player banks by always taking the biggest chain they can find. Not the
 * true best (that would need every felling order), so it's reachable and can be beaten.
 */
export function clearingPar(
  clearing: Clearing,
  exponent: number,
  samples: number,
  rules: BoulderRules,
): number {
  return clearingParPlan(clearing, exponent, samples, rules).par;
}

/**
 * Par, and the shots that bank it (the par run): each chain the solid player takes, in order.
 * Recorded as par is worked out, so the par run can never disagree with par.
 */
export function clearingParPlan(
  clearing: Clearing,
  exponent: number,
  samples: number,
  rules: BoulderRules,
): ParPlan {
  const standing = new Set(clearing.trees.map((tree) => tree.id));
  // Boulders stay where they roll, so each chain plays on the clearing the last one left.
  let field = clearing;
  let par = 0;
  const shots: ParShot[] = [];
  while (standing.size > 0) {
    const best = bestChain(field, standing, samples, rules);
    // Whatever's left can only reach the cabin: a solid player leaves it standing.
    if (!best || best.length === 0) break;
    const chain = resolveFall(field, standing, best.tree, best.angle, rules);
    for (const step of chain.steps) standing.delete(step.tree);
    field = afterChain(field, chain);
    const logs = chainLogs(chain.steps.length, exponent);
    par += logs;
    shots.push({ tree: best.tree, angle: best.angle, trees: chain.steps.length, logs });
  }
  return { par, shots };
}

/** How boulders roll, from the feel numbers in data (live tuning doesn't change par). */
export function boulderRules(woodcutting: {
  feel: Pick<WoodcuttingData['feel'], 'boulderRoll' | 'boulderBounce'>;
}): BoulderRules {
  return { roll: woodcutting.feel.boulderRoll, bounce: woodcutting.feel.boulderBounce };
}

/**
 * A tutorial's hand-made clearing. Its par is what its lessons bank, so finishing them all is a
 * 3-star round.
 */
export function tutorialPlan(woodcutting: WoodcuttingData, id: string): ClearingPlan {
  const tutorial = byId(woodcutting.tutorials, id);
  const clearing = byId(woodcutting.clearings, tutorial.clearing);
  const par = tutorial.lessons.reduce(
    (sum, lesson) => sum + chainLogs(lesson.trees.length, woodcutting.chainExponent),
    0,
  );
  // A hand-made clearing forages only what it lays out.
  return { clearing, par, tutorial, forage: clearing.forage !== undefined };
}

/**
 * A random clearing from `seed` for a woodcutting `level` (higher levels unlock bigger, more
 * forked clearings): the same seed and level always give the same clearing. Layouts are rerolled
 * until one has a chain of at least `minBestChain` trees and the cabin in reach of enough trees
 * (or the attempts run out, and the best one found is used).
 */
export function generateClearing(
  woodcutting: WoodcuttingData,
  seed: number,
  level = 1,
): ClearingPlan {
  const { generator, chainExponent } = woodcutting;
  const rng = new Rng(seed);
  const forest = forestAt(woodcutting, level);
  const rules = boulderRules(woodcutting);
  let chosen: { clearing: Clearing; score: number } | undefined;
  for (let attempt = 0; attempt < generator.attempts; attempt++) {
    const clearing = layout(woodcutting, forest, rng, `random-${String(seed)}`);
    const all = new Set(clearing.trees.map((tree) => tree.id));
    const chain = bestChain(clearing, all, generator.aimSamples, rules)?.length ?? 0;
    // Before the cabin unlocks there's none to bring into play.
    const inPlay = !forest.hazards || treesReachingCabin(clearing) >= generator.cabin.reachTrees;
    const good = chain >= generator.minBestChain && inPlay;
    // Settling for the best found: a cabin in play first, then the longest chain.
    const score = (inPlay ? 1000 : 0) + chain;
    if (!chosen || score > chosen.score) chosen = { clearing, score };
    if (good) break;
  }
  if (!chosen) throw new Error('The clearing generator made no attempts');
  const { par, shots } = clearingParPlan(
    chosen.clearing,
    chainExponent,
    generator.aimSamples,
    rules,
  );
  return { clearing: chosen.clearing, par, seed, forage: forest.forage, parRun: shots };
}

/** The clearing every random one is laid out on (its size and tree shape). */
function baseClearing(woodcutting: WoodcuttingData): Clearing {
  return byId(woodcutting.clearings, woodcutting.baseClearing);
}

/**
 * Lays out a clearing on the base clearing's ground: the cabin among the trees, then boulders,
 * then trees, all kept apart and away from the edges. Before they unlock, no cabin or boulders.
 */
function layout(
  woodcutting: WoodcuttingData,
  forest: ReturnType<typeof forestAt>,
  rng: Rng,
  id: string,
): Clearing {
  const shape = baseClearing(woodcutting);
  const { generator } = woodcutting;
  const cabin = forest.hazards ? placeCabin(shape, generator.cabin, rng) : undefined;
  const toCabin = (x: number, y: number) =>
    cabin
      ? Math.hypot(
          Math.max(Math.abs(x - cabin.x) - cabin.width / 2, 0),
          Math.max(Math.abs(y - cabin.y) - cabin.depth / 2, 0),
        )
      : Infinity;
  const spot = () => ({
    x: Math.round(rng.range(generator.margin, shape.width - generator.margin)),
    y: Math.round(rng.range(generator.margin, shape.height - generator.margin)),
  });
  const boulders: Clearing['boulders'] = [];
  const { radius, gap } = generator.boulders;
  const boulderCount = forest.hazards
    ? rng.int(generator.boulders.count.min, generator.boulders.count.max)
    : 0;
  for (let index = 0; index < boulderCount; index++) {
    for (let tries = 0; tries < 100; tries++) {
      const { x, y } = spot();
      if (toCabin(x, y) < radius + generator.cabin.gap) continue;
      if (boulders.some((other) => Math.hypot(other.x - x, other.y - y) < radius * 2 + gap))
        continue;
      boulders.push({ id: `b${String(index + 1)}`, x, y, radius });
      break;
    }
  }
  const count = rng.int(forest.trees.min, forest.trees.max);
  const trees: ClearingTree[] = [];
  for (let index = 0; index < count; index++) {
    for (let tries = 0; tries < 100; tries++) {
      const { x, y } = spot();
      if (trees.some((tree) => Math.hypot(tree.x - x, tree.y - y) < generator.spacing)) continue;
      if (toCabin(x, y) < shape.trunkRadius + generator.cabin.gap) continue;
      const clear = shape.trunkRadius + gap;
      if (boulders.some((other) => Math.hypot(other.x - x, other.y - y) < other.radius + clear))
        continue;
      const step = generator.heightStep;
      const height =
        Math.round(rng.range(generator.height.min, generator.height.max) / step) * step;
      const tree: ClearingTree = { id: `t${String(index + 1)}`, x, y, height };
      if (rng.chance(forest.forkedShare)) {
        const spread = Math.round(rng.range(generator.forkSpread.min, generator.forkSpread.max));
        tree.forks = [-spread, spread];
      }
      trees.push(tree);
      break;
    }
  }
  return {
    id,
    width: shape.width,
    height: shape.height,
    canopyRadius: shape.canopyRadius,
    trunkRadius: shape.trunkRadius,
    canopyStart: shape.canopyStart,
    trees,
    boulders,
    ...(cabin && { cabin }),
  };
}

/** The cabin, somewhere among the trees, turned either way, kept `fenceGap` from the fence. */
function placeCabin(
  shape: Clearing,
  cabin: WoodcuttingData['generator']['cabin'],
  rng: Rng,
): NonNullable<Clearing['cabin']> {
  const turned = rng.chance(0.5);
  const width = turned ? cabin.depth : cabin.width;
  const depth = turned ? cabin.width : cabin.depth;
  const inset = cabin.fenceGap;
  return {
    x: Math.round(rng.range(width / 2 + inset, shape.width - width / 2 - inset)),
    y: Math.round(rng.range(depth / 2 + inset, shape.height - depth / 2 - inset)),
    width,
    depth,
    height: cabin.height,
  };
}

/** How many trees could fall onto the cabin: it's within their reach from the stump. */
function treesReachingCabin(clearing: Clearing): number {
  const cabin = clearing.cabin;
  if (!cabin) return 0;
  return clearing.trees.filter((tree) => {
    const gap = Math.hypot(
      Math.max(Math.abs(tree.x - cabin.x) - cabin.width / 2, 0),
      Math.max(Math.abs(tree.y - cabin.y) - cabin.depth / 2, 0),
    );
    return gap <= tree.height + clearing.canopyRadius;
  }).length;
}
