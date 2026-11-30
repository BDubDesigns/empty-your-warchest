import { describe, expect, it } from 'vitest';
import {
  Game,
  MemoryStore,
  StationHints,
  hintSettingChoice,
  hintTucked,
  newGameState,
  type LogEvent,
} from '../src/core';
import { data, dataWith, testLogger } from './helpers';

function setup(source = data) {
  const { logger } = testLogger();
  const events: LogEvent[] = [];
  logger.onLog((event) => events.push(event));
  const game = new Game(source, newGameState(source, 0), logger);
  const setting = hintSettingChoice(new MemoryStore());
  const hints = new StationHints(game, setting, logger);
  const logged = (type: string) => events.filter((event) => event.type === type);
  return { game, setting, hints, logged };
}

describe('hints that fade', () => {
  it('fades after the rounds in data, which defaults to a guess of 3', () => {
    expect(data.hints.fadeAfterRounds).toBe(3);
  });

  it('shows a how-to hint in full for the first rounds, then tucks it on Fade', () => {
    expect([0, 1, 2, 3, 4].map((rounds) => hintTucked('fade', rounds, 3))).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
  });

  it('On always shows it and Off always tucks it, whatever the count', () => {
    for (const rounds of [0, 2, 3, 50]) {
      expect(hintTucked('on', rounds, 3)).toBe(false);
      expect(hintTucked('off', rounds, 3)).toBe(true);
    }
  });

  it('counts rounds per station, saved with the game', () => {
    const { game, hints } = setup();
    expect(hints.startRound('firemaking')).toBe(0);
    expect(hints.startRound('firemaking')).toBe(1);
    expect(hints.startRound('brewing')).toBe(0);
    expect(game.hintRounds('firemaking')).toBe(2);
    expect(hints.rounds('firemaking')).toBe(2);
    expect(game.snapshot().hintRounds).toEqual({ firemaking: 2, brewing: 1 });
    const reloaded = new Game(data, game.snapshot(), testLogger().logger);
    expect(reloaded.hintRounds('firemaking')).toBe(2);
    expect(reloaded.hintRounds('siege')).toBe(0);
  });

  it('a counted round is a change, so it gets saved', () => {
    const { game, hints } = setup();
    let changes = 0;
    game.onChange(() => changes++);
    hints.startRound('siege');
    expect(changes).toBe(1);
  });

  it('tucks from the fourth round at a station, and logs hint.fade once, then', () => {
    const { hints, logged } = setup();
    const tucked = [1, 2, 3, 4, 5].map(() => hints.tucked(hints.startRound('archery')));
    expect(tucked).toEqual([false, false, false, true, true]);
    expect(logged('hint.fade').map((event) => event.data)).toEqual([
      { station: 'archery', rounds: 3 },
    ]);
  });

  it('follows the setting live, and logs a change to it', () => {
    const { hints, setting, logged } = setup();
    const rounds = hints.startRound('farming');
    expect(hints.tucked(rounds)).toBe(false);
    setting.set('off');
    expect(hints.tucked(rounds)).toBe(true);
    setting.set('on');
    expect(hints.tucked(10)).toBe(false);
    expect(logged('hint.setting').map((event) => event.data)).toEqual([
      { value: 'off' },
      { value: 'on' },
    ]);
  });

  it('does not log a fade with the setting On or Off', () => {
    const { hints, setting, logged } = setup();
    setting.set('on');
    for (let round = 0; round < 5; round++) hints.startRound('splitting');
    expect(logged('hint.fade')).toEqual([]);
  });

  it('logs the ? taps and how a hint was tucked', () => {
    const { hints, logged } = setup();
    hints.shown('woodcutting3d', 4);
    hints.hidden('woodcutting3d', 4, 'close');
    hints.hidden('woodcutting3d', 4, 'tap');
    expect(logged('hint.show').map((event) => event.data)).toEqual([
      { station: 'woodcutting3d', rounds: 4 },
    ]);
    expect(logged('hint.hide').map((event) => event.data)).toEqual([
      { station: 'woodcutting3d', rounds: 4, source: 'close' },
      { station: 'woodcutting3d', rounds: 4, source: 'tap' },
    ]);
  });

  it('Fade is the default, and the pick is kept on the phone', () => {
    const store = new MemoryStore();
    expect(hintSettingChoice(store).value).toBe('fade');
    hintSettingChoice(store).set('off');
    expect(hintSettingChoice(store).value).toBe('off');
  });

  it('reads the round count from data, where 0 tucks from the first round', () => {
    const { hints } = setup(
      dataWith((raw) => {
        raw.hints.fadeAfterRounds = 0;
      }),
    );
    expect(hints.tucked(hints.startRound('brewing'))).toBe(true);
  });

  it('rejects a round count that is not a whole number of rounds', () => {
    expect(() =>
      dataWith((raw) => {
        raw.hints.fadeAfterRounds = 1.5;
      }),
    ).toThrow();
  });
});
