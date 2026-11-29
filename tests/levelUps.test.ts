import { describe, expect, it } from 'vitest';
import { Game, newGameState, revealTimes, revealsBetween } from '../src/core';
import { contentLevels, levelUpProblems, skillUnlocks } from '../src/data';
import { data, dataWith, testLogger } from './helpers';

function newGame(revealed: Record<string, number> = {}) {
  const { logger } = testLogger();
  return new Game(data, { ...newGameState(data, 0), revealed }, logger);
}

/** XP to land exactly on `level`. */
const xpAt = (level: number) =>
  new Game(data, newGameState(data, 0), testLogger().logger).xpCurve.xpForLevel(level);

describe('level-up reveal data', () => {
  it('has a reveal entry for every level where a station changes, and back', () => {
    expect(levelUpProblems(data)).toEqual([]);
    for (const [skill, levels] of contentLevels(data)) {
      expect([...skillUnlocks(data, skill).keys()]).toEqual(
        [...levels.keys()].sort((a, b) => a - b),
      );
    }
  });

  it('finds each station’s level rules', () => {
    const levels = contentLevels(data);
    expect([...(levels.get('firemaking')?.keys() ?? [])]).toEqual(
      data.firemaking.rack.sizes.map((size) => size.level).filter((level) => level > 1),
    );
    expect(levels.get('splitting')?.has(3)).toBe(true);
    expect(levels.get('fletching')?.has(5)).toBe(true);
    expect(levels.get('farming')?.has(10)).toBe(true);
    expect(levels.get('archery')?.has(10)).toBe(true);
    expect(levels.get('woodcutting')?.has(20)).toBe(true);
    // Command's workers and ballista: every 5 levels.
    expect(levels.get('command')?.get(5)).toEqual(['a worker', 'the Ballista']);
    expect(levels.has('alchemy')).toBe(false);
  });

  it('spells out repeating entries up to the max level', () => {
    const command = skillUnlocks(data, 'command');
    expect(command.get(5)).toHaveLength(2);
    expect(command.has(6)).toBe(false);
    expect(Math.max(...command.keys())).toBe(95);
  });

  it('fails loudly when a station gains a level with no reveal entry', () => {
    expect(() =>
      dataWith((raw) => {
        raw.fletching.batch.sizes.push({ arrows: 7, level: 40 });
      }),
    ).toThrow(/fletching level 40 unlocks batches of 7, but has no reveal entry/);
  });

  it('fails loudly when a reveal entry is at a level where nothing changes', () => {
    expect(() =>
      dataWith((raw) => {
        raw.levelUps.unlocks.splitting?.push({ level: 4, text: 'Nothing really' });
      }),
    ).toThrow(/splitting level 4 has a reveal entry, but nothing changes there/);
  });

  it('fails loudly when a formula rule changes its step but its entry doesn’t', () => {
    expect(() =>
      dataWith((raw) => {
        raw.workers.everyLevels = 4;
      }),
    ).toThrow(/command level 4 unlocks a worker, but has no reveal entry/);
  });

  it('fails loudly on unlocks for a skill that doesn’t exist', () => {
    expect(() =>
      dataWith((raw) => {
        raw.levelUps.unlocks.mining = [];
      }),
    ).toThrow(/Unknown skill "mining"/);
  });
});

describe('which levels to reveal after a round', () => {
  it('gives a card for each level gained that unlocks something, in order', () => {
    expect(revealsBetween(data, 'fletching', 4, 5).map((card) => card.level)).toEqual([5]);
    // A multi-level jump past two unlock levels: two cards.
    expect(revealsBetween(data, 'fletching', 4, 12).map((card) => card.level)).toEqual([5, 10]);
    // Levels with nothing to unlock: no card.
    expect(revealsBetween(data, 'fletching', 5, 9)).toEqual([]);
    expect(revealsBetween(data, 'alchemy', 1, 99)).toEqual([]);
    const [card] = revealsBetween(data, 'woodcutting', 9, 10);
    expect(card?.unlocks.map((unlock) => unlock.text)).toEqual(
      data.levelUps.unlocks.woodcutting
        ?.filter((entry) => 'level' in entry && entry.level === 10)
        .map((entry) => entry.text),
    );
  });

  it('owes the levels reached since the last reveal, and none once marked', () => {
    const game = newGame({ fletching: 4 });
    game.addXp('fletching', xpAt(12));
    expect(game.level('fletching')).toBe(12);
    expect(game.pendingReveals('fletching').map((card) => card.level)).toEqual([5, 10]);
    game.markRevealed('fletching', 12);
    expect(game.pendingReveals('fletching')).toEqual([]);
    // Marking lower never takes a reveal back.
    game.markRevealed('fletching', 3);
    expect(game.revealedLevel('fletching')).toBe(12);
  });

  it('skips levels already revealed', () => {
    const game = newGame({ fletching: 5 });
    game.addXp('fletching', xpAt(10));
    expect(game.pendingReveals('fletching').map((card) => card.level)).toEqual([10]);
  });

  it('counts a save from before the reveal as revealed up to its levels', () => {
    const { logger } = testLogger();
    const state = { ...newGameState(data, 0), skills: { ...newGameState(data, 0).skills } };
    state.skills.fletching = xpAt(12);
    const game = new Game(data, state, logger);
    expect(game.revealedLevel('fletching')).toBe(12);
    expect(game.pendingReveals('fletching')).toEqual([]);
    game.addXp('fletching', xpAt(15) - xpAt(12));
    expect(game.pendingReveals('fletching').map((card) => card.level)).toEqual([15]);
  });

  it('saves the revealed levels, and a debug level jump counts as revealed', () => {
    const game = newGame();
    game.setLevel('splitting', 20);
    expect(game.pendingReveals('splitting')).toEqual([]);
    expect(game.snapshot().revealed.splitting).toBe(20);
    game.setLevel('splitting', 4);
    game.addXp('splitting', xpAt(5) - xpAt(4));
    expect(game.pendingReveals('splitting').map((card) => card.level)).toEqual([5]);
  });
});

describe('the reveal card timing', () => {
  const feel = data.levelUps.reveal;

  it('ends the cooldown as the last unlock lands, about 2 s, never past its most', () => {
    const { cooldown } = feel;
    for (let count = 0; count <= 12; count++) {
      const times = revealTimes(feel, count);
      expect(times.drips).toHaveLength(count);
      expect(times.cooldown).toBeGreaterThanOrEqual(cooldown.least);
      expect(times.cooldown).toBeLessThanOrEqual(cooldown.most);
      const last = times.drips.at(-1);
      if (last !== undefined) {
        expect(last + feel.dripIn + feel.bump.seconds).toBeLessThanOrEqual(times.cooldown + 1e-9);
      }
    }
    // Two unlocks (Command's): the second lands just past 1.8 s.
    const two = revealTimes(feel, 2);
    expect(two.drips[1]).toBeCloseTo(feel.burst + feel.firstDrip + feel.drip);
    expect(two.cooldown).toBeCloseTo(
      feel.burst + feel.firstDrip + feel.drip + feel.dripIn + feel.bump.seconds,
    );
    expect(two.cooldown).toBeLessThanOrEqual(3);
  });

  it('packs many unlocks closer so the last still lands by the most', () => {
    const times = revealTimes(feel, 12);
    expect(times.cooldown).toBeCloseTo(feel.cooldown.most);
    expect((times.drips[1] ?? 0) - (times.drips[0] ?? 0)).toBeLessThan(feel.drip);
  });
});
