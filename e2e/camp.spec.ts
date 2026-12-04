import { expect, test } from '@playwright/test';
import { stations } from '../src/data/stations';
import { goInFromCamp } from './campVisits';
import { expectAtCamp, openStation } from './openStation';

// Getting into every station from the camp, and out again, is each station's own spec
// (`testOpensFromCampTwice`, campVisits.ts); the warchest's way in is campCollect.spec.ts.

const treeLine = stations.find((entry) => entry.mechanic === 'woodcutting3d');

test('a slow station shows the loading card until its screen is ready', async ({ page }) => {
  if (!treeLine) throw new Error('No 3D woodcutting station in data');
  await page.addInitScript(() => {
    localStorage.setItem('warchest.woodcutting.treeStyle', 'kenney');
    localStorage.setItem('warchest.woodcutting.scenery', 'off');
  });
  // A slow connection: the station's models take a while, so its screen can't open quickly.
  await page.route('**/models/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.goto(`/?station=${treeLine.id}`);
  const card = page.locator('.loading-overlay');
  await expect(card).toBeVisible();
  await expect(card).toHaveText(`Heading to the ${treeLine.name}…`);
  // The models wait twice (a model, then its buffers), and CI draws 3D in software.
  await expect(page.locator('body')).toHaveAttribute('data-view', `station:${treeLine.id}`, {
    timeout: 30_000,
  });
  await expect(card).toBeHidden();
});

test('a station opened straight away goes back to the camp, which builds then', async ({
  page,
}) => {
  test.setTimeout(120_000);
  if (!treeLine) throw new Error('No 3D woodcutting station in data');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('warchest.graphics', 'low');
    localStorage.setItem('warchest.woodcutting.treeStyle', 'kenney');
    localStorage.setItem('warchest.woodcutting.scenery', 'off');
  });
  await openStation(page, treeLine.id);
  await expect(page.locator('#screen-camp3d')).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'pick', {
    timeout: 20_000,
  });
  await page.locator('#back-button').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End round' }).tap();
  await page.locator('.w3d-summary').getByRole('button', { name: 'Back to camp' }).tap();
  await expectAtCamp(page);
  await expect(page.locator('#screen-camp3d')).toHaveAttribute('data-state', 'ready', {
    timeout: 60_000,
  });
  await expect(page.locator('#back-button')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the camp comes back at the right size after the window resizes in a station', async ({
  page,
}) => {
  test.setTimeout(180_000);
  if (!treeLine) throw new Error('No 3D woodcutting station in data');
  await page.addInitScript(() => {
    localStorage.setItem('warchest.graphics', 'low');
    localStorage.setItem('warchest.woodcutting.treeStyle', 'kenney');
    localStorage.setItem('warchest.woodcutting.scenery', 'off');
  });
  await page.goto('/');
  const camp = page.locator('#screen-camp3d');
  await expect(camp).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await goInFromCamp(page, treeLine.id);
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'pick', {
    timeout: 30_000,
  });
  // e.g. a phone's address bar hiding, or the window being resized, while the camp is hidden.
  await page.setViewportSize({ width: 400, height: 820 });
  await page.locator('#back-button').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End round' }).tap();
  await page.locator('.w3d-summary').getByRole('button', { name: 'Back to camp' }).tap();
  await expectAtCamp(page);
  const canvas = camp.locator('canvas');
  await expect
    .poll(async () => canvas.evaluate((element: HTMLCanvasElement) => element.clientWidth))
    .toBe(400);
});
