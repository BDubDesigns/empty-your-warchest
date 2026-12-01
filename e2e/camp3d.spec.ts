import { expect, test } from '@playwright/test';
import type { TapBox } from './campVisits';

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

// Zoom: two fingers pinch in (and the pinch opens nothing), the wheel zooms back out; the signs say
// just each station's name either way (its level and the rest are behind its ▾, C1c); a tap on a
// sign opens its station.
test('the 3D camp pinches and wheels to zoom, its signs stay short, and a sign opens', async ({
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
  const workbench = camp.locator('.camp3d-sign[data-station="workbench"]');
  await expect(workbench).toContainText('Workbench');
  // The kit's second line (the level): none while the sign's shut.
  await expect(workbench.locator('> .ui-sign-detail')).toBeHidden();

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

  // Zoomed in on the fire pit: its sign is still just its name, until it's opened.
  const pitSign = camp.locator('.camp3d-sign[data-station="fire_pit"]');
  await expect(pitSign).toBeVisible();
  await expect(pitSign.locator('> .ui-sign-detail')).toBeHidden();
  await pitSign.getByRole('button', { name: /^More about/ }).tap();
  await expect(pitSign.locator('> .ui-sign-detail')).toContainText(/^Lv \d+ · Staves/);

  // The wheel zooms out again, all the way.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let notch = 0; notch < 12; notch++) await page.mouse.wheel(0, 200);
  await expect.poll(async () => Number(await camp.getAttribute('data-zoom'))).toBe(1);

  // A tap on the workbench's sign (its name, clear of its ▾) opens it.
  const sign = await workbench.locator('.ui-sign-name').boundingBox();
  if (!sign) throw new Error('No workbench sign');
  await page.touchscreen.tap(sign.x + sign.width / 2, sign.y + sign.height / 2);
  await expect(page.locator('body')).toHaveAttribute('data-view', 'station:workbench', {
    timeout: 30_000,
  });
  expect(errors).toEqual([]);
});
