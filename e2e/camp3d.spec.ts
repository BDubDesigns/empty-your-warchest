import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { items } from '../src/data/items';
import { skills } from '../src/data/skills';
import { stations } from '../src/data/stations';

// Each test here is its own page, so CI's shards can split the file between them.
test.describe.configure({ mode: 'parallel' });

// Debug → Options → Camp: 3D (preview) swaps the Phaser camp for the castle camp, which builds and
// draws, pans under a drag, keeps the pick on reload, and goes back to 2D. Pinned to the Low tier,
// the lighter build, since CI draws 3D in software.
test('the 3D camp turns on from Debug, draws, pans and turns off again', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('warchest.graphics', 'low');
  });
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'phaser');

  const menu = page.getByRole('dialog', { name: 'Debug menu' });
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  await menu.getByRole('button', { name: '3D (preview)' }).tap();
  await menu.getByRole('button', { name: 'Close' }).tap();

  const camp = page.locator('#screen-camp3d');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'camp3d');
  await expect(camp).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await expect(camp).toHaveAttribute('data-tier', 'low');
  await expect(page.locator('#screen-phaser')).toBeHidden();
  // It drew the camp, and says what that cost.
  expect(Number(await camp.getAttribute('data-draw-calls'))).toBeGreaterThan(0);
  await expect(camp.getByRole('status')).toContainText('draws');

  // A drag pans it without breaking anything.
  const box = await camp.locator('canvas').boundingBox();
  if (!box) throw new Error('No camp canvas');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 4, { steps: 5 });
  await page.mouse.up();

  // The pick is kept on the phone.
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'camp3d');
  await expect(camp).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });

  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  await menu.getByRole('button', { name: '2D', exact: true }).tap();
  await menu.getByRole('button', { name: 'Close' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'phaser');
  await expect(page.locator('#screen-phaser')).toBeVisible();
  expect(errors).toEqual([]);
});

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

interface TapBox {
  station: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The 3D camp's tap box for a station, panned onto the screen first if it's off it. */
async function tapBoxOnScreen(page: Page, station: string): Promise<{ x: number; y: number }> {
  const camp = page.locator('#screen-camp3d');
  const canvas = await camp.locator('canvas').boundingBox();
  if (!canvas) throw new Error('No camp canvas');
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

// #64's white screens: a station opened from the 3D camp, already built from an earlier visit,
// shut again at once (or showed white), because the tap's click, which comes after its pointerup,
// landed on the station (its card's Back to camp). Every station, twice in a row, from the 3D
// camp: each stays open and its round starts, and no screen keeps its WebGL context once hidden.
// One test per station, so CI's shards share them (all eight in one test took 6.5 min on one).
for (const station of stations) {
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
        prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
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
      const at = await tapBoxOnScreen(page, station.id);
      await page.evaluate(() => {
        (window as unknown as { clicks: string[] }).clicks.length = 0;
      });
      await page.touchscreen.tap(at.x, at.y);
      await expect(body).toHaveAttribute('data-view', `station:${station.id}`, {
        timeout: 30_000,
      });
      // Still open a moment later: the tap didn't go on to close it.
      await page.waitForTimeout(1500);
      await expect(body, `${station.id}, visit ${String(visit)}`).toHaveAttribute(
        'data-view',
        `station:${station.id}`,
      );
      // The tap's click was the camp's: none reached the station's screen.
      expect(
        await page.evaluate(() => (window as unknown as { clicks: string[] }).clicks),
        `${station.id}, visit ${String(visit)}: where the tap's click landed`,
      ).toEqual(['screen-camp3d']);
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
    for (const [visit, count] of Object.entries(live)) expect(count, visit).toBeLessThanOrEqual(1);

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

// Zoom: two fingers pinch in (and the pinch opens nothing), the wheel zooms back out; near, the
// signs say each station's level and what it makes, far just its name; a tap on a sign opens its
// station.
test('the 3D camp pinches and wheels to zoom, its signs say more near, and a sign opens', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('warchest.graphics', 'low');
    localStorage.setItem('warchest.camp', '3d');
  });
  await page.goto('/');
  const camp = page.locator('#screen-camp3d');
  await expect(camp).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  const signs = camp.locator('.camp3d-signs');
  const workbench = camp.locator('.camp3d-sign[data-station="workbench"]');
  await expect(workbench).toContainText('Workbench');
  await expect(signs).not.toHaveAttribute('data-near', '');
  await expect(workbench.locator('.ui-sign-detail')).toBeHidden();

  const box = await camp.locator('canvas').boundingBox();
  if (!box) throw new Error('No camp canvas');
  // Pinched round the fire pit, so it stays under the fingers.
  const taps = JSON.parse((await camp.getAttribute('data-taps')) ?? '[]') as TapBox[];
  const pit = taps.find((one) => one.station === 'fire_pit');
  if (!pit) throw new Error('No fire pit tap box');
  const x = box.x + (pit.left + pit.right) / 2;
  const y = box.y + (pit.top + pit.bottom) / 2;
  const session = await page.context().newCDPSession(page);
  const fingers = (gap: number) => [
    { x: x - gap / 2, y, id: 1 },
    { x: x + gap / 2, y, id: 2 },
  ];
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(40) });
  for (let step = 1; step <= 8; step++) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: fingers(40 + step * 30),
    });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => Number(await camp.getAttribute('data-zoom'))).toBeLessThan(0.5);
  // The pinch was no tap.
  await page.waitForTimeout(500);
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await expect(signs).toHaveAttribute('data-near', '');

  // Zoomed in on the fire pit: its sign says its level and what it makes.
  const pitSign = camp.locator('.camp3d-sign[data-station="fire_pit"]');
  await expect(pitSign).toBeVisible();
  await expect(pitSign.locator('.ui-sign-detail')).toContainText(/^Lv \d+ · Staves/);

  // The wheel zooms out again, all the way.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let notch = 0; notch < 12; notch++) await page.mouse.wheel(0, 200);
  await expect.poll(async () => Number(await camp.getAttribute('data-zoom'))).toBe(1);
  await expect(signs).not.toHaveAttribute('data-near', '');

  // A tap on the workbench's sign opens it.
  const sign = await workbench.boundingBox();
  if (!sign) throw new Error('No workbench sign');
  await page.touchscreen.tap(sign.x + sign.width / 2, sign.y + sign.height / 2);
  await expect(page.locator('body')).toHaveAttribute('data-view', 'station:workbench', {
    timeout: 30_000,
  });
  expect(errors).toEqual([]);
});
