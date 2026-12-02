import { expect, test, type Page } from '@playwright/test';
import { goInFromCamp, tapBoxOnScreen, type TapBox } from './campVisits';

/** A spot on the camp's canvas (CSS px in it) far from every tap box, and clear of the corners. */
async function bareGround(page: Page): Promise<{ x: number; y: number }> {
  const camp = page.locator('#screen-camp3d');
  const canvas = await camp.locator('canvas').boundingBox();
  if (!canvas) throw new Error('No camp canvas');
  const boxes = JSON.parse((await camp.getAttribute('data-taps')) ?? '[]') as TapBox[];
  const away = (x: number, y: number) =>
    Math.min(
      ...boxes.map((one) =>
        Math.hypot(
          Math.max(one.left - x, 0, x - one.right),
          Math.max(one.top - y, 0, y - one.bottom),
        ),
      ),
    );
  for (let y = canvas.height * 0.25; y < canvas.height * 0.75; y += 10) {
    for (let x = canvas.width * 0.2; x < canvas.width * 0.8; x += 10) {
      // Past the camp's 40 px snap to the nearest building, with room to spare.
      if (away(x, y) > 56) return { x, y };
    }
  }
  throw new Error('No bare ground on the camp');
}

// Debug → Options → Camp: 3D swaps the old Phaser camp (pinned for the specs) back for the castle camp, which builds and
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
  await menu.getByRole('button', { name: '3D', exact: true }).tap();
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
  await menu.getByRole('button', { name: '2D (old)' }).tap();
  await menu.getByRole('button', { name: 'Close' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'phaser');
  await expect(page.locator('#screen-phaser')).toBeVisible();
  expect(errors).toEqual([]);
});

// Zoom: two fingers pinch in (and the pinch picks nothing), the wheel zooms back out; a tap on a
// building raises its card at the bottom (C1c), a tap off every building lets it sink away, and
// the card's Go in opens the station.
test('the 3D camp pinches and wheels to zoom, and a tapped building raises its card', async ({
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
  const sheet = camp.locator('.camp3d-sheet');
  // No signs: nothing's picked, so no card.
  await expect(sheet).toHaveAttribute('data-state', 'shut');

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
    // A finger's pace: moves sent in the same instant read as a wild swipe on a GPU-drawn page, and
    // Chrome then swallows the next tap's click.
    await page.waitForTimeout(30);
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
  await expect(sheet).toHaveAttribute('data-state', 'shut');

  // The wheel zooms out again, all the way.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let notch = 0; notch < 12; notch++) await page.mouse.wheel(0, 200);
  await expect.poll(async () => Number(await camp.getAttribute('data-zoom'))).toBe(1);

  // A tap on the fire pit raises its card: its name, level and what it makes.
  const pitAt = await tapBoxOnScreen(page, 'fire_pit');
  await page.touchscreen.tap(pitAt.x, pitAt.y);
  await expect(sheet).toHaveAttribute('data-state', 'open');
  await expect(sheet).toHaveAttribute('data-station', 'fire_pit');
  await expect(sheet.locator('.ui-card-text')).toContainText(/^Lv \d+ · Staves/);
  await expect(camp).toHaveAttribute('data-selected', 'fire_pit');
  // A tap on bare ground, well clear of every building, lets it sink away.
  const bare = await bareGround(page);
  await page.touchscreen.tap(box.x + bare.x, box.y + bare.y);
  await expect(sheet).toHaveAttribute('data-state', 'shut');
  await expect(camp).toHaveAttribute('data-selected', '');

  // The workbench's card's Go in opens it.
  await goInFromCamp(page, 'workbench');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'station:workbench', {
    timeout: 30_000,
  });
  expect(errors).toEqual([]);
});
