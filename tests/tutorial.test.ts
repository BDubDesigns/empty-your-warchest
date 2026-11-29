import { describe, expect, it } from 'vitest';
import type { LogEvent, Stack } from '../src/core';
import type { Clearing } from '../src/data';
import {
  afterChain,
  aimOff,
  boulderRules,
  fillText,
  generateClearing,
  hitsCabin,
  lessonAim,
  lessonText,
  resolveFall,
  treeLandsOn,
  tutorialPlan,
  WoodcuttingRound,
  type RoundEvent,
} from '../src/stations/woodcutting';
import { data, dataWith, testLogger } from './helpers';

const woodcutting = data.woodcutting;
const rules = boulderRules(woodcutting);
const feel = woodcutting.feel;
const DEG = Math.PI / 180;

/**
 * What one shot from `tree` at `angle` (radians) fells, whether it hits the cabin, and which of
 * the clearing's hand-made mushroom patches a falling tree lands on.
 */
function shot(clearing: Clearing, standing: ReadonlySet<string>, tree: string, angle: number) {
  const chain = resolveFall(clearing, standing, tree, angle, rules);
  const patches = (clearing.forage?.patches ?? [])
    .filter((patch) =>
      chain.steps.some((step) =>
        step.trunks.some((trunk) =>
          treeLandsOn(clearing, step.tree, trunk, {
            ...patch,
            radius: woodcutting.forage.patches.radius,
          }),
        ),
      ),
    )
    .map((patch) => patch.id);
  return { chain, felled: chain.steps.map((step) => step.tree), cabin: hitsCabin(chain), patches };
}

describe.each(woodcutting.tutorials.map((tutorial) => [tutorial.name, tutorial] as const))(
  '%s: its layout',
  (_name, tutorial) => {
    const { clearing } = tutorialPlan(woodcutting, tutorial.id);
    const lessonOf = new Map(
      tutorial.lessons.flatMap((lesson) => lesson.trees.map((tree) => [tree, lesson] as const)),
    );
    const patchLesson = new Map(
      tutorial.lessons.flatMap((lesson) => lesson.patches.map((patch) => [patch, lesson.id])),
    );
    /**
     * The clearing and the trees standing as each lesson starts: the earlier lessons' trees down
     * (felled with their intended shot), and their boulders where those shots left them.
     */
    const stages = (() => {
      let field = clearing;
      const standing = new Set(clearing.trees.map((tree) => tree.id));
      return tutorial.lessons.map((lesson) => {
        const stage = { lesson, field, standing: new Set(standing) };
        const { chain } = shot(field, standing, lesson.tree, lessonAim(lesson));
        for (const step of chain.steps) standing.delete(step.tree);
        field = afterChain(field, chain);
        return stage;
      });
    })();

    it.each(stages.map((stage) => [stage.lesson.id, stage] as const))(
      '%s: the lesson’s shot fells exactly its trees, and every aim within its tolerance does too',
      (_id, { lesson, field, standing }) => {
        const intended = shot(field, standing, lesson.tree, lessonAim(lesson));
        expect(new Set(intended.felled)).toEqual(new Set(lesson.trees));
        expect(intended.cabin).toBe(false);
        expect(intended.patches).toEqual(lesson.patches);
        for (let off = -lesson.tolerance; off <= lesson.tolerance; off += 0.25) {
          const near = shot(field, standing, lesson.tree, (lesson.aim + off) * DEG);
          expect(new Set(near.felled), `${String(off)}° off`).toEqual(new Set(lesson.trees));
          expect(near.cabin).toBe(false);
          expect(near.patches, `${String(off)}° off`).toEqual(lesson.patches);
        }
      },
    );

    it.each(stages.map((stage) => [stage.lesson.id, stage] as const))(
      '%s: nudged ±10°, a shot still only fells the lesson’s trees',
      (_id, { lesson, field, standing }) => {
        for (const off of [-10, 10]) {
          const nudged = shot(field, standing, lesson.tree, (lesson.aim + off) * DEG);
          for (const tree of nudged.felled) expect(lesson.trees).toContain(tree);
        }
      },
    );

    it.each(stages.map((stage) => [stage.lesson.id, stage] as const))(
      '%s: no shot from any tree, at any aim, reaches another lesson’s trees',
      (_id, { lesson, field, standing }) => {
        // Every standing tree, every half degree all the way round: whatever falls (trees, or
        // trees a boulder rolls into) belongs to the lesson of the tree that was chopped.
        const cabinLessons = new Set<string>();
        for (const tree of standing) {
          const own = lessonOf.get(tree);
          for (let step = 0; step < 720; step++) {
            const { felled, cabin, patches } = shot(field, standing, tree, step * 0.5 * DEG);
            for (const other of felled)
              expect(lessonOf.get(other)?.id, `${tree} at ${String(step / 2)}°`).toBe(own?.id);
            // A mushroom patch is only reached by the lesson it's in.
            for (const patch of patches)
              expect(patchLesson.get(patch), `${tree} at ${String(step / 2)}° on ${patch}`).toBe(
                own?.id,
              );
            if (cabin && own) cabinLessons.add(own.id);
          }
        }
        // Only one lesson's trees can reach the cabin (the cabin lesson's), if there is one.
        expect(cabinLessons.size).toBeLessThanOrEqual(1);
        if (field.cabin) {
          expect([...cabinLessons]).toEqual([tutorial.lessons.at(-1)?.id]);
        }
        expect(lesson.trees.every((tree) => standing.has(tree))).toBe(true);
      },
    );
  },
);

describe('lesson aims', () => {
  it('measures how far an aim is from the lesson’s, either way round', () => {
    const lesson = {
      id: 'l',
      text: 't',
      tree: 'a',
      aim: 350,
      tolerance: 5,
      trees: ['a'],
      patches: [],
    };
    expect(aimOff(lesson, 5 * DEG)).toBeCloseTo(15);
    expect(aimOff(lesson, -10 * DEG)).toBeCloseTo(0);
    expect(aimOff(lesson, 170 * DEG)).toBeCloseTo(180);
  });
});

describe('tutorial data', () => {
  it('rejects a lesson tree that isn’t in its clearing, or a tree in no lesson', () => {
    expect(() =>
      dataWith((raw) => {
        raw.woodcutting.tutorials[0]?.lessons[0]?.trees.push('nope');
      }),
    ).toThrow(/Unknown tree "nope"/);
    expect(() =>
      dataWith((raw) => {
        raw.woodcutting.clearings[0]?.trees.push({ id: 'z9', x: 300, y: 600, height: 90 });
      }),
    ).toThrow(/"z9" is in no lesson/);
  });

  it('rejects a tutorial with the cabin and boulders, or forked trees, before they unlock', () => {
    expect(() =>
      dataWith((raw) => {
        const hazards = raw.woodcutting.tutorials.find((entry) => entry.id === 'hazards');
        if (hazards) hazards.level = 5;
      }),
    ).toThrow(/cabin and boulders are not unlocked/);
    expect(() =>
      dataWith((raw) => {
        const forks = raw.woodcutting.tutorials.find((entry) => entry.id === 'forks');
        if (forks) forks.level = 12;
      }),
    ).toThrow(/forked trees are not unlocked/);
  });
});

/** A round of the tutorial `id`, with its events, the logs it banks and what it forages. */
function tutorialRound(id: string, seed = 3) {
  const tutorial = woodcutting.tutorials.find((entry) => entry.id === id);
  if (!tutorial) throw new Error('No such tutorial');
  const plan = tutorialPlan(woodcutting, tutorial.id);
  const { logger } = testLogger();
  // Collected as they're logged (the sink is written in the background).
  const sink = { events: [] as LogEvent[] };
  logger.onLog((event) => sink.events.push(event));
  const events: RoundEvent[] = [];
  let banked = 0;
  const drops: Stack[] = [];
  const round = new WoodcuttingRound(
    plan.clearing,
    {
      logger,
      feel: () => feel,
      chainExponent: woodcutting.chainExponent,
      bank: (batches) => {
        banked += batches;
        return batches;
      },
      onEvent: (event) => events.push(event),
      view: 'test',
      tutorial,
      tutorialRetry: woodcutting.tutorialRetry,
      ...(plan.forage && {
        forage: woodcutting.forage,
        bankDrops: (stacks: Stack[]) => drops.push(...stacks),
      }),
      stars: { par: plan.par, ...woodcutting.stars, bonus: woodcutting.starBonus },
    },
    seed,
  );
  return { round, tutorial, events, sink, banked: () => banked, drops };
}

/** Holds the axe at full pull until the marker is on the yellow, then lets go. */
function perfectChop(round: WoodcuttingRound) {
  const phase = round.phase;
  if (phase.kind !== 'chop') throw new Error(`Not chopping: ${phase.kind}`);
  round.grab();
  round.setPull(1);
  round.tick(phase.target / feel.meterSpeed);
  round.releaseAxe();
  round.tick(feel.swingSeconds);
}

/** Aims `tree` at `angle`, chops it down cleanly, and waits for whatever it sets off to settle. */
function fell(round: WoodcuttingRound, tree: string, angle: number) {
  round.touchTree(tree);
  round.aimTo(angle);
  round.tick(0.5);
  round.releaseAim();
  round.chop();
  while (round.phase.kind === 'chop') perfectChop(round);
  for (let i = 0; i < 400 && round.phase.kind === 'falling'; i++) round.tick(0.05);
}

const types = (sink: { events: LogEvent[] }) => sink.events.map((event) => event.type);

describe('a guided tutorial round', () => {
  it('only lets the lesson’s tree be picked', () => {
    const { round, sink } = tutorialRound('chains');
    round.touchTree('b1');
    expect(round.phase.kind).toBe('pick');
    expect(types(sink)).toContain('woodcutting.lessonOtherTree');
    round.touchTree('a1');
    expect(round.phase.kind).toBe('aim');
    expect(round.guide?.linedUp(0)).toBe(true);
    expect(round.guide?.linedUp(20 * DEG)).toBe(false);
  });

  it('a missed try banks nothing and stands its trees back up, as often as it takes', () => {
    const { round, events, sink, banked } = tutorialRound('chains');
    for (let attempt = 1; attempt <= 2; attempt++) {
      // Felled the wrong way: only a1 goes down.
      fell(round, 'a1', Math.PI);
      expect(round.phase.kind).toBe('retry');
      expect(round.standing.has('a1')).toBe(false);
      round.tick(woodcutting.tutorialRetry.seconds + 0.01);
      expect(round.phase.kind).toBe('pick');
      expect(round.standing.has('a1')).toBe(true);
      expect(round.guide?.lesson?.id).toBe('row');
      expect(round.guide?.tries).toBe(attempt);
    }
    expect(banked()).toBe(0);
    expect(round.logs).toBe(0);
    expect(events.filter((event) => event.type === 'missed')).toHaveLength(2);
    expect(events.filter((event) => event.type === 'reset')).toHaveLength(2);
    expect(types(sink).filter((type) => type === 'woodcutting.lessonRetry')).toHaveLength(2);
    // Then lined up, it passes and banks.
    fell(round, 'a1', 0);
    expect(round.phase.kind).toBe('pick');
    expect(banked()).toBe(9);
    expect(round.guide?.lesson?.id).toBe('angled_row');
    expect(types(sink)).toContain('woodcutting.lessonPass');
  });

  it('every lesson done ends the round with its logs banked, all 3 stars, and says so', () => {
    const { round, tutorial, events, sink, banked } = tutorialRound('chains');
    for (const lesson of tutorial.lessons) fell(round, lesson.tree, lessonAim(lesson));
    expect(round.phase.kind).toBe('cleared');
    expect(banked()).toBe(9 + 16 + 25);
    expect(round.stars).toBe(3);
    const done = events.findIndex((event) => event.type === 'tutorialDone');
    const cleared = events.findIndex((event) => event.type === 'cleared');
    expect(done).toBeGreaterThan(-1);
    expect(done).toBeLessThan(cleared);
    for (const type of [
      'woodcutting.lessonStart',
      'woodcutting.lessonTry',
      'woodcutting.lessonPass',
      'woodcutting.tutorialDone',
    ]) {
      expect(types(sink)).toContain(type);
    }
    expect(sink.events.find((event) => event.type === 'woodcutting.tutorialDone')?.data).toEqual({
      tutorial: tutorial.id,
      lessons: 3,
      tries: 3,
      xp: tutorial.xp,
    });
  });

  it('in tutorial 2 a cabin hit resets the lesson instead of ending the round', () => {
    const { round, tutorial, events } = tutorialRound('hazards');
    const [boulder, cabin] = tutorial.lessons;
    if (!boulder || !cabin) throw new Error('Two lessons');
    fell(round, boulder.tree, lessonAim(boulder));
    expect(round.guide?.lesson?.id).toBe('cabin');
    const rolledTo = round.clearing.boulders[0];
    // Toward the cabin, right behind the row's first tree.
    fell(round, cabin.tree, Math.PI);
    expect(round.phase).toMatchObject({ kind: 'retry', cabin: true });
    expect(round.crashed).toBe(false);
    expect(events.some((event) => event.type === 'lost')).toBe(false);
    round.tick(woodcutting.tutorialRetry.cabinSeconds + 0.01);
    expect(round.phase.kind).toBe('pick');
    // The boulder stays where the boulder lesson rolled it.
    expect(round.clearing.boulders[0]).toEqual(rolledTo);
    fell(round, cabin.tree, lessonAim(cabin));
    expect(round.phase.kind).toBe('cleared');
    expect(round.stars).toBe(3);
  });

  it('a missed boulder shot puts the boulder back where it was', () => {
    const { round, tutorial } = tutorialRound('hazards');
    const start = round.clearing.boulders[0];
    const lesson = tutorial.lessons[0];
    if (!lesson) throw new Error('No lesson');
    // A shot that sets the boulder rolling, but not through the whole row.
    const all = new Set(round.clearing.trees.map((tree) => tree.id));
    const angle = Array.from({ length: 360 }, (_, step) => step * DEG).find((at) => {
      const { chain, felled } = shot(round.clearing, all, lesson.tree, at);
      return chain.rolls.length > 0 && !lesson.trees.every((tree) => felled.includes(tree));
    });
    if (angle === undefined) throw new Error('No shot rolls the boulder past the row');
    fell(round, lesson.tree, angle);
    expect(round.phase.kind).toBe('retry');
    expect(round.clearing.boulders[0]).not.toEqual(start);
    round.tick(woodcutting.tutorialRetry.seconds + 0.01);
    expect(round.clearing.boulders[0]).toEqual(start);
  });
});

describe('the moss and mushrooms tutorial', () => {
  it('forages exactly what it lays out: the row’s moss, then the red caps', () => {
    const { round, tutorial, drops, banked } = tutorialRound('forage');
    expect([...round.forage.trees.keys()].sort()).toEqual(['f1', 'f2', 'f3', 'm1']);
    expect(round.forage.patches.map((patch) => patch.id)).toEqual(['p1']);
    const [moss, mushrooms] = tutorial.lessons;
    if (!moss || !mushrooms) throw new Error('Two lessons');
    fell(round, moss.tree, lessonAim(moss));
    expect(drops).toEqual([{ item: 'moss', count: 5 }]);
    fell(round, mushrooms.tree, lessonAim(mushrooms));
    expect(round.phase.kind).toBe('cleared');
    // The mushroom tree's 1 red cap and the patch's 3.
    expect(round.drops).toEqual([
      { item: 'moss', count: 5 },
      { item: 'red_cap', count: 1 + woodcutting.forage.patches.yield },
    ]);
    expect(banked()).toBe(9 + 4);
  });

  it('a mushroom shot that misses the patch goes again, and forages nothing', () => {
    const { round, tutorial, drops, sink } = tutorialRound('forage');
    const [moss, mushrooms] = tutorial.lessons;
    if (!moss || !mushrooms) throw new Error('Two lessons');
    fell(round, moss.tree, lessonAim(moss));
    // Down the screen, away from the patch: nothing lands on it.
    fell(round, mushrooms.tree, Math.PI / 2);
    expect(round.phase).toMatchObject({ kind: 'retry' });
    const retry = sink.events.filter((event) => event.type === 'woodcutting.lessonRetry').at(-1);
    expect(retry?.data).toMatchObject({ lesson: 'mushrooms', missedPatches: ['p1'] });
    expect(drops).toEqual([{ item: 'moss', count: 5 }]);
    round.tick(woodcutting.tutorialRetry.seconds + 0.01);
    expect(round.hasForaged('tree:m1')).toBe(false);
    fell(round, mushrooms.tree, lessonAim(mushrooms));
    expect(round.phase.kind).toBe('cleared');
  });
});

describe('foraging by level', () => {
  const forageLevel = woodcutting.unlocks.find((unlock) => unlock.forage)?.level ?? 1;

  it('random clearings forage nothing below its unlock, and do from it', () => {
    for (let seed = 1; seed <= 6; seed++) {
      expect(generateClearing(woodcutting, seed, forageLevel - 1).forage).toBe(false);
      expect(generateClearing(woodcutting, seed, forageLevel).forage).toBe(true);
    }
  });

  it('tutorials forage only what their clearing lays out', () => {
    expect(tutorialPlan(woodcutting, 'chains').forage).toBe(false);
    expect(tutorialPlan(woodcutting, 'hazards').forage).toBe(false);
    expect(tutorialPlan(woodcutting, 'forage').forage).toBe(true);
  });

  it('rejects a forage tutorial before foraging unlocks, or an unknown patch', () => {
    expect(() =>
      dataWith((raw) => {
        const forage = raw.woodcutting.tutorials.find((entry) => entry.id === 'forage');
        if (forage) forage.level = 2;
      }),
    ).toThrow(/moss and mushrooms are not unlocked/);
    expect(() =>
      dataWith((raw) => {
        raw.woodcutting.tutorials
          .find((entry) => entry.id === 'forage')
          ?.lessons[1]?.patches?.push('nope');
      }),
    ).toThrow(/Unknown patch "nope"/);
  });
});

describe('lesson text', () => {
  const forage = woodcutting.tutorials.find((entry) => entry.id === 'forage');
  const [moss, mushrooms] = forage?.lessons ?? [];
  if (!moss || !mushrooms) throw new Error('Two forage lessons');

  it('says how much moss and how many red caps, from the forage rules', () => {
    expect(lessonText(moss, woodcutting.forage, data.items)).toBe(
      'Each mossy tree drops 1\u2060–\u20602 moss for brewing: fell the row',
    );
    expect(lessonText(mushrooms, woodcutting.forage, data.items)).toBe(
      'A mushroom tree drops 1 red cap and a patch yields 3: land a tree on it',
    );
  });

  it('follows a retune', () => {
    const rules = structuredClone(woodcutting.forage);
    rules.mushroomTrees.count = { min: 2, max: 2 };
    rules.patches.yield = 5;
    expect(lessonText(mushrooms, rules, data.items)).toBe(
      'A mushroom tree drops 2 red caps and a patch yields 5: land a tree on it',
    );
  });

  it('fills in a tutorial’s own lines, leaving unknown keys as they are', () => {
    const words = woodcutting.tutorialText;
    expect(fillText(words.lesson, { n: '2', count: '3' })).toBe('Tutorial · Lesson 2 of 3');
    expect(fillText(words.reward, { xp: '50' })).toBe('Lessons learned: +50 XP');
    expect(fillText('{n} of {count}', { n: '1' })).toBe('1 of {count}');
  });

  it('rejects an unknown placeholder', () => {
    expect(() =>
      dataWith((raw) => {
        const lesson = raw.woodcutting.tutorials[0]?.lessons[0];
        if (lesson) lesson.text = 'Drop {nope}';
      }),
    ).toThrow(/Unknown placeholder "\{nope\}"/);
  });
});
