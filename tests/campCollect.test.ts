import { describe, expect, it } from 'vitest';
import {
  arcPoint,
  bump,
  flightSeconds,
  heapPieces,
  heapSlots,
  openness,
  pourPieces,
} from '../src/camp3d/logic/collect';
import { campSignWork, collectAllShown, collectLabel } from '../src/camp3d/logic/signs';
import { campProblems, layoutCamp, parseGameData, type GameDataInput } from '../src/data';
import { data, editableRawData } from './helpers';

// Collecting in the castle camp (C1c): the heaps by the buildings, the pour into the keep's chest,
// and what the signs say about the workers.

const { collect } = data.camp;

function problemsWith(edit: (camp: GameDataInput['camp'], raw: GameDataInput) => void): string[] {
  const raw = editableRawData();
  edit(raw.camp, raw);
  try {
    return campProblems(parseGameData(raw)).map((problem) => problem.message);
  } catch (error) {
    return [String(error)];
  }
}

describe('camp heaps', () => {
  const heap = { per: 2, max: 5, row: 3, gap: 0.05 };

  it('shows a piece for every few items (a part counts), at most its cap', () => {
    expect(heapPieces([{ item: 'log', count: 3 }], heap)).toEqual(['log', 'log']);
    expect(heapPieces([{ item: 'log', count: 40 }], heap)).toHaveLength(5);
    expect(heapPieces([], heap)).toEqual([]);
  });

  it('takes turns between the stacks of a mixed pile', () => {
    expect(
      heapPieces(
        [
          { item: 'feather', count: 10 },
          { item: 'sunflower_seed', count: 2 },
        ],
        heap,
      ),
    ).toEqual(['feather', 'sunflower_seed', 'feather', 'feather', 'feather']);
  });

  it('stacks like a woodpile: a full row, one fewer above in its gaps, then a new pile on top', () => {
    const size = [1, 0.2, 0.3] as const;
    const slots = heapSlots(7, heap, size);
    expect(slots).toHaveLength(7);
    // The bottom row of 3 sits on the ground, side by side across z, round the middle.
    const across = size[2] + heap.gap;
    expect(slots.slice(0, 3).map((slot) => slot[1])).toEqual([0.1, 0.1, 0.1]);
    expect(slots[0]?.[2]).toBeCloseTo(-across);
    expect(slots[2]?.[2]).toBeCloseTo(across);
    // The next row of 2 in the gaps, then 1, then the next pile starts over the top.
    expect(slots[3]?.[2]).toBeCloseTo(-across / 2);
    expect(slots[5]?.[2]).toBeCloseTo(0);
    expect(slots[6]?.[1]).toBeGreaterThan(slots[5]?.[1] ?? Infinity);
  });
});

describe('the camp pour', () => {
  const pour = { maxPieces: 4, staggerSeconds: 0.1 };

  it('pours each stack as at most a few pieces, one stack after another, adding up exactly', () => {
    const pieces = pourPieces(
      [
        { item: 'log', count: 10 },
        { item: 'stave', count: 2 },
      ],
      pour,
      0.5,
    );
    const logs = pieces.filter((piece) => piece.item === 'log');
    expect(logs).toHaveLength(4);
    expect(logs.reduce((sum, piece) => sum + piece.share, 0)).toBe(10);
    expect(pieces.map((piece) => piece.delay)).toEqual([0.5, 0.6, 0.7, 0.8, 0.9, 1]);
  });

  it('flies further for longer', () => {
    expect(flightSeconds(collect.flight, 40)).toBeGreaterThan(flightSeconds(collect.flight, 10));
  });

  it('arcs from the roof up over the middle and lands in the chest', () => {
    const from = [0, 5, 20] as [number, number, number];
    const to = [0, 1, -8] as [number, number, number];
    const flight = { arc: 0.35, minArc: 3 };
    expect(arcPoint(flight, from, to, 0)).toEqual(from);
    const end = arcPoint(flight, from, to, 1);
    to.forEach((value, axis) => {
      expect(end[axis]).toBeCloseTo(value);
    });
    const middle = arcPoint(flight, from, to, 0.5);
    expect(middle[1]).toBeGreaterThan(from[1]);
  });

  it('opens a roof, holds it open while the pour lasts, then shuts it', () => {
    expect(openness(0, 2, 0.3)).toBe(0);
    expect(openness(0.3, 2, 0.3)).toBe(1);
    expect(openness(1.5, 2, 0.3)).toBe(1);
    expect(openness(2.15, 2, 0.3)).toBeCloseTo(0.5);
    expect(openness(2.3, 2, 0.3)).toBeCloseTo(0);
    // A pour that ends before the roof's fully open shuts from where it got to.
    expect(openness(0.2, 0.1, 0.3)).toBeLessThanOrEqual(openness(0.1, 0.1, 0.3));
  });

  it('knocks the lid up as a piece lands, and only for a moment', () => {
    const chest = { bump: 0.1, bumpSeconds: 0.2 };
    expect(bump(chest, -0.1)).toBe(0);
    expect(bump(chest, 0.1)).toBeCloseTo(0.1);
    expect(bump(chest, 0.2)).toBe(0);
  });
});

describe('camp signs for the workers', () => {
  const state = { pile: [], crew: 1, freeWorkers: 0, plots: 4, ripeIn: undefined };

  it('offer Collect as the icon and the count, said aloud in full', () => {
    const icon = data.camp.collect.icon;
    expect(collectLabel(data, [{ item: 'stave', count: 8 }])).toEqual({
      label: `${icon} 8`,
      aria: 'Collect 8 staves',
    });
    expect(
      collectLabel(data, [
        { item: 'feather', count: 3 },
        { item: 'sunflower_seed', count: 2 },
      ]).aria,
    ).toBe('Collect 5 items');
    expect(campSignWork(data, 'workbench', state, false).collect).toBeUndefined();
  });

  it('show the crew and what they make when open, − only if one is on, + only if one is free', () => {
    expect(campSignWork(data, 'workbench', state, false).crew).toBeUndefined();
    const crew = campSignWork(data, 'workbench', { ...state, freeWorkers: 2 }, true).crew;
    expect(crew?.label).toMatch(/^👷 1 · .*staves\/min$/);
    expect(crew).toMatchObject({ less: true, more: true });
    expect(campSignWork(data, 'workbench', { ...state, crew: 0 }, true).crew).toMatchObject({
      label: '👷 0 · No workers',
      less: false,
      more: false,
    });
    // No job, no crew: the cauldron.
    expect(campSignWork(data, 'cauldron', state, true).crew).toBeUndefined();
  });

  it("show the farm's plots tended open, and when it's ripe open or shut", () => {
    expect(campSignWork(data, 'farm', { ...state, crew: 2 }, true)).toMatchObject({
      plots: '👷 2 of 4 plots tended',
    });
    expect(campSignWork(data, 'farm', { ...state, ripeIn: 2.8 }, false)).toEqual({
      ripe: 'Ripe in 2:48',
    });
    expect(campSignWork(data, 'farm', { ...state, ripeIn: 0 }, false).ripe).toBe('🌾 Ripe!');
  });

  it('offer Collect all only once two or more stations have piles', () => {
    const one = [{ item: 'log', count: 1 }];
    expect(collectAllShown([one, [], []])).toBe(false);
    expect(collectAllShown([one, [{ item: 'stave', count: 2 }]])).toBe(true);
  });
});

describe('the camp keep and heaps in data', () => {
  it("puts the chest at the keep's door and each heap on the ground by its building", () => {
    const layout = layoutCamp(data.camp);
    const { keep } = layout;
    expect(keep.chest.at[2]).toBeGreaterThan(keep.max[1]);
    for (const tap of layout.taps) {
      expect(tap.heap[1]).toBe(0);
      expect(Math.hypot(tap.heap[0] - tap.sign[0], tap.heap[2] - tap.sign[2])).toBeLessThan(8);
      // Pours leave from over the building.
      expect(tap.from[1]).toBeGreaterThan(tap.height);
    }
  });

  it('fails loudly on an item look with no piece, or a keep that is a station', () => {
    expect(
      problemsWith((edit) => {
        delete edit.collect.pieces.round;
      }).join('\n'),
    ).toContain('No piece for the "round" look (log)');
    expect(
      problemsWith((edit) => {
        const keep = edit.buildings.find((building) => building.id === edit.keep.building);
        if (keep) keep.station = 'cauldron';
      }).join('\n'),
    ).toContain('The keep is no station');
  });
});
