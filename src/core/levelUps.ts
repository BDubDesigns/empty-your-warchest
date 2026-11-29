import { skillUnlocks, type GameData, type LevelUnlock } from '../data';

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
