import type { Game } from './game';
import { LiveChoice, type Choice } from './liveChoice';
import type { EventLogger } from './logger';
import type { KeyValueStore } from './storage';

/**
 * Settings → Hints: 'fade' (the default) shows a station's how-to hint in full for its first few
 * rounds (data.hints.fadeAfterRounds), then tucks it behind a small ?; 'on' always shows it in
 * full; 'off' always tucks it behind the ?. Lessons, warnings and status lines show either way.
 */
export type HintSetting = 'fade' | 'on' | 'off';

/** How a shown hint was tucked by hand: its × (`close`), or a tap anywhere on it (`tap`). */
export type HintHideSource = 'close' | 'tap';

/** The Hints setting, kept on this phone. */
export function hintSettingChoice(store: KeyValueStore): LiveChoice<HintSetting> {
  return new LiveChoice<HintSetting>(
    'warchest.hints',
    'Hints',
    [
      { value: 'fade', label: 'Fade' },
      { value: 'on', label: 'On' },
      { value: 'off', label: 'Off' },
    ],
    'fade',
    store,
  );
}

/** Whether a station's how-to hint starts behind the ?, after `roundsBefore` rounds there. */
export function hintTucked(setting: HintSetting, roundsBefore: number, fadeAfter: number): boolean {
  if (setting === 'on') return false;
  if (setting === 'off') return true;
  return roundsBefore >= fadeAfter;
}

/**
 * Hints that fade, for every station: counts each station's rounds (saved with the game), says
 * whether its how-to hint starts tucked, and logs the hint's fade, the ? taps and the setting.
 * A station is known by its hint key: its mechanic's id (e.g. 'firemaking').
 */
export class StationHints {
  readonly setting: Choice<HintSetting>;
  readonly #game: Game;
  readonly #logger: EventLogger;

  constructor(game: Game, setting: Choice<HintSetting>, logger: EventLogger) {
    this.#game = game;
    this.setting = setting;
    this.#logger = logger;
    setting.onChange((value) => {
      logger.log('hint.setting', { value });
    });
  }

  /**
   * A round starts at the station `key`: counts it and returns how many it had before. The first
   * round its hint starts tucked (on Fade), it logs `hint.fade`.
   */
  startRound(key: string): number {
    const before = this.#game.countHintRound(key);
    const fadeAfter = this.#game.data.hints.fadeAfterRounds;
    if (this.setting.value === 'fade' && before === fadeAfter) {
      this.#logger.log('hint.fade', { station: key, rounds: before });
    }
    return before;
  }

  /** Rounds started so far at the station `key`. */
  rounds(key: string): number {
    return this.#game.hintRounds(key);
  }

  /** Whether the how-to hint is behind the ? on a round with `roundsBefore` rounds before it. */
  tucked(roundsBefore: number): boolean {
    return hintTucked(this.setting.value, roundsBefore, this.#game.data.hints.fadeAfterRounds);
  }

  /** The player tapped the ?: the hint came back for the round. */
  shown(key: string, rounds: number): void {
    this.#logger.log('hint.show', { station: key, rounds });
  }

  /** The player tucked the hint by hand: with its × (`close`), or a tap on it (`tap`). */
  hidden(key: string, rounds: number, source: HintHideSource): void {
    this.#logger.log('hint.hide', { station: key, rounds, source });
  }
}
