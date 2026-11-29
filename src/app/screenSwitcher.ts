import type { Screen, Wake } from './screen';

/** What the switcher tells the shell, and how long it waits for a screen to draw. */
export interface SwitcherOptions<Id extends string> {
  onChange?: (id: Id) => void;
  /** The longest a screen shown again may take to draw before it's shown anyway (ms). */
  wakeTimeoutMs?: number;
  /** A screen shown again has drawn (or the wait timed out): for the log. */
  onWake?: (id: Id, wake: Wake) => void;
}

/**
 * Shows one screen at a time. Switches run in order, so rapid taps can't
 * leave two screens visible or skip a mount.
 */
export class ScreenSwitcher<Id extends string> {
  readonly #screens: Readonly<Record<Id, Screen>>;
  readonly #options: SwitcherOptions<Id>;
  readonly #mounted = new Set<Id>();
  #current: Id | undefined;
  #queue: Promise<void> = Promise.resolve();

  constructor(screens: Readonly<Record<Id, Screen>>, options: SwitcherOptions<Id> = {}) {
    this.#screens = screens;
    this.#options = options;
  }

  get current(): Id | undefined {
    return this.#current;
  }

  /** Whether the screen has been shown before (so showing it again needs no loading). */
  isMounted(id: Id): boolean {
    return this.#mounted.has(id);
  }

  show(id: Id): Promise<void> {
    const next = this.#queue.then(() => this.#switchTo(id));
    // A failed switch must not block later ones; the caller still sees the error.
    this.#queue = next.catch(() => undefined);
    return next;
  }

  /**
   * Pauses and hides the screen on show while `run` runs (a tool over everything, like the stress
   * test), then shows it again. Switches asked for meanwhile wait until it's done.
   */
  aside(run: () => Promise<void>): Promise<void> {
    const next = this.#queue.then(async () => {
      const current = this.#current;
      if (current !== undefined) this.#screens[current].leave();
      try {
        await run();
      } finally {
        if (current !== undefined) {
          this.#screens[current].enter();
          await this.#wake(current);
        }
      }
    });
    this.#queue = next.catch(() => undefined);
    return next;
  }

  async #switchTo(id: Id): Promise<void> {
    if (id === this.#current) return;
    const next = this.#screens[id];
    if (!this.#mounted.has(id)) {
      await next.mount();
      this.#mounted.add(id);
    }
    // Leave the old screen only once the new one is ready and has drawn, so nothing goes blank
    // while loading, or while a 3D screen gets its WebGL context back and uploads its scene again
    // (a blank canvas showed white on the phone for half a second). The two change places in the
    // same frame.
    next.enter();
    await this.#wake(id);
    if (this.#current !== undefined) this.#screens[this.#current].leave();
    this.#current = id;
    this.#options.onChange?.(id);
  }

  /** Waits for a screen just entered to draw, and logs how long that took. */
  async #wake(id: Id): Promise<void> {
    const screen = this.#screens[id];
    if (!screen.wake) return;
    const wake = await screen.wake(this.#options.wakeTimeoutMs ?? 0);
    this.#options.onWake?.(id, wake);
  }
}
