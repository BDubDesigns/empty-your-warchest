import type { GameData } from './schema';

/** One thing a level unlocks, as the reveal shows it. */
export interface LevelUnlock {
  text: string;
  icon?: string;
}

/**
 * What a skill's levels unlock, from levelUps.ts: each level with unlocks (repeating entries
 * spelled out up to the max level), in level order, each level's unlocks in data order.
 */
export function skillUnlocks(
  data: Pick<GameData, 'levelUps' | 'tuning'>,
  skill: string,
): Map<number, LevelUnlock[]> {
  const byLevel = new Map<number, LevelUnlock[]>();
  const maxLevel = data.tuning.xpCurve.maxLevel;
  for (const entry of data.levelUps.unlocks[skill] ?? []) {
    const unlock: LevelUnlock = {
      text: entry.text,
      ...(entry.icon !== undefined && { icon: entry.icon }),
    };
    const levels =
      'level' in entry
        ? [entry.level]
        : Array.from(
            { length: Math.floor(maxLevel / entry.every) },
            (_, i) => (i + 1) * entry.every,
          );
    for (const level of levels) byLevel.set(level, [...(byLevel.get(level) ?? []), unlock]);
  }
  return new Map([...byLevel].sort(([a], [b]) => a - b));
}

/**
 * Every level where a station's content changes, by skill: woodcutting's unlocks, the splitting
 * heads, the fire pit's racks, the bird hunt's flocks, the fletcher's batch sizes, the farm's
 * plots, seeds a hole and crops, and Command's workers and ballista volley. Each level says what changes there,
 * for the startup check's messages. Level 1 is where everything starts, so it's never one.
 * Smooth scaling (the siege's rolls growing with Command level) isn't an unlock.
 */
export function contentLevels(data: GameData): Map<string, Map<number, string[]>> {
  const found = new Map<string, Map<number, string[]>>();
  const add = (skill: string | undefined, level: number, what: string) => {
    if (skill === undefined || level <= 1 || level > data.tuning.xpCurve.maxLevel) return;
    const levels = found.get(skill) ?? new Map<number, string[]>();
    levels.set(level, [...(levels.get(level) ?? []), what]);
    found.set(skill, levels);
  };
  // A skill by the station a recipe's made at, or by the station running a mechanic. Undefined
  // when the reference is broken: the reference checks report that.
  const recipeSkill = (recipeId: string) => {
    const recipe = data.recipes.find((entry) => entry.id === recipeId);
    return data.stations.find((station) => station.id === recipe?.station)?.skill;
  };
  const mechanicSkill = (mechanic: string) =>
    data.stations.find((station) => station.mechanic === mechanic)?.skill;

  const woodcutting = recipeSkill(data.woodcutting.recipe);
  for (const unlock of data.woodcutting.unlocks)
    add(woodcutting, unlock.level, 'woodcutting.unlocks');
  const splitting = recipeSkill(data.splitting.recipe);
  for (const cutter of data.splitting.cutters) {
    add(splitting, cutter.level, `the ${String(cutter.count)}-way head`);
  }
  const firemaking = recipeSkill(data.firemaking.recipe);
  for (const size of data.firemaking.rack.sizes) {
    add(firemaking, size.level, `the ${String(size.spots)}-spot rack`);
  }
  const fletching = recipeSkill(data.fletching.recipe);
  for (const size of data.fletching.batch.sizes) {
    add(fletching, size.level, `batches of ${String(size.arrows)}`);
  }
  const archery = mechanicSkill('archery');
  for (const flock of data.archery.flocks) add(archery, flock.level, 'archery.flocks');
  const farming = mechanicSkill('farming');
  for (const plots of data.farming.plots) add(farming, plots.level, `${String(plots.count)} plots`);
  for (const hole of data.farming.seedsPerHole) {
    add(farming, hole.level, `${String(hole.count)} seeds a hole`);
  }
  for (const crop of data.farming.crops) add(farming, crop.level, `the ${crop.name} crop`);
  // Formulas: one more every `everyLevels` levels.
  const every = (skill: string, step: number, what: string) => {
    for (let level = step; level <= data.tuning.xpCurve.maxLevel; level += step) {
      add(skill, level, what);
    }
  };
  every(data.workers.skill, data.workers.everyLevels, 'a worker');
  for (const weapon of data.siege.weapons) {
    if (weapon.aimed.add > 0) every(weapon.skill, weapon.aimed.everyLevels, `the ${weapon.name}`);
  }
  return found;
}

/**
 * The startup check between the stations' level rules and the reveal's unlock list: every level
 * where a station's content changes has a reveal entry, and every reveal entry is at a level
 * where something changes, so the two can't drift apart. Unlocks are for real skills only.
 */
export function levelUpProblems(data: GameData): { path: (string | number)[]; message: string }[] {
  const problems: { path: (string | number)[]; message: string }[] = [];
  const skills = new Set(data.skills.map((skill) => skill.id));
  const changes = contentLevels(data);
  for (const skill of Object.keys(data.levelUps.unlocks)) {
    if (!skills.has(skill)) {
      problems.push({ path: ['levelUps', 'unlocks', skill], message: `Unknown skill "${skill}"` });
    }
  }
  for (const skill of skills) {
    const changed = changes.get(skill) ?? new Map<number, string[]>();
    const revealed = skillUnlocks(data, skill);
    for (const [level, what] of changed) {
      if (!revealed.has(level)) {
        problems.push({
          path: ['levelUps', 'unlocks', skill],
          message: `${skill} level ${String(level)} unlocks ${what.join(', ')}, but has no reveal entry`,
        });
      }
    }
    for (const level of revealed.keys()) {
      if (!changed.has(level)) {
        problems.push({
          path: ['levelUps', 'unlocks', skill],
          message: `${skill} level ${String(level)} has a reveal entry, but nothing changes there`,
        });
      }
    }
  }
  for (const [skill, entries] of Object.entries(data.levelUps.unlocks)) {
    entries.forEach((entry, index) => {
      if ('level' in entry && entry.level > data.tuning.xpCurve.maxLevel) {
        problems.push({
          path: ['levelUps', 'unlocks', skill, index, 'level'],
          message: `Level ${String(entry.level)} is past the max level`,
        });
      }
    });
  }
  const { sparkleReach } = data.levelUps.reveal;
  if (sparkleReach.min > sparkleReach.max) {
    problems.push({
      path: ['levelUps', 'reveal', 'sparkleReach'],
      message: 'min must not be more than max',
    });
  }
  return problems;
}
