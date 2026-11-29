import type { Farming } from '../../../data';

/** A point on the plot, from the hole's middle (m): x across, z toward the camera. */
export interface PlotPoint {
  x: number;
  z: number;
}

/**
 * Covering the seeds, without any rendering: the dug dirt lies round the rim in `sectors` heaps,
 * each 1 heap's worth. A swipe inward over one pushes `pushPerMetre` heaps a metre of it into the
 * hole, and `spread` of that from the heaps either side, so a stroke moves a wedge of the pile. A
 * heap's `pushed` is how far it's moved in (0 at the rim, 1 all in). Covered once `need` of it is in.
 */
export class Cover {
  readonly rules: Farming['cover'];
  /** The hole's radius (m): a push counts from 3 holes out to the middle. */
  readonly hole: number;
  readonly pushPerMetre: number;
  /** Dirt left in each heap (1 full, 0 all pushed in), from +x round toward +z. */
  readonly heaps: number[];
  pushes = 0;

  constructor(rules: Farming['cover'], hole: number, pushPerMetre: number) {
    this.rules = rules;
    this.hole = Math.max(hole, 1e-3);
    this.pushPerMetre = pushPerMetre;
    this.heaps = Array.from({ length: rules.sectors }, () => 1);
  }

  /** The share of the dirt back in the hole. */
  get filled(): number {
    const left = this.heaps.reduce((sum, heap) => sum + heap, 0);
    return 1 - left / this.heaps.length;
  }

  get covered(): boolean {
    return this.filled >= this.rules.need - 1e-9;
  }

  /** The heap a point is over (by its angle round the hole's middle). */
  heapAt(point: PlotPoint): number {
    const sectors = this.heaps.length;
    const angle = Math.atan2(point.z, point.x);
    const turn = (angle / (Math.PI * 2) + 1) % 1;
    return Math.round(turn * sectors) % sectors;
  }

  /** A heap's middle, as an angle round the hole (radians from +x toward +z). */
  angleOf(heap: number): number {
    return (heap / this.heaps.length) * Math.PI * 2;
  }

  /**
   * The finger moved from `from` to `to`: whatever of that moved in toward the middle, over the
   * pile (within 3 holes of the middle), pushes dirt in. Returns how much went in (in heaps).
   */
  push(from: PlotPoint, to: PlotPoint): number {
    const reach = this.hole * 3;
    const r0 = Math.hypot(from.x, from.z);
    const r1 = Math.hypot(to.x, to.z);
    if (r0 > reach || r1 >= r0) return 0;
    const inward = r0 - Math.max(r1, 0);
    const amount = inward * this.pushPerMetre;
    const heap = this.heapAt(from);
    const sectors = this.heaps.length;
    let moved = 0;
    for (const [offset, share] of [
      [0, 1],
      [-1, this.rules.spread],
      [1, this.rules.spread],
    ] as const) {
      const index = (heap + offset + sectors) % sectors;
      const left = this.heaps[index] ?? 0;
      const take = Math.min(left, amount * share);
      this.heaps[index] = left - take;
      moved += take;
    }
    if (moved > 0) this.pushes++;
    return moved;
  }
}
