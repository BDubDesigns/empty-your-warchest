import { describe, expect, it } from 'vitest';
import { stackAlongEdges, type StackItem } from '../src/camp3d/logic/signStack';

const none = { left: false, right: false, top: false, bottom: false };
const item = (left: number, top: number, edges: Partial<StackItem['edges']>): StackItem => ({
  left,
  top,
  width: 80,
  height: 30,
  edges: { ...none, ...edges },
});

describe('stackAlongEdges', () => {
  it('stacks overlapping signs on one edge with the gap, in their order', () => {
    const a = item(8, 100, { left: true });
    const b = item(8, 110, { left: true });
    stackAlongEdges([a, b], 4, 8, 360, 640);
    expect([a.top, b.top]).toEqual([100, 134]);
  });

  it('leaves signs that are not against an edge, and those already apart', () => {
    const free = item(150, 100, {});
    const a = item(8, 100, { left: true });
    const b = item(8, 300, { left: true });
    stackAlongEdges([free, a, b], 4, 8, 360, 640);
    expect([free.top, a.top, b.top]).toEqual([100, 100, 300]);
  });

  it('slides an edge sign clear of a free one it overlaps, which stays', () => {
    const edgeSign = item(8, 176, { left: true });
    const free = item(60, 188, {});
    stackAlongEdges([edgeSign, free], 4, 8, 360, 640);
    expect(free.top).toBe(188);
    expect(edgeSign.top).toBe(188 - 4 - 30);
  });

  it('backs the stack up when it would run off the far end', () => {
    const a = item(272, 590, { right: true });
    const b = item(272, 600, { right: true });
    stackAlongEdges([a, b], 4, 8, 360, 640);
    expect(b.top + b.height).toBeLessThanOrEqual(632);
    expect(b.top - (a.top + a.height)).toBeGreaterThanOrEqual(4);
  });

  it('stacks across a top edge', () => {
    const a = item(100, 8, { top: true });
    const b = item(120, 8, { top: true });
    stackAlongEdges([a, b], 4, 8, 360, 640);
    expect([a.left, b.left]).toEqual([100, 184]);
  });
});
