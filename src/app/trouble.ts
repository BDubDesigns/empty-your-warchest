import type { EventLogger } from '../core';

// What would otherwise fail silently on a phone, logged through the shared logger: uncaught errors,
// promises that failed with nobody to catch them, files (images, models, sounds) that didn't load,
// and WebGL contexts the browser took away or gave back. And the screens' side of the contexts:
// each 3D screen gives its context back while it's hidden, because phones allow only a few live
// ones (Android Chrome about 8) and take the oldest, the camp's, when there are too many.

/** Marks a canvas whose context the game gave back itself, so its loss isn't logged as trouble. */
const RELEASED = 'data-released';

/** The screen on show, for a log entry. */
function screenNow(): string {
  return document.body.dataset.screen ?? 'none';
}

/** Where a canvas sits, to tell the screens' canvases apart in a log entry. */
function canvasName(canvas: HTMLCanvasElement): string {
  const screen = canvas.closest('[id^="screen-"]');
  return [screen?.id, canvas.className].filter(Boolean).join(' ') || 'canvas';
}

function described(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) return { message: error.message, stack: error.stack ?? '' };
  return { message: String(error), stack: '' };
}

/** Every live WebGL context the game has made, so a log entry can say how many there are. */
const contexts = new Set<WebGLRenderingContext | WebGL2RenderingContext>();

/** How many of the game's WebGL contexts are live (on the page and not lost). */
export function liveContexts(): number {
  let live = 0;
  for (const gl of contexts) {
    const canvas = gl.canvas;
    if (!(canvas instanceof HTMLCanvasElement) || !canvas.isConnected) contexts.delete(gl);
    else if (!gl.isContextLost()) live++;
  }
  return live;
}

/** Starts logging the trouble above. Call once, as soon as the logger is open. */
export function watchForTrouble(logger: EventLogger): void {
  window.addEventListener(
    'error',
    (event: Event) => {
      if (event instanceof ErrorEvent) {
        const error = event.error as unknown;
        logger.log('app.error', {
          message: event.message,
          stack: error instanceof Error ? (error.stack ?? '') : '',
          source: `${event.filename}:${String(event.lineno)}:${String(event.colno)}`,
          screen: screenNow(),
        });
        return;
      }
      // A file that didn't load: the error is on its element, caught here on the way down.
      const target = event.target;
      if (target instanceof HTMLElement) {
        logger.log('app.loadError', {
          element: target.tagName.toLowerCase(),
          source: target.getAttribute('src') ?? '',
          screen: screenNow(),
        });
      }
    },
    true,
  );
  window.addEventListener('unhandledrejection', (event) => {
    logger.log('app.rejection', { ...described(event.reason), screen: screenNow() });
  });
  // Context events don't bubble, but a listener on the window sees them on the way down.
  window.addEventListener(
    'webglcontextlost',
    (event) => {
      const canvas = event.target;
      if (!(canvas instanceof HTMLCanvasElement) || canvas.hasAttribute(RELEASED)) return;
      logger.log('gfx.contextLost', {
        canvas: canvasName(canvas),
        screen: screenNow(),
        live: liveContexts(),
      });
    },
    true,
  );
  window.addEventListener(
    'webglcontextrestored',
    (event) => {
      const canvas = event.target;
      if (!(canvas instanceof HTMLCanvasElement)) return;
      if (canvas.hasAttribute(RELEASED)) {
        canvas.removeAttribute(RELEASED);
        return;
      }
      logger.log('gfx.contextRestored', {
        canvas: canvasName(canvas),
        screen: screenNow(),
        live: liveContexts(),
      });
    },
    true,
  );
}

/** The parts of a three.js renderer this needs (so the app shell needn't load three.js). */
export interface ContextHolder {
  readonly domElement: HTMLCanvasElement;
  getContext(): WebGLRenderingContext | WebGL2RenderingContext;
  forceContextLoss(): void;
  forceContextRestore(): void;
  readonly info: { readonly memory: { geometries: number; textures: number } };
}

/** Notes a context made elsewhere (the camp's, by Phaser), so `liveContexts` counts it. */
export function noteContext(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
  contexts.add(gl);
}

/** Whether each screen's canvas should have its context now: shown ('live') or hidden. */
const wanted = new WeakMap<HTMLCanvasElement, 'live' | 'released'>();
/** Canvases hidden while their context was still being given back to them. */
const waiting = new WeakSet<HTMLCanvasElement>();

/**
 * Gives a hidden screen's context back to the browser. Its scene stays in memory; the renderer
 * uploads it again once the context is back. Logs what the screen had on the graphics card, so a
 * screen that keeps adding to it shows in the playtest logs.
 */
export function releaseContext(renderer: ContextHolder, logger: EventLogger, screen: string): void {
  const gl = renderer.getContext();
  contexts.add(gl);
  const canvas = renderer.domElement;
  wanted.set(canvas, 'released');
  if (gl.isContextLost()) {
    // Shown and hidden again before its context came back (a station left as it opened): the
    // restore asked for is still on its way, and would leave a hidden screen holding a live
    // context. Given back again as soon as it's here, unless it's been shown again by then.
    if (!waiting.has(canvas)) {
      waiting.add(canvas);
      canvas.addEventListener(
        'webglcontextrestored',
        () => {
          waiting.delete(canvas);
          if (wanted.get(canvas) !== 'released' || gl.isContextLost()) return;
          logger.log('gfx.releaseLate', { screen });
          releaseContext(renderer, logger, screen);
        },
        { once: true },
      );
    }
    return;
  }
  const { geometries, textures } = renderer.info.memory;
  logger.log('gfx.release', { screen, geometries, textures, live: liveContexts() - 1 });
  canvas.setAttribute(RELEASED, '');
  renderer.forceContextLoss();
}

/**
 * Canvases asked for their context back and not drawn since: done once the context is back and a
 * frame has gone by (the screen's loop, set going before, draws in it, uploading its scene again).
 */
const drawing = new WeakMap<HTMLCanvasElement, Promise<void>>();

/** Asks for a screen's context back as it's shown. It draws again a moment later (`whenDrawn`). */
export function restoreContext(renderer: ContextHolder): void {
  const gl = renderer.getContext();
  contexts.add(gl);
  const canvas = renderer.domElement;
  wanted.set(canvas, 'live');
  if (!gl.isContextLost()) return;
  if (!drawing.has(canvas)) {
    drawing.set(
      canvas,
      new Promise((resolve) => {
        canvas.addEventListener(
          'webglcontextrestored',
          () => {
            requestAnimationFrame(() => {
              drawing.delete(canvas);
              resolve();
            });
          },
          { once: true },
        );
      }),
    );
  }
  renderer.forceContextRestore();
}

/**
 * Resolves once every canvas in `element` that was asked for its context back has drawn again,
 * with how many it waited for. Until then a canvas has no picture: shown, it's blank (white on
 * Brandon's phone).
 */
export function whenDrawn(element: HTMLElement): Promise<number> {
  const waits = [...element.querySelectorAll('canvas')].flatMap((canvas) => {
    const wait = drawing.get(canvas);
    return wait ? [wait] : [];
  });
  return Promise.all(waits).then(() => waits.length);
}
