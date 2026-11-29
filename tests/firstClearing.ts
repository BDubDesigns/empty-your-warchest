import type { Clearing } from '../src/data';

/**
 * The old hand-made first clearing (before the guided tutorials), kept as a test fixture: many
 * rule tests lean on its shapes (the a1–a4 diagonal run, the b column, forked c1 and d1).
 */
export const firstClearing: Clearing = {
  id: 'first_clearing',
  width: 360,
  height: 640,
  canopyRadius: 28,
  trunkRadius: 7,
  canopyStart: 0.3,
  trees: [
    // A diagonal run that chains when aimed down-right.
    { id: 'a1', x: 70, y: 110, height: 100 },
    { id: 'a2', x: 140, y: 170, height: 100 },
    { id: 'a3', x: 210, y: 230, height: 100 },
    { id: 'a4', x: 280, y: 290, height: 90 },
    // A column along the left edge.
    { id: 'b1', x: 60, y: 300, height: 110 },
    { id: 'b2', x: 60, y: 400, height: 110 },
    { id: 'b3', x: 65, y: 505, height: 100 },
    // A loose cluster to find a line through.
    { id: 'c1', x: 180, y: 380, height: 120, forks: [-25, 25] },
    { id: 'c2', x: 250, y: 430, height: 100 },
    { id: 'c3', x: 300, y: 520, height: 100 },
    { id: 'c4', x: 170, y: 560, height: 100 },
    // Loners.
    { id: 'd1', x: 290, y: 120, height: 110, forks: [-30, 30] },
    { id: 'd2', x: 170, y: 300, height: 90 },
    { id: 'd3', x: 300, y: 610, height: 90 },
  ],
  boulders: [],
};
