import { describe, expect, it } from 'vitest';
import { clampTarget } from '../src/camp3d/logic/camera';
import {
  flightAt,
  flightEase,
  GATE,
  mergePiles,
  outsideStations,
  shownIn,
  viewRules,
} from '../src/camp3d/logic/views';
import { layoutCamp } from '../src/data';
import { data } from './helpers';

const camp = data.camp;

describe("the castle camp's two views (C1c-2)", () => {
  it('shows the outside stations only past the walls, and the rest only inside', () => {
    const outside = outsideStations(data);
    expect([...outside].sort()).toEqual(camp.outside.map((spot) => spot.station).sort());
    for (const station of outside) {
      expect(shownIn('outside', station, outside)).toBe(true);
      expect(shownIn('inside', station, outside)).toBe(false);
    }
    for (const building of camp.buildings.filter((one) => one.station)) {
      expect(shownIn('inside', building.station ?? '', outside)).toBe(true);
      expect(shownIn('outside', building.station ?? '', outside)).toBe(false);
    }
  });

  it('gives each view its own start and pan, and the inside pan stops short of the outside', () => {
    const inside = viewRules(data, 'inside');
    const out = viewRules(data, 'outside');
    expect(inside.start).toEqual([...camp.camera.start]);
    expect(out.start).toEqual([...camp.camera.outside.start]);
    // Zoomed all the way out, the inside view can't pan to the outside view's start.
    const rules = { ...camp.camera, pan: inside.pan };
    expect(clampTarget(rules, out.start)[1]).toBeLessThan(out.start[1]);
  });

  it('flies with a smooth start and end, from where it was to where it goes', () => {
    expect(flightEase(0)).toBe(0);
    expect(flightEase(1)).toBe(1);
    expect(flightEase(0.5)).toBeCloseTo(0.5);
    expect(flightEase(0.1)).toBeLessThan(0.1);
    expect(flightEase(2)).toBe(1);
    const from = { target: [0, 0] as [number, number], zoom: 0.5 };
    const to = { target: [0, 30] as [number, number], zoom: 1 };
    expect(flightAt(from, to, 0)).toEqual(from);
    expect(flightAt(from, to, 1)).toEqual(to);
    expect(flightAt(from, to, 0.5).target[1]).toBeCloseTo(15);
  });

  it("adds the outside piles up for the gate's bubble", () => {
    expect(
      mergePiles([
        [
          { item: 'log', count: 3 },
          { item: 'feather', count: 0 },
        ],
        [{ item: 'feather', count: 2 }],
        [{ item: 'log', count: 4 }],
      ]),
    ).toEqual([
      { item: 'log', count: 7 },
      { item: 'feather', count: 2 },
    ]);
    expect(mergePiles([])).toEqual([]);
  });

  it("lays the gate's tap box round both towers, with its bubble over it", () => {
    const layout = layoutCamp(camp);
    const { tap, towers, z } = layout.gate;
    expect(tap.min[1]).toBeLessThan(z);
    expect(tap.max[1]).toBeGreaterThan(z);
    expect(tap.min[0]).toBeLessThan(0);
    expect(tap.max[0]).toBeGreaterThan(0);
    expect(towers).toHaveLength(2);
    expect(tap.sign[1]).toBeGreaterThan(tap.height);
    expect(layout.taps.some((one) => one.station === GATE)).toBe(false);
  });
});
