import type { Farming } from '../../../data';

/** A moisture cell against the wet band: too dry, evenly wet, or past it (a puddle at its worst). */
export type CellState = 'dry' | 'wet' | 'soaked';

/** How wet a mound is, cell by cell. */
export interface MoistureStats {
  /** Cells in the mound's circle. */
  cells: number;
  /** In the band, under it, and past it; and wet at all (from the band's low end). */
  inBand: number;
  dry: number;
  soaked: number;
  wet: number;
  /** Past the puddle line (a shiny puddle shows). */
  puddles: number;
  /** Shares of the cells: in the band, and wet at all. */
  share: number;
  coverage: number;
}

/**
 * A planted mound's soil as a grid of moisture cells (no rendering): cells `cell` m across over a
 * circle of `radius` m (an odd number of them, a cell in the middle), the cells whose middles are
 * in it counting. 0 is dust dry and 1 an even wetting. The can soaks the cells round its spout by
 * the data's kernel: `kernel[ring]` of the pour at `ring` cells from the spout, eased between rings
 * so a moving spout wets smoothly.
 */
export class MoistureGrid {
  readonly rules: Farming['water'];
  /** Cells a side, and one cell's width (m). */
  readonly size: number;
  readonly cell: number;
  readonly radius: number;
  /** Each cell's moisture, row by row (rows run along z, columns along x). */
  readonly cells: Float64Array;
  /** Whether each cell is in the mound. */
  readonly inside: Uint8Array;
  readonly count: number;

  constructor(rules: Farming['water'], radius: number) {
    this.rules = rules;
    this.cell = rules.cell;
    this.radius = Math.max(radius, this.cell / 2);
    const across = Math.round((this.radius * 2) / this.cell);
    this.size = Math.max(across % 2 === 0 ? across + 1 : across, 3);
    this.cells = new Float64Array(this.size * this.size);
    this.inside = new Uint8Array(this.size * this.size);
    let count = 0;
    for (let row = 0; row < this.size; row++) {
      for (let col = 0; col < this.size; col++) {
        const { x, z } = this.centre(col, row);
        if (Math.hypot(x, z) <= this.radius + 1e-9) {
          this.inside[row * this.size + col] = 1;
          count++;
        }
      }
    }
    this.count = count;
  }

  /** Half the grid's width (m): its edge from the middle. */
  get half(): number {
    return (this.size * this.cell) / 2;
  }

  /** A cell's middle, from the mound's middle (m). */
  centre(col: number, row: number): { x: number; z: number } {
    const { cell, half } = this;
    return { x: -half + (col + 0.5) * cell, z: -half + (row + 0.5) * cell };
  }

  /** A cell's moisture (0 outside the grid or the mound). */
  get(col: number, row: number): number {
    if (col < 0 || row < 0 || col >= this.size || row >= this.size) return 0;
    const index = row * this.size + col;
    return this.inside[index] ? (this.cells[index] ?? 0) : 0;
  }

  /** A cell's state against the wet band. */
  stateOf(moisture: number): CellState {
    const { low, high } = this.rules.band;
    if (moisture < low - 1e-9) return 'dry';
    return moisture > high + 1e-9 ? 'soaked' : 'wet';
  }

  /**
   * Soaks `amount` (of an even wetting) into the cell under (x, z) (m from the mound's middle), and
   * its kernel share into the cells round it. Returns how much went into the mound (the rest
   * spilled off its edge) and the cells that went past the puddle line.
   */
  soak(x: number, z: number, amount: number): { soaked: number; puddled: number[] } {
    const { kernel, puddle } = this.rules;
    const cell = this.cell;
    const reach = kernel.length;
    const spoutCol = (x + this.half) / cell - 0.5;
    const spoutRow = (z + this.half) / cell - 0.5;
    let soaked = 0;
    const puddled: number[] = [];
    if (amount <= 0) return { soaked, puddled };
    const fromCol = Math.max(Math.floor(spoutCol - reach), 0);
    const toCol = Math.min(Math.ceil(spoutCol + reach), this.size - 1);
    const fromRow = Math.max(Math.floor(spoutRow - reach), 0);
    const toRow = Math.min(Math.ceil(spoutRow + reach), this.size - 1);
    for (let row = fromRow; row <= toRow; row++) {
      for (let col = fromCol; col <= toCol; col++) {
        const index = row * this.size + col;
        if (!this.inside[index]) continue;
        const weight = kernelAt(kernel, Math.hypot(col - spoutCol, row - spoutRow));
        if (weight <= 0) continue;
        const before = this.cells[index] ?? 0;
        const after = before + amount * weight;
        this.cells[index] = after;
        soaked += amount * weight;
        if (before <= puddle && after > puddle) puddled.push(index);
      }
    }
    return { soaked, puddled };
  }

  /** How wet the mound is now. */
  stats(): MoistureStats {
    const { puddle } = this.rules;
    let inBand = 0;
    let dry = 0;
    let soaked = 0;
    let puddles = 0;
    this.cells.forEach((moisture, index) => {
      if (!this.inside[index]) return;
      const state = this.stateOf(moisture);
      if (state === 'dry') dry++;
      else if (state === 'soaked') soaked++;
      else inBand++;
      if (moisture > puddle) puddles++;
    });
    const cells = Math.max(this.count, 1);
    const wet = inBand + soaked;
    return {
      cells: this.count,
      inBand,
      dry,
      soaked,
      wet,
      puddles,
      share: inBand / cells,
      coverage: wet / cells,
    };
  }

  /** Moisture at (x, z) (m from the middle), eased between cell middles: for drawing the soil. */
  sample(x: number, z: number): number {
    const cell = this.cell;
    const col = (x + this.half) / cell - 0.5;
    const row = (z + this.half) / cell - 0.5;
    const c0 = Math.floor(col);
    const r0 = Math.floor(row);
    // Eased (smoothstep) between cells, so drawn edges curve rather than kink at cell lines.
    const tc = smooth(col - c0);
    const tr = smooth(row - r0);
    const top = this.get(c0, r0) * (1 - tc) + this.get(c0 + 1, r0) * tc;
    const bottom = this.get(c0, r0 + 1) * (1 - tc) + this.get(c0 + 1, r0 + 1) * tc;
    return top * (1 - tr) + bottom * tr;
  }
}

/** The kernel's weight `distance` cells from the spout, eased between its rings (0 past them). */
export function kernelAt(kernel: readonly number[], distance: number): number {
  const ring = Math.floor(distance);
  const t = distance - ring;
  const here = kernel[ring] ?? 0;
  const next = kernel[ring + 1] ?? 0;
  return here + (next - here) * t;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
