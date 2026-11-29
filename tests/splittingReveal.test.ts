import { describe, expect, it } from 'vitest';
import { afterReveal } from '../src/core';
import { SplittingRound, type SplittingEvent } from '../src/stations/splitting';
import type { SplittingLog } from '../src/data';
import { data, testLogger } from './helpers';

const rules = data.splitting;
const feel = rules.feel;
const STEP = 1 / 60;

describe('afterReveal', () => {
  it('leaves a round alone unless its best was shown', () => {
    expect(afterReveal(false, { xp: 5, bonus: 2, base: 9 })).toEqual({ xp: 5, bonus: 2, base: 9 });
  });

  it('keeps the base pay but drops XP and the star bonus', () => {
    expect(afterReveal(true, { xp: 5, bonus: 2, base: 9 })).toEqual({ xp: 0, bonus: 0, base: 9 });
  });
});

describe('showing the best split', () => {
  const log: SplittingLog = {
    id: 'test_log',
    radius: 1,
    height: 1.6,
    rings: 12,
    grains: [{ kind: 'gold', angle: 45, width: 10 }],
    knots: [],
  };

  function setup() {
    const { logger } = testLogger();
    const events: SplittingEvent[] = [];
    let banked: { worth: number; xp: number } | undefined;
    const round = new SplittingRound(
      log,
      {
        logger,
        feel: () => feel,
        rules,
        heads: [4, 5, 6],
        bank: (worth, xp) => {
          banked = { worth, xp };
          return worth;
        },
        onEvent: (event) => events.push(event),
      },
      7,
    );
    return { round, logger, events, banked: () => banked };
  }

  function splitLog(round: SplittingRound) {
    round.strike();
    round.tick(feel.strikeSeconds + STEP);
    for (let stroke = 0; stroke < 20 && round.phase.kind === 'pump'; stroke++) {
      round.pull(feel.pumpTravel);
      round.release();
      round.tick(STEP);
    }
  }

  it('snaps the head and turn to the best plan', () => {
    const { round, events } = setup();
    expect(round.canReveal).toBe(true);
    round.reveal();
    expect(round.revealed).toBe(true);
    expect(round.count).toBe(round.best.count);
    expect(round.plan.worth).toBe(round.best.worth);
    expect(events.some((event) => event.type === 'reveal')).toBe(true);
    // On the best, there's nothing more to show.
    expect(round.canReveal).toBe(false);
    expect(round.reveal()).toBeUndefined();
  });

  it('turning away from the shown best can be snapped back, still with no XP', () => {
    const { round, banked, events } = setup();
    round.reveal();
    round.choose(4);
    round.turnTo(0);
    expect(round.plan.worth).toBeLessThan(round.best.worth);
    expect(round.canReveal).toBe(true);
    round.reveal();
    expect(round.rotation).toBeCloseTo(round.best.rotation);
    expect(round.plan.worth).toBe(round.best.worth);
    expect(events.filter((event) => event.type === 'reveal')).toHaveLength(2);
    splitLog(round);
    expect(banked()).toEqual({ worth: round.best.worth, xp: 0 });
  });

  it('a revealed log pays its staves, with no XP and no star bonus', () => {
    const { round, banked, events } = setup();
    round.reveal();
    splitLog(round);
    const done = events.find((event) => event.type === 'done');
    if (done?.type !== 'done') throw new Error('No done event');
    expect(done.revealed).toBe(true);
    expect(done.bonus).toBe(0);
    expect(banked()).toEqual({ worth: round.best.worth, xp: 0 });
  });

  it('a log that was not shown still pays XP and its star bonus', () => {
    const { round, banked, events } = setup();
    round.choose(round.best.count);
    round.turnTo(round.best.rotation);
    splitLog(round);
    const done = events.find((event) => event.type === 'done');
    if (done?.type !== 'done') throw new Error('No done event');
    expect(done.revealed).toBe(false);
    expect(done.bonus).toBeGreaterThan(0);
    expect(banked()?.xp).toBe(round.best.count);
  });

  it('only shows while planning, and not when already on the best', () => {
    const { round } = setup();
    round.choose(round.best.count);
    round.turnTo(round.best.rotation);
    expect(round.canReveal).toBe(false);
    const other = setup().round;
    other.strike();
    expect(other.canReveal).toBe(false);
  });

  it('shows the best after a split, free, and logs it', async () => {
    const { round, logger, banked } = setup();
    expect(round.showBest()).toBeUndefined();
    round.choose(4);
    round.turnTo(0);
    splitLog(round);
    const before = banked();
    expect(round.showBest()?.worth).toBe(round.best.worth);
    expect(banked()).toEqual(before);
    const reveals = (await logger.readAll()).filter((event) => event.type === 'splitting.reveal');
    expect(reveals).toHaveLength(1);
    expect(reveals[0]?.data).toMatchObject({ when: 'after', shown: round.best.worth });
  });

  it('logs the reveal mid-log with what was shown and what the player had', async () => {
    const { round, logger } = setup();
    const had = round.plan.worth;
    round.reveal();
    const entry = (await logger.readAll()).find((event) => event.type === 'splitting.reveal');
    expect(entry?.data).toMatchObject({
      when: 'plan',
      head: round.best.count,
      shown: round.best.worth,
      had: { worth: had },
    });
  });
});
