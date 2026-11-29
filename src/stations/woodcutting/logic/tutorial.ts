import type { EventLogger } from '../../../core';
import {
  lessonPlaceholders,
  type TutorialLesson,
  type WoodcuttingForage,
  type WoodcuttingTutorial,
} from '../../../data';

const DEG = Math.PI / 180;

/** What a finished try comes to: the lesson's trees all went down, or it goes again. */
export type LessonVerdict = 'pass' | 'retry';

/** A lesson's aim in radians (clearing angles: 0 right, π/2 down the screen). */
export function lessonAim(lesson: TutorialLesson): number {
  return lesson.aim * DEG;
}

/**
 * A lesson's line, with its forage amounts filled in from the rules, so a retune updates it:
 * `{moss}` is what a mossy tree drops ("1–2 moss"), `{redCaps}` what a mushroom tree drops ("1 red
 * cap"), and `{patch}` how many red caps a patch gives ("3"). `items` names the items.
 */
export function lessonText(
  lesson: TutorialLesson,
  forage: WoodcuttingForage,
  items: readonly { id: string; name: string }[],
): string {
  const amount = (count: { min: number; max: number }, item: string) => {
    const name = (items.find((entry) => entry.id === item)?.name ?? item).toLowerCase();
    const plural = count.max === 1 ? name : name.endsWith('s') ? name : `${name}s`;
    // Word joiners keep a range like "1–2" on one line (a line can break after an en dash).
    const range =
      count.min === count.max
        ? String(count.min)
        : `${String(count.min)}\u2060–\u2060${String(count.max)}`;
    return `${range} ${plural}`;
  };
  const values: Record<(typeof lessonPlaceholders)[number], string> = {
    moss: amount(forage.mossyTrees.count, forage.mossyTrees.item),
    redCaps: amount(forage.mushroomTrees.count, forage.mushroomTrees.item),
    patch: String(forage.patches.yield),
  };
  return lesson.text.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in values ? values[key as keyof typeof values] : whole,
  );
}

/**
 * One of a tutorial's own lines (its `tutorialText`) with its `{key}`s filled in: e.g. the lesson
 * line's `{n}` and `{count}`. A key with no value stays as it is.
 */
export function fillText(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/** How far an aim (radians) is from the lesson's, in degrees, 0–180. */
export function aimOff(lesson: TutorialLesson, angle: number): number {
  const off = ((((angle / DEG - lesson.aim) % 360) + 540) % 360) - 180;
  return Math.abs(off);
}

/**
 * A guided tutorial's lessons, one after another: which tree to touch, the aim to line up, and
 * whether a finished try did it. A try passes when every one of the lesson's trees went down (more
 * is fine), unless it hit the cabin; otherwise the lesson goes again, as often as it takes. No
 * rendering: the round asks it, and the view draws what it says.
 */
export class TutorialGuide {
  readonly tutorial: WoodcuttingTutorial;
  readonly #logger: EventLogger;
  #index = 0;
  /** Tries at the current lesson, and at every lesson so far. */
  #tries = 0;
  #allTries = 0;

  constructor(tutorial: WoodcuttingTutorial, logger: EventLogger) {
    this.tutorial = tutorial;
    this.#logger = logger;
    this.#startLesson();
  }

  /** The lesson on now; undefined once they're all done. */
  get lesson(): TutorialLesson | undefined {
    return this.tutorial.lessons[this.#index];
  }

  /** Which lesson is on (0-based), and how many there are. */
  get index(): number {
    return this.#index;
  }

  get finished(): boolean {
    return this.#index >= this.tutorial.lessons.length;
  }

  /** Tries at the lesson on now (the one being taken counts once it's chopped). */
  get tries(): number {
    return this.#tries;
  }

  /** Only the lesson's tree can be picked. */
  canPick(tree: string): boolean {
    return this.lesson?.tree === tree;
  }

  /** Whether an aim (radians) is close enough to the lesson's for the guide to say it's lined up. */
  linedUp(angle: number): boolean {
    const lesson = this.lesson;
    return lesson !== undefined && aimOff(lesson, angle) <= lesson.tolerance;
  }

  /** A try starts: the aim is set and the chopping begins. */
  tryAt(tree: string, angle: number): void {
    const lesson = this.lesson;
    if (!lesson) return;
    this.#tries += 1;
    this.#allTries += 1;
    this.#log('woodcutting.lessonTry', {
      lesson: lesson.id,
      try: this.#tries,
      tree,
      aimOff: Math.round(aimOff(lesson, angle) * 10) / 10,
      linedUp: this.linedUp(angle),
    });
  }

  /**
   * A try is down: `felled` is every tree it knocked over, `cabin` whether it hit the cabin, and
   * `patches` the mushroom patches it landed on. Passing moves on to the next lesson (or finishes
   * the tutorial).
   */
  judge(felled: readonly string[], cabin: boolean, patches: readonly string[] = []): LessonVerdict {
    const lesson = this.lesson;
    if (!lesson) return 'pass';
    const down = new Set(felled);
    const missing = lesson.trees.filter((tree) => !down.has(tree));
    const missed = lesson.patches.filter((patch) => !patches.includes(patch));
    if (cabin || missing.length > 0 || missed.length > 0) {
      this.#log('woodcutting.lessonRetry', {
        lesson: lesson.id,
        try: this.#tries,
        felled,
        missing,
        cabin,
        ...(lesson.patches.length > 0 && { patches, missedPatches: missed }),
      });
      return 'retry';
    }
    this.#log('woodcutting.lessonPass', {
      lesson: lesson.id,
      tries: this.#tries,
      felled,
      extra: felled.filter((tree) => !lesson.trees.includes(tree)),
    });
    this.#index += 1;
    this.#tries = 0;
    if (this.finished) {
      this.#log('woodcutting.tutorialDone', {
        tutorial: this.tutorial.id,
        lessons: this.tutorial.lessons.length,
        tries: this.#allTries,
        xp: this.tutorial.xp,
      });
    } else {
      this.#startLesson();
    }
    return 'pass';
  }

  #startLesson(): void {
    const lesson = this.lesson;
    if (!lesson) return;
    this.#log('woodcutting.lessonStart', {
      tutorial: this.tutorial.id,
      lesson: lesson.id,
      index: this.#index,
      of: this.tutorial.lessons.length,
    });
  }

  #log(type: string, data: Record<string, unknown>): void {
    this.#logger.log(type, data);
  }
}
