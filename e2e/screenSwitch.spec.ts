import { expect, test, type Page } from '@playwright/test';
import { stations } from '../src/data/stations';

/**
 * #64: back from a station, the 3D camp showed white for half a second. Each 3D screen gives its
 * WebGL context back while hidden; shown again, its canvas has no picture until the context is
 * back and it has drawn. This watches every change of which screen is on show and counts each
 * time the screen on top was one of those blank canvases: lost, or back and not drawn since. Into
 * a station and back twice (the second time the station's own context comes back too), from the
 * Phaser camp and from the 3D camp.
 */

const station = stations.find((one) => one.id === 'fire_pit');
if (!station) throw new Error('No fire pit in data');

interface Blank {
  screen: string;
  lost: boolean;
}

async function watchBlanks(page: Page, camp: '2d' | '3d'): Promise<void> {
  await page.addInitScript((camp) => {
    localStorage.setItem('warchest.graphics', 'low');
    localStorage.setItem('warchest.camp', camp);
    type Watched = HTMLCanvasElement & { glOf?: WebGLRenderingContext; drew?: boolean };
    const blanks: Blank[] = [];
    (window as unknown as { blanks: Blank[] }).blanks = blanks;
    // Which context each canvas has, and whether it has drawn since its context came back.
    const prototype = HTMLCanvasElement.prototype as unknown as {
      getContext: (this: Watched, kind: string, options?: unknown) => unknown;
    };
    const original = prototype.getContext;
    prototype.getContext = function (this: Watched, kind: string, options?: unknown) {
      const context = original.call(this, kind, options);
      if (context && kind.startsWith('webgl')) this.glOf = context as WebGLRenderingContext;
      return context;
    };
    for (const kind of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const drawing = kind.prototype as unknown as Record<
        'drawArrays' | 'drawElements',
        (this: WebGLRenderingContext, ...args: unknown[]) => void
      >;
      for (const name of ['drawArrays', 'drawElements'] as const) {
        const draw = drawing[name];
        drawing[name] = function (this: WebGLRenderingContext, ...args: unknown[]) {
          (this.canvas as Watched).drew = true;
          draw.apply(this, args);
        };
      }
    }
    for (const event of ['webglcontextlost', 'webglcontextrestored']) {
      document.addEventListener(
        event,
        (lost) => {
          (lost.target as Watched).drew = false;
        },
        true,
      );
    }
    // The screen on top (the last on show, out of sight while waking) after each change.
    const check = () => {
      const shown = [...document.querySelectorAll<HTMLElement>('.screen')].filter(
        (screen) => !screen.hidden && !screen.hasAttribute('data-waking'),
      );
      const top = shown.at(-1);
      const canvas = top?.querySelector<Watched>('canvas');
      const gl = canvas?.glOf;
      // Only canvases that have lost a context: a new one is under its loading card.
      if (!top || !canvas || !gl || canvas.drew === undefined) return;
      if (gl.isContextLost() || !canvas.drew)
        blanks.push({ screen: top.id, lost: gl.isContextLost() });
    };
    document.addEventListener('DOMContentLoaded', () => {
      new MutationObserver(check).observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'data-waking'],
      });
    });
  }, camp);
}

async function openStation(page: Page, camp: '2d' | '3d'): Promise<void> {
  const body = page.locator('body');
  for (let attempt = 0; attempt < 3; attempt++) {
    if (camp === '3d') {
      const boxes = JSON.parse(
        (await page.locator('#screen-camp3d').getAttribute('data-taps')) ?? '[]',
      ) as { station: string; left: number; right: number; top: number; bottom: number }[];
      const box = boxes.find((one) => one.station === station?.id);
      if (!box) throw new Error('No tap box for the fire pit');
      await page.touchscreen.tap((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    } else {
      const canvas = await page.locator('#screen-phaser canvas').boundingBox();
      if (!canvas || !station) throw new Error('Camp canvas has no size');
      await page.touchscreen.tap(
        canvas.x + canvas.width * station.camp.x,
        canvas.y + canvas.height * station.camp.y,
      );
    }
    // A worker's Collect button may take the first tap.
    const opened = await expect(body)
      .toHaveAttribute('data-view', `station:${String(station?.id)}`, { timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    if (opened) return;
  }
  throw new Error('The fire pit did not open');
}

for (const camp of ['2d', '3d'] as const) {
  test(`no blank screen going into a station and back (${camp} camp)`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await watchBlanks(page, camp);
    await page.goto('/');
    const body = page.locator('body');
    await expect(body).toHaveAttribute('data-view', 'camp', { timeout: 60_000 });
    if (camp === '3d') {
      await expect(page.locator('#screen-camp3d')).toHaveAttribute('data-state', 'ready', {
        timeout: 60_000,
      });
    }
    const back = page.locator('#back-button');
    for (let visit = 1; visit <= 2; visit++) {
      await openStation(page, camp);
      await expect(back).toBeVisible();
      // Long enough for the camp's context to have gone (and the station to have drawn).
      await page.waitForTimeout(1500);
      await back.tap();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Leave' }).tap();
      await expect(body).toHaveAttribute('data-view', 'camp', { timeout: 30_000 });
      await page.waitForTimeout(1500);
    }
    const blanks = await page.evaluate(() => (window as unknown as { blanks: Blank[] }).blanks);
    expect(blanks).toEqual([]);
    expect(errors).toEqual([]);
  });
}
