import { expect, test } from '@playwright/test';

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
