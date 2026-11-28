/** A full-viewport screen the app shell can switch to. */
export interface Screen {
  /** Runs once, before the first `enter`. May lazy-load the screen's code. */
  mount(): Promise<void>;
  /** Show the screen and resume its loop. */
  enter(): void;
  /** Pause the screen's loop and hide it. The screen stays alive for the next `enter`. */
  leave(): void;
  /** The view's `leaveCost`, once it's built. */
  leaveCost?(): string | undefined;
  /**
   * Freezes (or unfreezes) the screen while a card is over it: its round, physics, timers and
   * tweens stop, and it ignores input. The work clock isn't the screen's, so it keeps running.
   */
  pause?(paused: boolean): void;
}

/** The running part of a screen: a Phaser game or a three.js renderer. */
export interface ScreenView {
  start(): void;
  stop(): void;
  /**
   * What leaving now would lose, as a sentence for the "Leave this round?" card; `undefined`
   * when nothing (no round, or its summary showing), and Back to camp leaves at once.
   */
  leaveCost?(): string | undefined;
  /**
   * Freezes (or unfreezes) the view while the leave card is over it: the round clock, physics,
   * timers and tweens stand still, its sounds go quiet and it ignores input. A view that is
   * started again is never left paused.
   */
  pause?(paused: boolean): void;
}

/** A screen whose view loads on first use, and can warm that load ahead of time. */
export interface LazyScreen extends Screen {
  /**
   * Downloads the screen's code and assets without creating its view (no renderer yet), so a
   * later `mount` finds them ready.
   */
  preload(): Promise<void>;
}

/**
 * Wraps a view that is loaded on first use, so each renderer's code is only
 * downloaded when its screen is first opened (or preloaded).
 */
export function lazyScreen(
  element: HTMLElement,
  load: () => Promise<ScreenView>,
  preload: () => Promise<void> = () => Promise.resolve(),
): LazyScreen {
  let view: ScreenView | undefined;
  return {
    preload,
    async mount() {
      // The view is created while visible so it can measure its container.
      element.hidden = false;
      view = await load();
    },
    enter() {
      element.hidden = false;
      element.removeAttribute('data-paused');
      view?.start();
    },
    leave() {
      view?.stop();
      element.hidden = true;
    },
    leaveCost() {
      return view?.leaveCost?.();
    },
    pause(paused) {
      // The attribute lets the CSS stop the screen taking touches while the card is over it.
      element.toggleAttribute('data-paused', paused);
      view?.pause?.(paused);
    },
  };
}
