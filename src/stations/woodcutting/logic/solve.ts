import type { Clearing, ClearingTree, WoodcuttingForage, WoodcuttingSolver } from '../../../data';
import { hitsCabin, resolveFall, trunkAngles, type BoulderRules } from './chain';
import { forageChain, type Forage } from './forage';
import { chainLogs } from './score';

const TURN = Math.PI * 2;

/** The clearing as it stands, for the 💡: what's standing, how boulders roll, what's foraged. */
export interface SolveState {
  clearing: Clearing;
  standing: ReadonlySet<string>;
  rules: BoulderRules;
  /** A chain of N trees banks N^chainExponent logs. */
  chainExponent: number;
  /** The round's forage and what it has already paid ('tree:id' …), if it forages. */
  forage?: { forage: Forage; rules: WoodcuttingForage; paid: ReadonlySet<string> };
}

/** The best shot from a clearing as it stands: the tree to fell and the aim to fell it at. */
export interface BestShot {
  tree: string;
  /** Radians in 0–2π (0 = right, π/2 = down the screen), as the round's aim. */
  angle: number;
  /** Trees in the chain felled at `angle`, the logs it banks, and how many things it forages. */
  trees: number;
  logs: number;
  drops: number;
  /** The least it banks with the aim anywhere across the hold round `angle` (what it's judged on). */
  held: number;
  /** It crashes into the cabin (only when every shot left does). */
  cabin: boolean;
  /** Fellings worked out to find it (the cost). */
  evaluations: number;
}

/** What one felling gets: logs (-1 for a cabin hit, worse than anything that banks) and drops. */
interface Result {
  value: number;
  drops: number;
  trees: number;
}

const compare = (a: Result, b: Result) => a.value - b.value || a.drops - b.drops;
const worst = (a: Result, b: Result) => (compare(a, b) <= 0 ? a : b);
const turnOf = (angle: number) => ((angle % TURN) + TURN) % TURN;

/** A direction a falling tree might touch something: within `half` radians of `center`. */
interface Arc {
  center: number;
  half: number;
}

/**
 * The directions a tree could touch anything when it falls: a standing trunk or a boulder. A
 * superset (from the canopy's reach alone), so an aim outside them surely falls as a lone tree.
 */
function reachArcs(state: SolveState, tree: ClearingTree): Arc[] {
  const { clearing, standing } = state;
  const arcs: Arc[] = [];
  const add = (x: number, y: number, radius: number) => {
    const reach = clearing.canopyRadius + radius;
    const distance = Math.hypot(x - tree.x, y - tree.y);
    if (distance > tree.height + reach) return;
    // Inside its reach: any aim might touch it.
    const half = distance <= reach ? Math.PI : Math.asin(reach / distance) + 1e-6;
    arcs.push({ center: Math.atan2(y - tree.y, x - tree.x), half });
  };
  for (const other of clearing.trees) {
    if (other.id !== tree.id && standing.has(other.id)) add(other.x, other.y, clearing.trunkRadius);
  }
  for (const boulder of clearing.boulders) add(boulder.x, boulder.y, boulder.radius);
  return arcs;
}

const inArc = (arc: Arc, angle: number) => {
  const turn = turnOf(angle - arc.center);
  return Math.min(turn, TURN - turn) <= arc.half;
};

/** A window of grid aims on one tree that might hold `bound` across the whole hold. */
interface Candidate {
  tree: ClearingTree;
  /** Grid index of the window's first aim. */
  start: number;
  /** The worst of its grid aims: no hold window over them does better. */
  bound: Result;
  /** How many neighbouring windows hold the same, and how far this one is from their middle. */
  run: number;
  offCentre: number;
}

/**
 * The best shot from a clearing as it stands, by the round's own rules (resolveFall, chainLogs,
 * forageChain): the most logs, a cabin hit worst of all, then the most foraged. A shot counts at
 * the worst it gets with the aim anywhere across `hold` degrees, so it's one a solid player can
 * line up, never a sliver; among equals, the one in the widest run of them, nearest its middle.
 *
 * How: every standing tree is felled every `aimStep` degrees (an aim that can't touch anything
 * is a lone fall, worked out only when nothing beats a single). Any hold window covers a few
 * neighbouring grid aims, so the worst of those bounds it. The windows with the best bounds are
 * then checked `refineSplit` times finer (at most `refineTop`), best first, until the best one
 * checked is at least as good as any bound left: that's the answer. At most `maxEvaluations`
 * fellings are worked out. Deterministic: the same state and solver numbers give the same shot
 * on every phone. Nothing when no tree stands.
 */
export function solveBestShot(state: SolveState, solver: WoodcuttingSolver): BestShot | undefined {
  const { clearing, standing } = state;
  const trees = clearing.trees.filter((tree) => standing.has(tree.id));
  if (trees.length === 0) return undefined;
  const arcs = new Map(trees.map((tree) => [tree.id, reachArcs(state, tree)]));
  let evaluations = 0;

  const fell = (tree: ClearingTree, angle: number): Result => {
    evaluations += 1;
    const chain = resolveFall(clearing, standing, tree.id, turnOf(angle), state.rules);
    if (hitsCabin(chain)) return { value: -1, drops: 0, trees: chain.steps.length };
    let drops = 0;
    const forage = state.forage;
    if (forage) {
      const found = forageChain(clearing, chain, forage.forage, forage.rules, new Set(forage.paid));
      drops = found.drops.reduce((sum, stack) => sum + stack.count, 0);
    }
    return {
      value: chainLogs(chain.steps.length, state.chainExponent),
      drops,
      trees: chain.steps.length,
    };
  };
  // An aim not worked out (a lone fall, or over budget): it never beats a chain.
  const lone: Result = { value: 0, drops: 0, trees: 1 };

  const split = solver.refineSplit;
  const steps = Math.max(1, Math.round(360 / solver.aimStep));
  const fineSteps = steps * split;
  const fine = TURN / fineSteps;
  // Fine steps across a hold window, and the grid steps every such window surely covers.
  const hold = Math.min(Math.round((solver.hold * Math.PI) / 180 / fine), fineSteps - 1);
  const span = Math.max(Math.floor(hold / split) - 1, 0);

  const search = (skipLone: boolean): BestShot | undefined => {
    // Every aim worked out, by fine index (grid aims are every `split`th), per tree.
    const tried = new Map(trees.map((tree) => [tree.id, new Map<number, Result>()]));
    const result = (tree: ClearingTree, index: number): Result => {
      const at = ((index % fineSteps) + fineSteps) % fineSteps;
      const known = tried.get(tree.id);
      const seen = known?.get(at);
      if (seen) return seen;
      const angle = at * fine;
      const treeArcs = arcs.get(tree.id) ?? [];
      // A forked tree's trunks fan out: alone only if none of them can touch anything.
      const alone =
        skipLone &&
        !trunkAngles(tree, angle).some((trunk) => treeArcs.some((arc) => inArc(arc, trunk)));
      const got = alone || evaluations >= solver.maxEvaluations ? lone : fell(tree, angle);
      known?.set(at, got);
      return got;
    };
    const candidates: Candidate[] = [];
    for (const tree of trees) {
      const grid = Array.from({ length: steps }, (_, index) => result(tree, index * split));
      const bounds = grid.map((first, index) => {
        let bound = first;
        for (let k = 1; k <= span; k++) bound = worst(bound, grid[(index + k) % steps] ?? lone);
        return bound;
      });
      candidates.push(...withRuns(tree, bounds));
    }
    candidates.sort(
      (a, b) =>
        compare(b.bound, a.bound) ||
        b.run - a.run ||
        a.offCentre - b.offCentre ||
        trees.indexOf(a.tree) - trees.indexOf(b.tree) ||
        a.start - b.start,
    );
    // Best bound first: the best hold window among the fine aims round it.
    let chosen: { tree: ClearingTree; held: Result; centre: number; got: Result } | undefined;
    for (const candidate of candidates.slice(0, solver.refineTop)) {
      if (chosen && compare(candidate.bound, chosen.held) <= 0) break;
      const { tree } = candidate;
      const first = candidate.start * split;
      const last = (candidate.start + span) * split;
      // Every hold window that covers this one's grid aims starts in here.
      const starts: { start: number; held: Result }[] = [];
      for (let start = last - hold; start <= first; start++) {
        let held = result(tree, start);
        for (let k = 1; k <= hold && compare(held, lone) > 0; k++) {
          held = worst(held, result(tree, start + k));
        }
        starts.push({ start, held });
      }
      const top = starts.reduce((a, b) => (compare(b.held, a.held) > 0 ? b : a));
      const equal = starts.filter((entry) => compare(entry.held, top.held) === 0);
      const middle = equal[Math.floor((equal.length - 1) / 2)] ?? top;
      if (!chosen || compare(top.held, chosen.held) > 0) {
        const centre = middle.start + Math.floor(hold / 2);
        chosen = { tree, held: top.held, centre, got: result(tree, centre) };
      }
    }
    if (!chosen) return undefined;
    return {
      tree: chosen.tree.id,
      angle: turnOf(chosen.centre * fine),
      trees: chosen.got.trees,
      logs: Math.max(chosen.got.value, 0),
      drops: chosen.got.drops,
      held: Math.max(chosen.held.value, 0),
      cabin: chosen.got.value < 0,
      evaluations,
    };
  };

  const found = search(true);
  if (found && found.logs > chainLogs(1, state.chainExponent)) return found;
  // Nothing beats a single: where a lone tree lands matters then (the cabin, a patch).
  return search(false);
}

/**
 * Each window's bound, with how many neighbouring windows (round the circle) share it and how far
 * it is from their middle.
 */
function withRuns(tree: ClearingTree, bounds: readonly Result[]): Candidate[] {
  const count = bounds.length;
  const at = (index: number) => bounds[((index % count) + count) % count];
  const same = (a: Result | undefined, b: Result | undefined) =>
    a !== undefined && b !== undefined && compare(a, b) === 0;
  // Start at a window unlike the one before it, so no run is split across 0.
  const from = bounds.findIndex((bound, index) => !same(bound, at(index - 1)));
  const candidates: Candidate[] = [];
  const add = (start: number, length: number) => {
    for (let k = 0; k < length; k++) {
      const bound = at(start + k);
      if (bound) {
        const offCentre = Math.abs(k - (length - 1) / 2);
        candidates.push({ tree, start: (start + k) % count, bound, run: length, offCentre });
      }
    }
  };
  if (from < 0) {
    add(0, count);
    return candidates;
  }
  let start = from;
  for (let offset = 1; offset <= count; offset++) {
    const index = from + offset;
    if (offset < count && same(at(index), at(index - 1))) continue;
    add(start, index - start);
    start = index;
  }
  return candidates;
}
