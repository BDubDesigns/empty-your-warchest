import { describe, expect, it } from 'vitest';
import {
  cameraDistance,
  cameraPosition,
  clampTarget,
  clampZoom,
  easeZoom,
  glideVelocity,
  panLimits,
  panVelocity,
  pinchZoom,
  wheelZoom,
} from '../src/camp3d/logic/camera';
import { emberAge, emberAt, flicker } from '../src/camp3d/logic/fire';
import { campPlanFor } from '../src/camp3d/logic/plan';
import { campCardText } from '../src/camp3d/logic/card';
import { summariseFrames } from '../src/camp3d/logic/frames';
import { pickStation } from '../src/camp3d/logic/pick';
import {
  campProblems,
  insidePalisade,
  defaultCampPlan,
  layoutCamp,
  palisadeLength,
  palisadePoint,
  parseGameData,
  type GameDataInput,
} from '../src/data';
import { data, editableRawData } from './helpers';

const camp = data.camp;

/** The real data with one change to the camp, and the camp's problems (not a throw). */
function problemsWith(edit: (camp: GameDataInput['camp'], raw: GameDataInput) => void): string[] {
  const raw = editableRawData();
  edit(raw.camp, raw);
  try {
    return campProblems(parseGameData(raw)).map((problem) => problem.message);
  } catch (error) {
    return [String(error)];
  }
}

describe('the castle camp', () => {
  it('holds together as shipped', () => {
    expect(campProblems(data)).toEqual([]);
  });

  it('puts every station on a building inside the walls or a spot outside them', () => {
    const layout = layoutCamp(camp);
    expect(layout.taps.map((tap) => tap.station).sort()).toEqual(
      data.stations.map((station) => station.id).sort(),
    );
    for (const spot of camp.outside) expect(insidePalisade(camp, spot.at)).toBe(false);
    for (const plot of layout.plots) {
      expect(insidePalisade(camp, plot.min)).toBe(true);
      expect(insidePalisade(camp, plot.max)).toBe(true);
    }
  });

  it('lays each house a wall piece per facade letter, the keep on its spot', () => {
    const layout = layoutCamp(camp);
    const keep = layout.houses.find((house) => house.id === 'keep');
    if (!keep) throw new Error('No keep');
    // 3 × 2 modules, two storeys: 10 modules round each storey, one door and windows with extras.
    const walls = keep.pieces.filter((piece) => piece.node?.startsWith('Wall_'));
    expect(walls).toHaveLength(20);
    expect(keep.min).toEqual([-3, -12]);
    expect(keep.max).toEqual([3, -8]);
    expect(keep.height).toBe(6);
  });

  it('rings the camp in stakes, with a gap for the gate', () => {
    const layout = layoutCamp(camp);
    const { gate } = camp.palisade;
    const gap = gate.width / 2 + (gate.tower.modules[0] * camp.module) / 2;
    // One every `every` m round the outline, but for those in the gate's gap.
    const all = Math.round(palisadeLength(camp) / camp.palisade.stake.every);
    const inGap = Math.round((gap * 2) / camp.palisade.stake.every);
    expect(Math.abs(layout.stakes.length - (all - inGap))).toBeLessThanOrEqual(1);
    const front = layout.stakes.filter((stake) => stake.z > camp.palisade.halfSize[1] - 0.01);
    expect(front.every((stake) => Math.abs(stake.x) >= gap)).toBe(true);
    // The same seed lays the same stakes.
    expect(layoutCamp(camp).stakes).toEqual(layout.stakes);
  });

  it('walks round the palisade outline and back to the start', () => {
    const length = palisadeLength(camp);
    expect(palisadePoint(camp, 0).at).toEqual([0, 15]);
    const [x, z] = palisadePoint(camp, length).at;
    expect(x).toBeCloseTo(0);
    expect(z).toBeCloseTo(15);
    // The right side's middle.
    const right = palisadePoint(camp, (length / 4) * 1);
    expect(right.at[0]).toBeCloseTo(12.5);
    expect(right.out).toEqual([1, 0]);
  });

  it('fails loudly when a station has no place in the camp, or two', () => {
    expect(
      problemsWith((edit) => {
        edit.outside = edit.outside.filter((spot) => spot.station !== 'farm');
      }).join('\n'),
    ).toContain('Station "farm" is in the camp 0 times');
    expect(
      problemsWith((edit) => {
        const shed = edit.buildings.find((building) => building.id === 'chopping_shed');
        if (shed) shed.station = 'cauldron';
      }).join('\n'),
    ).toContain('Station "cauldron" is in the camp 2 times');
  });

  it('fails loudly on a plot outside the walls, overlapping, or too small', () => {
    expect(
      problemsWith((edit) => {
        const plot = edit.plots[0];
        if (plot) plot.at = [-12, -8];
      }).join('\n'),
    ).toContain('Must be inside the palisade');
    expect(
      problemsWith((edit) => {
        const plot = edit.plots[1];
        if (plot) plot.at = [-6, -8];
      }).join('\n'),
    ).toContain('Overlaps plot');
    expect(
      problemsWith((edit) => {
        const plot = edit.plots[0];
        if (plot) plot.size = [3, 3];
      }).join('\n'),
    ).toContain(`"woodshed" doesn't fit the plot`);
  });

  it('fails loudly on a facade of the wrong length or an unknown letter', () => {
    expect(
      problemsWith((edit) => {
        const keep = edit.buildings.find((building) => building.id === 'keep');
        if (keep?.kind === 'house') keep.facades.front = ['-d', 'twt'];
      }).join('\n'),
    ).toContain('Needs 3 modules, not 2');
    expect(
      problemsWith((edit) => {
        const keep = edit.buildings.find((building) => building.id === 'keep');
        if (keep?.kind === 'house') keep.facades.back = ['-x-', 't-t'];
      }).join('\n'),
    ).toContain(`"x" isn't in brick`);
  });
});

describe('the camp camera', () => {
  const rules = camp.camera;

  it('backs off until the camp fits across a portrait screen', () => {
    const portrait = cameraDistance(rules, 412 / 915);
    const narrow = cameraDistance(rules, 360 / 800);
    expect(narrow).toBeGreaterThan(portrait);
    // On a wide screen the depth decides.
    expect(cameraDistance(rules, 2)).toBe(cameraDistance(rules, 3));
    const [x, y, z] = cameraPosition(rules, [1, 2], 10);
    expect(x).toBe(1);
    expect(y).toBeCloseTo(Math.sin((rules.pitch * Math.PI) / 180) * 10);
    expect(z).toBeCloseTo(2 + Math.cos((rules.pitch * Math.PI) / 180) * 10);
  });

  it('pans within its limits, and a fling glides to a stop', () => {
    expect(clampTarget(rules, [-100, 100])).toEqual([rules.pan.min[0], rules.pan.max[1]]);
    expect(clampTarget(rules, [1, 2])).toEqual([1, 2]);
    const [vx] = glideVelocity(rules, [10, 0], 1);
    expect(vx).toBeCloseTo(10 * rules.glide);
    const [fx, fz] = panVelocity(
      [
        { t: 0, at: [0, 0] },
        { t: 0.95, at: [1, 0] },
        { t: 1, at: [2, 1] },
      ],
      0.1,
    );
    expect(fx).toBeCloseTo(20);
    expect(fz).toBeCloseTo(20);
    expect(panVelocity([{ t: 0, at: [0, 0] }], 0.1)).toEqual([0, 0]);
  });
});

describe('camp taps', () => {
  const boxes = [
    { station: 'workbench', left: 0, top: 0, right: 100, bottom: 100 },
    { station: 'cauldron', left: 80, top: 0, right: 200, bottom: 100 },
  ];

  it('opens the building tapped, the nearer middle where two overlap', () => {
    expect(pickStation(boxes, 20, 50, 40)).toBe('workbench');
    expect(pickStation(boxes, 98, 50, 40)).toBe('cauldron');
  });

  it('snaps a near miss to the nearest building, and ignores a far one', () => {
    expect(pickStation(boxes, 220, 50, 40)).toBe('cauldron');
    expect(pickStation(boxes, 300, 50, 40)).toBeUndefined();
  });
});

describe('camp frame times', () => {
  it('sums up the median, the slow 5% and the worst', () => {
    const frames = [...Array.from({ length: 95 }, () => 16), 20, 30, 40, 50, 60];
    expect(summariseFrames(frames)).toEqual({
      frames: 100,
      medianMs: 16,
      p95Ms: 20,
      worstMs: 60,
      fps: 63,
    });
    expect(summariseFrames([]).fps).toBe(0);
  });
});

describe('the camp plan', () => {
  it("is the camp's data by default: each plot's building", () => {
    expect(campPlanFor(data)).toEqual(defaultCampPlan(camp));
    expect(defaultCampPlan(camp).front_right).toBeUndefined();
    expect(layoutCamp(camp)).toEqual(layoutCamp(camp, defaultCampPlan(camp)));
  });

  it('lays a building wherever the plan puts it, its tap, sign and fire going with it', () => {
    const moved = { ...defaultCampPlan(camp), front_left: undefined, front_right: 'fire_pit' };
    const layout = layoutCamp(camp, moved);
    const plot = camp.plots.find((one) => one.id === 'front_right');
    const tap = layout.taps.find((one) => one.station === 'fire_pit');
    if (!plot || !tap) throw new Error('No front right plot or fire pit');
    expect((tap.min[0] + tap.max[0]) / 2).toBeCloseTo(plot.at[0]);
    expect(tap.sign[0]).toBeCloseTo(plot.at[0]);
    // The fire pit's fire went with it (the cauldron's stays where it is).
    const pit = layout.fires.filter((fire) => fire.station === 'fire_pit');
    expect(pit).toHaveLength(1);
    expect(pit[0]?.at[0]).toBeCloseTo(plot.at[0]);
    expect(layout.plots.find((one) => one.id === 'front_left')?.empty).toBe(true);
    expect(layout.plots.find((one) => one.id === 'front_right')?.empty).toBe(false);
  });

  it("draws the farm's field a bed per plot, growing back from its front (Brandon, Dec 2)", () => {
    const farmTap = (beds?: number) => {
      const tap = layoutCamp(camp, defaultCampPlan(camp), beds).taps.find(
        (one) => one.station === 'farm',
      );
      if (!tap) throw new Error('No farm');
      return tap;
    };
    const start = data.farming.plots[0]?.count;
    expect(layoutCamp(camp).beds).toBe(start);
    const small = farmTap();
    const big = farmTap(8);
    // The same front; twice the depth for twice the beds.
    expect(big.max[1]).toBeCloseTo(small.max[1]);
    expect(big.min[1]).toBeLessThan(small.min[1]);
    const depth = (tap: { min: number[]; max: number[] }) => (tap.max[1] ?? 0) - (tap.min[1] ?? 0);
    const fence = 2 * (camp.outside.find((spot) => spot.kind === 'fields')?.fence.out ?? 0);
    expect(depth(big) - fence).toBeCloseTo(2 * (depth(small) - fence));
  });

  it('leaves out a building not on the plan (not built yet): no tap, sign or fire', () => {
    const layout = layoutCamp(camp, { ...defaultCampPlan(camp), front_left: undefined });
    expect(layout.taps.map((tap) => tap.station)).not.toContain('fire_pit');
    expect(layout.fires.filter((fire) => fire.station === 'fire_pit')).toEqual([]);
  });

  it("hangs each sign over its tap box's middle, lifted over its top", () => {
    for (const tap of layoutCamp(camp).taps) {
      expect(tap.sign[1]).toBeCloseTo(tap.height + camp.signs.lift);
      expect(tap.sign[0]).toBeCloseTo((tap.min[0] + tap.max[0]) / 2);
    }
  });
});

describe('the camp zoom', () => {
  const rules = camp.camera;

  it('zooms from the whole camp (1) in to its nearest, no further either way', () => {
    expect(clampZoom(rules, 2)).toBe(1);
    expect(clampZoom(rules, 0)).toBe(rules.zoom.min);
    // Fingers twice as far apart: twice as near.
    expect(pinchZoom(rules, 1, 100, 200)).toBeCloseTo(0.5);
    expect(pinchZoom(rules, 0.5, 200, 100)).toBeCloseTo(1);
    expect(pinchZoom(rules, 1, 100, 10_000)).toBe(rules.zoom.min);
    expect(pinchZoom(rules, 0.7, 0, 50)).toBe(0.7);
  });

  it('zooms in a notch at a time on the wheel, and out again', () => {
    const near = wheelZoom(rules, 1, -100);
    expect(near).toBeCloseTo(1 - rules.zoom.wheel);
    expect(wheelZoom(rules, near, 100)).toBeCloseTo(1);
    expect(wheelZoom(rules, 1, 100)).toBe(1);
  });

  it('eases toward the zoom asked for, and lands on it', () => {
    let shown = 1;
    shown = easeZoom(rules, shown, 0.5, 1 / 60);
    expect(shown).toBeLessThan(1);
    expect(shown).toBeGreaterThan(0.5);
    for (let frame = 0; frame < 120; frame++) shown = easeZoom(rules, shown, 0.5, 1 / 60);
    expect(shown).toBe(0.5);
  });

  it("loosens the pan's clamp as it zooms in, and never tightens it", () => {
    expect(panLimits(rules, 1)).toEqual(rules.pan);
    const near = panLimits(rules, rules.zoom.min);
    expect(near.min[0]).toBeLessThan(rules.pan.min[0]);
    expect(near.max[1]).toBeGreaterThan(rules.pan.max[1]);
    // Zoomed in, a target past the far-out clamp is kept; zoomed out, it's pulled back.
    const edge: [number, number] = [rules.pan.max[0] + 3, rules.start[1]];
    expect(clampTarget(rules, edge, rules.zoom.min)[0]).toBe(edge[0]);
    expect(clampTarget(rules, edge, 1)[0]).toBe(rules.pan.max[0]);
  });
});

describe('camp cards', () => {
  it("say the station's icon and name, its level and what it makes", () => {
    const workbench = data.stations.find((station) => station.id === 'workbench');
    if (!workbench) throw new Error('No workbench');
    expect(campCardText(data, 'workbench', 12)).toEqual({
      icon: workbench.icon,
      name: workbench.name,
      detail: `Lv 12 · ${workbench.makes}`,
    });
  });

  it('has a card for every station in the camp', () => {
    const cards = layoutCamp(camp).taps.map((tap) => campCardText(data, tap.station, 1));
    expect(cards).toHaveLength(data.stations.length);
    for (const text of cards) expect(text.detail).toMatch(/^Lv 1 · ./);
  });
});

describe('the camp fire', () => {
  it('flickers between -1 and 1, the flames out of step', () => {
    for (let t = 0; t < 10; t += 0.07) {
      expect(Math.abs(flicker(t, 2, 0))).toBeLessThanOrEqual(1);
    }
    expect(flicker(1.3, 2, 0)).not.toBeCloseTo(flicker(1.3, 2, 0.37));
  });

  it('raises each ember over its life and starts it again, within its spread', () => {
    const rules = camp.fire.embers;
    for (let index = 0; index < rules.count; index++) {
      const age = emberAge(0.4, index, rules.life);
      expect(age).toBeGreaterThanOrEqual(0);
      expect(age).toBeLessThan(1);
      const [x, y, z] = emberAt(0.4, index, rules);
      expect(y).toBeCloseTo(age * rules.rise);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(rules.spread + 1e-9);
    }
  });
});
