import { expect, test, type Page } from '@playwright/test';
import { skills } from '../src/data/skills';
import { tapBoxOnScreen } from './campVisits';

// The castle camp's workers (C1c): each station's sign has its pile's Collect chip, which pours it
// into the warchest; Collect all (under the warchest's button) takes every pile at once; an open
// sign moves workers on and off; and the warchest opens from the keep or its button, with the
// workers' "keep" rows. Pinned to the Low tier, as CI draws 3D in software. Each test has its own
// page and save, so CI's shards can share them.

type Stack = { item: string; count: number };

/** The saved game, as the page has it. */
function saved(page: Page) {
  return page.evaluate(
    () =>
      (
        JSON.parse(localStorage.getItem('warchest.save') ?? '{}') as {
          state: {
            inventory: Stack[];
            work: {
              piles: Record<string, Stack[]>;
              crew: Record<string, number>;
              minimums?: Record<string, number>;
            };
          };
        }
      ).state,
  );
}

const total = (stacks: readonly Stack[] = []) =>
  stacks.reduce((sum, stack) => sum + stack.count, 0);

/** Opens the 3D camp with the starting crew last seen 30 minutes ago, so they've made piles. */
async function campWithPiles(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', (error) => errors.push(error.message));
  const xp = Object.fromEntries(skills.map((skill) => [skill.id, 0]));
  await page.addInitScript((xp) => {
    localStorage.setItem('warchest.graphics', 'low');
    localStorage.setItem('warchest.camp', '3d');
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(
      'warchest.save',
      JSON.stringify({
        version: 1,
        savedAt: 1,
        state: { inventory: [], skills: xp, lastSeenAt: Date.now() - 30 * 60_000, done: [] },
      }),
    );
  }, xp);
  await page.goto('/');
  await expect(page.locator('#screen-camp3d')).toHaveAttribute('data-state', 'ready', {
    timeout: 60_000,
  });
  await expect.poll(async () => total((await saved(page)).work.piles.workbench)).toBeGreaterThan(0);
}

test('Collect on a sign pours its pile into the warchest, exactly', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  await campWithPiles(page, errors);
  const before = await saved(page);
  const pile = before.work.piles.workbench ?? [];
  const sign = page.locator('.camp3d-sign[data-station="workbench"]');
  await expect(sign).toHaveAttribute('data-pile', String(total(pile)));
  await sign.locator('.camp3d-collect').tap();

  await expect.poll(async () => (await saved(page)).work.piles.workbench).toEqual([]);
  const after = await saved(page);
  for (const stack of pile) {
    const had = before.inventory.find((one) => one.item === stack.item)?.count ?? 0;
    expect(after.inventory.find((one) => one.item === stack.item)?.count).toBe(had + stack.count);
  }
  // Its chip goes once the pile's gone; the other piles wait.
  await expect(sign).toHaveAttribute('data-pile', '0');
  await expect(sign.locator('.camp3d-collect')).toBeHidden();
  expect(total(after.work.piles.tree_line)).toBe(total(before.work.piles.tree_line));
  expect(errors).toEqual([]);
});

test('Collect all, under the warchest button, takes every pile at once', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  await campWithPiles(page, errors);
  const before = await saved(page);
  const piled = Object.entries(before.work.piles).filter(([, pile]) => total(pile) > 0);
  expect(piled.length).toBeGreaterThanOrEqual(2);
  const all = page.getByRole('button', { name: 'Collect all' });
  await all.tap();

  await expect
    .poll(async () => Object.values((await saved(page)).work.piles).map((pile) => total(pile)))
    .toEqual(Object.values(before.work.piles).map(() => 0));
  const after = await saved(page);
  expect(total(after.inventory)).toBe(
    total(before.inventory) + piled.reduce((sum, [, pile]) => sum + total(pile), 0),
  );
  // Nothing left to take: it goes.
  await expect(all).toBeHidden();
  expect(errors).toEqual([]);
});

test("an open sign moves its station's workers on and off, one sign open at a time", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  await campWithPiles(page, errors);
  const sign = page.locator('.camp3d-sign[data-station="workbench"]');
  const crew = Number(await sign.getAttribute('data-crew'));
  expect(crew).toBeGreaterThan(0);
  // Shut, it's the name (and its chip): no workers' line.
  await expect(sign.locator('.camp3d-crew')).toBeHidden();
  await sign.getByRole('button', { name: /^More about/ }).tap();
  await expect(sign).toHaveAttribute('data-open', '');
  await expect(sign.locator('.camp3d-crew')).toBeVisible();

  await sign.getByRole('button', { name: 'One worker off' }).tap();
  await expect(sign).toHaveAttribute('data-crew', String(crew - 1));
  await expect.poll(async () => (await saved(page)).work.crew.workbench).toBe(crew - 1);
  await sign.getByRole('button', { name: 'One worker on' }).tap();
  await expect(sign).toHaveAttribute('data-crew', String(crew));

  // Opening another shuts this one.
  const pit = page.locator('.camp3d-sign[data-station="fire_pit"]');
  await pit.getByRole('button', { name: /^More about/ }).tap();
  await expect(pit).toHaveAttribute('data-open', '');
  await expect(sign).not.toHaveAttribute('data-open', '');
  expect(errors).toEqual([]);
});

test("the warchest opens from the keep and from its button, with the workers' keep rows", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  await campWithPiles(page, errors);
  const camp = page.locator('#screen-camp3d');
  const panel = page.getByRole('dialog', { name: 'Warchest' });

  // The keep.
  const keep = await tapBoxOnScreen(page, 'keep');
  await page.touchscreen.tap(keep.x, keep.y);
  await expect(panel).toBeVisible();
  await expect(camp).toHaveAttribute('data-warchest', 'open');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'warchest');
  // Logs are kept for the workers: + keeps one step more.
  const logRow = panel.locator('.warchest-row-kept').filter({ hasText: 'Log' }).first();
  await expect(logRow).toContainText('Workers keep 0');
  await logRow.getByRole('button', { name: /^Workers keep more/ }).tap();
  await expect(logRow).not.toContainText('Workers keep 0');
  await expect.poll(async () => (await saved(page)).work.minimums?.log ?? 0).toBeGreaterThan(0);
  await panel.getByRole('button', { name: 'Close' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await expect(panel).toBeHidden();

  // The button, top right.
  await page.getByRole('button', { name: 'Open the warchest' }).tap();
  await expect(panel).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  expect(errors).toEqual([]);
});
