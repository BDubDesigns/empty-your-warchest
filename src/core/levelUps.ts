import { skillUnlocks, type GameData, type LevelRevealFeel, type LevelUnlock } from '../data';

/** One card of the level-up reveal: a level reached and what it unlocks. */
export interface RevealCard {
  skill: string;
  level: number;
  unlocks: LevelUnlock[];
}

/**
 * The reveal cards for going from level `from` up to `to` in `skill`: one for each level past
 * `from`, up to and including `to`, that unlocks something, in level order. Levels with nothing
 * to unlock get no card (the level bar's flash is enough for those).
 */
export function revealsBetween(
  data: Pick<GameData, 'levelUps' | 'tuning'>,
  skill: string,
  from: number,
  to: number,
): RevealCard[] {
  const cards: RevealCard[] = [];
  for (const [level, unlocks] of skillUnlocks(data, skill)) {
    if (level > from && level <= to) cards.push({ skill, level, unlocks });
  }
  return cards;
}

/** The unlocks reached going from level `from` up to `to`, all levels' together. */
export function unlocksBetween(
  data: Pick<GameData, 'levelUps' | 'tuning'>,
  skill: string,
  from: number,
  to: number,
): LevelUnlock[] {
  return revealsBetween(data, skill, from, to).flatMap((card) => card.unlocks);
}

/** When a reveal card's unlocks drip in and when its cooldown ends (seconds from its showing). */
export interface RevealTimes {
  drips: number[];
  cooldown: number;
}

/**
 * A card's timing for `count` unlocks: the first drips in after the burst and `firstDrip`, the
 * rest `drip` apart, closer if the last would land past `cooldown.most`. The cooldown ends as the
 * last one has landed (`dripIn` after it starts, then its `bump`), held between `cooldown.least`
 * and `cooldown.most`.
 */
export function revealTimes(
  feel: Pick<LevelRevealFeel, 'burst' | 'firstDrip' | 'drip' | 'dripIn' | 'bump' | 'cooldown'>,
  count: number,
): RevealTimes {
  const first = feel.burst + feel.firstDrip;
  const lands = feel.dripIn + feel.bump.seconds;
  const room = feel.cooldown.most - lands - first;
  const gap = count > 1 ? Math.max(Math.min(feel.drip, room / (count - 1)), 0) : feel.drip;
  const drips = Array.from({ length: count }, (_, index) => first + index * gap);
  const landed = (drips.at(-1) ?? first) + lands;
  const cooldown = Math.min(Math.max(landed, feel.cooldown.least), feel.cooldown.most);
  return { drips, cooldown };
}
