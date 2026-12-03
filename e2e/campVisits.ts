import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { items } from '../src/data/items';
import { skills } from '../src/data/skills';
import { stations } from '../src/data/stations';

/** The log entry each station's round starts with (the farm's visit: you pick a plot first). */
const ROUND_START: Record<string, string> = {
  woodcutting3d: 'woodcutting.roundStart',
  splitting: 'splitting.logStart',
  firemaking: 'firemaking.rackStart',
  brewing: 'brewing.start',
  archery: 'archery.roundStart',
  fletching: 'fletching.roundStart',
  farming: 'farming.visit',
  siege: 'siege.roundStart',
};

export interface TapBox {
  station: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The stations past the walls: their tap boxes are in the view the gate flies out to (C1c-2). */
const OUTSIDE = new Set(['tree_line', 'hunting_stand', 'farm']);

/**
 * Taps the 3D camp's gate and waits till the camera has flown to `view` (`outside`, past the
 * walls, or `inside`). The flight's own pace: no tap to skip it.
 */
export async function flyThroughGate(page: Page, view: 'inside' | 'outside'): Promise<void> {
  const camp = page.locator('#screen-camp3d');
  const at = await tapBoxOnScreen(page, 'gate');
  await page.touchscreen.tap(at.x, at.y);
  await expect(camp).toHaveAttribute('data-view', view, { timeout: 15_000 });
}

/**
 * The 3D camp's tap box for a station (or the gate, `gate`), panned onto the screen first if it's
 * off it. An outside station's is past the walls: the camera flies out through the gate first.
 */
export async function tapBoxOnScreen(
  page: Page,
  station: string,
): Promise<{ x: number; y: number }> {
  const camp = page.locator('#screen-camp3d');
  const canvas = await camp.locator('canvas').boundingBox();
  if (!canvas) throw new Error('No camp canvas');
  const view = await camp.getAttribute('data-view');
  if (station !== 'gate' && view !== (OUTSIDE.has(station) ? 'outside' : 'inside')) {
    await flyThroughGate(page, OUTSIDE.has(station) ? 'outside' : 'inside');
  }
  for (let drag = 0; drag < 8; drag++) {
    const boxes = JSON.parse((await camp.getAttribute('data-taps')) ?? '[]') as TapBox[];
    const box = boxes.find((one) => one.station === station);
    if (!box) throw new Error(`No tap box for ${station}`);
    const x = (box.left + box.right) / 2;
    const y = (box.top + box.bottom) / 2;
    const margin = canvas.height * 0.15;
    if (y > margin && y < canvas.height - margin) return { x: canvas.x + x, y: canvas.y + y };
    // Drag the ground toward the middle: up to bring the camp's front (the farm) on, down for
    // the back (the keep).
    const middle = canvas.y + canvas.height / 2;
    const by = (y < margin ? 1 : -1) * canvas.height * 0.3;
    await page.mouse.move(canvas.x + canvas.width / 2, middle - by / 2);
    await page.mouse.down();
    await page.mouse.move(canvas.x + canvas.width / 2, middle + by / 2, { steps: 6 });
    await page.mouse.up();
    // Let the glide settle, so the boxes are where the next tap lands.
    await page.waitForTimeout(1500);
  }
  throw new Error(`Couldn't pan ${station} onto the screen`);
}

/**
 * Opens a station from the 3D camp: a tap on its building raises its card (C1c), and the card's
 * Go in opens it. Both taps' clicks land on the camp's screen.
 */
export async function goInFromCamp(page: Page, station: string): Promise<void> {
  const at = await tapBoxOnScreen(page, station);
  await page.touchscreen.tap(at.x, at.y);
  const sheet = page.locator('#screen-camp3d .camp3d-sheet');
  await expect(sheet).toHaveAttribute('data-station', station);
  await expect(sheet).toHaveAttribute('data-state', 'open');
  await sheet.getByRole('button', { name: 'Go in' }).tap();
}

// #64's white screens: a station opened from the 3D camp, already built from an earlier visit,
// shut again at once (or showed white), because the tap's click, which comes after its pointerup,
// landed on the station (its card's Back to camp). Every station, twice in a row, from the 3D
// camp: each stays open and its round starts, and no screen keeps its WebGL context once hidden.
// Each station's spec calls this, so the slow 3D tests sit apart in the list and CI's shards share
// them (all eight in one test took 6.5 min on one shard; in one file, 13 min).
export function testOpensFromCampTwice(mechanic: string): void {
  for (const station of stations.filter((one) => one.mechanic === mechanic)) {
    test(`${station.id} opens from the 3D camp twice in a row, and its round starts`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      // Plenty of everything, so every station can start a round.
      const inventory = items.map((item) => ({ item: item.id, count: 200 }));
      const xp = Object.fromEntries(skills.map((skill) => [skill.id, 0]));
      await page.addInitScript(
        ({ inventory, xp }) => {
          localStorage.setItem('warchest.graphics', 'low');
          localStorage.setItem('warchest.camp', '3d');
          // The simpler trees and no scenery past the fence, as every woodcutting e2e pins them:
          // CI draws 3D in software, where the detailed trees took the tree line's visit to 90 s.
          localStorage.setItem('warchest.woodcutting.treeStyle', 'kenney');
          localStorage.setItem('warchest.woodcutting.scenery', 'off');
          localStorage.setItem(
            'warchest.save',
            JSON.stringify({
              version: 1,
              savedAt: 1,
              state: {
                inventory,
                skills: xp,
                lastSeenAt: Date.now(),
                done: ['tutorial.woodcutting'],
              },
            }),
          );
          // Where each click lands: on which screen.
          const clicks: string[] = [];
          (window as unknown as { clicks: string[] }).clicks = clicks;
          document.addEventListener(
            'click',
            (event) => {
              const target = event.target instanceof Element ? event.target : undefined;
              clicks.push(target?.closest('[id^="screen-"]')?.id ?? target?.id ?? 'page');
            },
            true,
          );
          // The game's WebGL contexts, to count the live ones.
          const seen: WebGLRenderingContext[] = [];
          (window as unknown as { glSeen: WebGLRenderingContext[] }).glSeen = seen;
          const prototype = HTMLCanvasElement.prototype as unknown as {
            getContext: (this: HTMLCanvasElement, kind: string, options?: unknown) => unknown;
          };
          const original = prototype.getContext;
          prototype.getContext = function (
            this: HTMLCanvasElement,
            kind: string,
            options?: unknown,
          ) {
            const context = original.call(this, kind, options);
            if (
              context &&
              kind.startsWith('webgl') &&
              !seen.includes(context as WebGLRenderingContext)
            )
              seen.push(context as WebGLRenderingContext);
            return context;
          };
        },
        { inventory, xp },
      );
      const liveContexts = () =>
        page.evaluate(
          () =>
            (window as unknown as { glSeen: WebGLRenderingContext[] }).glSeen.filter(
              (gl) =>
                !gl.isContextLost() &&
                gl.canvas instanceof HTMLCanvasElement &&
                gl.canvas.isConnected,
            ).length,
        );
      await page.goto('/');
      const camp = page.locator('#screen-camp3d');
      await expect(camp).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
      const body = page.locator('body');
      const back = page.locator('#back-button');
      const live: Record<string, number> = {};
      for (let visit = 1; visit <= 2; visit++) {
        await expect(body).toHaveAttribute('data-view', 'camp');
        await expect(camp).toBeVisible();
        await page.evaluate(() => {
          (window as unknown as { clicks: string[] }).clicks.length = 0;
        });
        await goInFromCamp(page, station.id);
        await expect(body).toHaveAttribute('data-view', `station:${station.id}`, {
          timeout: 30_000,
        });
        // Still open a moment later: the tap didn't go on to close it.
        await page.waitForTimeout(1500);
        await expect(body, `${station.id}, visit ${String(visit)}`).toHaveAttribute(
          'data-view',
          `station:${station.id}`,
        );
        // The taps' clicks (the building, then Go in) were the camp's: none reached the station's
        // screen. A station outside the walls is panned onto the screen first, and that drag's
        // mouse click lands on the camp too.
        const clicks = await page.evaluate(
          () => (window as unknown as { clicks: string[] }).clicks,
        );
        const where = `${station.id}, visit ${String(visit)}: where the taps' clicks landed`;
        expect(clicks.length, where).toBeGreaterThanOrEqual(2);
        expect(new Set(clicks), where).toEqual(new Set(['screen-camp3d']));
        if (station.mechanic === 'woodcutting3d') {
          await expect(back).toHaveText('End round', { timeout: 30_000 });
          await back.tap();
          await page.getByRole('alertdialog').getByRole('button', { name: 'End round' }).tap();
          await page.locator('.w3d-summary').getByRole('button', { name: 'Back to camp' }).tap();
        } else {
          await back.tap();
          await page.getByRole('alertdialog').getByRole('button', { name: 'Leave' }).tap();
        }
        await expect(body).toHaveAttribute('data-view', 'camp', { timeout: 30_000 });
        await expect(camp).toHaveAttribute('data-state', 'ready');
        // Contexts given back as they're hidden come back a moment later if they were still on
        // their way: then given back again.
        await page.waitForTimeout(500);
        live[`${station.id} ${String(visit)}`] = await liveContexts();
      }
      // At the camp only the camp's context is live (no station left holding its own).
      for (const [visit, count] of Object.entries(live))
        expect(count, visit).toBeLessThanOrEqual(1);

      await page.getByRole('button', { name: 'Open debug menu' }).tap();
      const [file] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download logs' }).tap(),
      ]);
      const { events } = JSON.parse(await readFile(await file.path(), 'utf8')) as {
        events: { type: string; data?: Record<string, unknown> }[];
      };
      const start = ROUND_START[station.mechanic];
      if (!start) throw new Error(`No round start known for ${station.mechanic}`);
      expect(
        events.filter((event) => event.type === start).length,
        `${station.id}'s rounds`,
      ).toBeGreaterThanOrEqual(2);
      const exits = events.filter(
        (event) => event.type === 'station.exit' && event.data?.station === station.id,
      );
      expect(exits.map((event) => Number(event.data?.seconds) >= 1)).toEqual([true, true]);
      expect(errors).toEqual([]);
    });
  }
}
