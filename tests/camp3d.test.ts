import { describe, expect, it } from 'vitest';
import {
  cameraDistance,
  cameraPosition,
  clampTarget,
  glideVelocity,
  panVelocity,
} from '../src/camp3d/logic/camera';
import { summariseFrames } from '../src/camp3d/logic/frames';
import { pickStation } from '../src/camp3d/logic/pick';
import {
  campProblems,
  insidePalisade,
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
        const shed = edit.buildings.find((building) => building.id === 'carpenters_shed');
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
    ).toContain(`"carpenters_shed" doesn't fit the plot`);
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
