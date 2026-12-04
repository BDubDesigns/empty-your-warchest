import { describe, expect, it } from 'vitest';
import {
  mergeTimings,
  parseTimings,
  planShards,
  typicalTime,
  type Timings,
} from '../e2e/shards/plan';

const units = (...keys: string[]) => keys.map((key) => ({ keys: [key] }));

describe('planShards', () => {
  it('puts the slowest tests apart and fills each machine up to about the same time', () => {
    const times = { a: 60, b: 50, c: 40, d: 30, e: 20, f: 10 };
    const { shardOf, load } = planShards(units('a', 'b', 'c', 'd', 'e', 'f'), times, 3);
    expect(load).toEqual([70, 70, 70]);
    expect(new Set([shardOf[0], shardOf[1], shardOf[2]]).size).toBe(3);
  });

  it('keeps a serial group on one machine', () => {
    const { shardOf, load } = planShards(
      [{ keys: ['a', 'b'] }, ...units('c', 'd')],
      { a: 10, b: 10, c: 20, d: 20 },
      2,
    );
    expect(load.sort()).toEqual([20, 40]);
    expect(shardOf[1]).not.toBe(shardOf[2]);
  });

  it('gives a test with no time yet the typical time', () => {
    const { load } = planShards(units('a', 'b', 'new'), { a: 10, b: 30 }, 1);
    expect(load).toEqual([60]);
  });

  it('reaches the same split whatever order the tests come in', () => {
    const times = { a: 5, b: 5, c: 5, d: 5, e: 7 };
    const keys = ['a', 'b', 'c', 'd', 'e'];
    const plan = (order: string[]) => {
      const { shardOf } = planShards(units(...order), times, 3);
      return Object.fromEntries(order.map((key, i) => [key, shardOf[i]]));
    };
    expect(plan([...keys].reverse())).toEqual(plan(keys));
  });

  it('leaves extra machines empty rather than failing', () => {
    expect(planShards(units('a'), { a: 5 }, 3).load).toEqual([5, 0, 0]);
  });
});

describe('mergeTimings', () => {
  const previous: Timings = {
    version: 1,
    updated: '2026-12-01T00:00:00.000Z',
    runs: 2,
    tests: { kept: 100, moved: 100, gone: 100 },
  };

  it('moves each passed test a part of the way to its new time and drops deleted tests', () => {
    const merged = mergeTimings(
      previous,
      [
        { tests: ['kept', 'moved'], times: { moved: 200 } },
        { tests: ['added'], times: { added: 50 } },
      ],
      new Date('2026-12-04T00:00:00.000Z'),
      0.3,
    );
    expect(merged).toEqual({
      version: 1,
      updated: '2026-12-04T00:00:00.000Z',
      runs: 3,
      tests: { added: 50, kept: 100, moved: 130 },
    });
  });

  it('starts from the first run when there were no timings', () => {
    const merged = mergeTimings(null, [{ tests: ['a'], times: { a: 42 } }], new Date(0));
    expect(merged.tests).toEqual({ a: 42 });
    expect(merged.runs).toBe(1);
  });
});

describe('parseTimings', () => {
  it('reads a timings file back', () => {
    const timings = mergeTimings(null, [{ tests: ['a'], times: { a: 1 } }], new Date(0));
    expect(parseTimings(JSON.stringify(timings))).toEqual(timings);
  });

  it('turns down anything else, so CI falls back to splitting by count', () => {
    expect(parseTimings('not json')).toBeNull();
    expect(parseTimings('{"version":2,"updated":"x","runs":1,"tests":{}}')).toBeNull();
    expect(parseTimings('{"version":1,"updated":"x","runs":1,"tests":{"a":"slow"}}')).toBeNull();
  });
});

describe('typicalTime', () => {
  it('is the median, or a second when nothing is known', () => {
    expect(typicalTime({ a: 1, b: 9, c: 3 })).toBe(3);
    expect(typicalTime({ a: 2, b: 4 })).toBe(3);
    expect(typicalTime({})).toBe(1000);
  });
});
