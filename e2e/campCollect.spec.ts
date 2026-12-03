import { expect, test, type Page } from '@playwright/test';
import { skills } from '../src/data/skills';
import { flyThroughGate, tapBoxOnScreen } from './campVisits';

// The castle camp's workers (C1c): a bubble over each station with a pile pours it into the
// warchest when tapped; Collect all (under the warchest's button) takes every pile at once; a
// tapped building's card moves its workers on and off and collects too; and the warchest opens
// from the keep or its button, with the workers' "keep" rows. Pinned to the Low tier, as CI draws 3D in software. Each test has its own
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

test("a pile's bubble pours it into the warchest, exactly", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  await campWithPiles(page, errors);
  const before = await saved(page);
  const pile = before.work.piles.workbench ?? [];
  const bubble = page.locator('.camp3d-bubble[data-station="workbench"]');
  await expect(bubble).toHaveAttribute('data-pile', String(total(pile)));
  await expect(bubble).toHaveAttribute('aria-label', /^Collect /);
  // Inside the walls, the outside stations' piles wait in one bubble, on the gate.
  const other = page.locator('.camp3d-bubble[data-station="gate"]');
  await expect(other).toBeVisible();
  await expect(page.locator('.camp3d-bubble[data-station="tree_line"]')).toBeHidden();
  // While it pours, every bubble is out of the way; the piles still waiting come back once it's in.
  // The pour can be over before a check comes round (CI draws slowly), so the page notes, every
  // frame, whether the other bubble was hidden while the pour went on.
  await page.evaluate(() => {
    const camp = document.querySelector<HTMLElement>('#screen-camp3d');
    const layer = camp?.querySelector<HTMLElement>('.camp3d-bubbles');
    const other = camp?.querySelector<HTMLElement>('.camp3d-bubble[data-station="gate"]');
    const seen = { pouring: false, hidden: false };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const look = () => {
      if (layer?.dataset.pouring === 'true') {
        seen.pouring = true;
        if (other && getComputedStyle(other).visibility === 'hidden') seen.hidden = true;
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await bubble.tap();
  const layer = page.locator('#screen-camp3d .camp3d-bubbles');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { seen: unknown }).seen))
    .toEqual({ pouring: true, hidden: true });
  await expect(layer).toHaveAttribute('data-pouring', 'false', { timeout: 15_000 });
  await expect(other).toBeVisible();
  await expect.poll(async () => (await saved(page)).work.piles.workbench).toEqual([]);
  const after = await saved(page);
  for (const stack of pile) {
    const had = before.inventory.find((one) => one.item === stack.item)?.count ?? 0;
    expect(after.inventory.find((one) => one.item === stack.item)?.count).toBe(had + stack.count);
  }
  // Its bubble goes once the pile's gone; the other piles wait.
  await expect(bubble).toHaveAttribute('data-pile', '0');
  await expect(bubble).toBeHidden();
  expect(total(after.work.piles.tree_line)).toBe(total(before.work.piles.tree_line));
  expect(errors).toEqual([]);
});

test('the gate flies out to the outside stations and home, and its bubble pours their piles in', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  await campWithPiles(page, errors);
  const camp = page.locator('#screen-camp3d');
  const outside = ['tree_line', 'hunting_stand', 'farm'];
  const home = page.getByRole('button', { name: 'Back inside the walls' });
  await expect(camp).toHaveAttribute('data-view', 'inside');
  await expect(home).toBeHidden();

  // Out: the outside stations' taps and bubbles, none of the inside ones', and Back inside.
  await flyThroughGate(page, 'outside');
  await expect(home).toBeVisible();
  const taps = () =>
    camp
      .getAttribute('data-taps')
      .then((json) =>
        (JSON.parse(json ?? '[]') as { station: string }[]).map((box) => box.station),
      );
  expect(await taps()).toEqual(expect.arrayContaining(outside));
  expect(await taps()).not.toContain('workbench');
  await expect(page.locator('.camp3d-bubble[data-station="tree_line"]')).toBeVisible();
  await expect(page.locator('.camp3d-bubble[data-station="workbench"]')).toBeHidden();
  // The gate's bubble is the inside view's stand-in for these: out here they have their own.
  await expect(page.locator('.camp3d-bubble[data-station="gate"]')).toBeHidden();

  // Home by Back; a tap mid-flight lands it at once. On bare grass (the woods' corner, the
  // tree line's own taps out of the inside view), as in software drawing the flight can land
  // before the tap comes, which then mustn't hit a bubble or a building.
  await home.tap();
  await expect(camp).toHaveAttribute('data-view', 'flying');
  const canvas = await camp.locator('canvas').boundingBox();
  if (!canvas) throw new Error('No camp canvas');
  await page.touchscreen.tap(canvas.x + 30, canvas.y + canvas.height * 0.85);
  await expect(camp).toHaveAttribute('data-view', 'inside');
  await expect(home).toBeHidden();
  expect(await taps()).toContain('workbench');
  expect(await taps()).not.toContain('tree_line');

  // The gate's bubble takes every outside pile, and no inside one.
  const before = await saved(page);
  const waiting = outside.reduce((sum, station) => sum + total(before.work.piles[station]), 0);
  expect(waiting).toBeGreaterThan(0);
  const gate = page.locator('.camp3d-bubble[data-station="gate"]');
  await expect(gate).toHaveAttribute('data-pile', String(waiting));
  await gate.tap();
  await expect
    .poll(async () => {
      const piles = (await saved(page)).work.piles;
      return outside.map((station) => total(piles[station]));
    })
    .toEqual(outside.map(() => 0));
  const after = await saved(page);
  expect(total(after.work.piles.workbench)).toBe(total(before.work.piles.workbench));
  expect(total(after.inventory)).toBe(total(before.inventory) + waiting);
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

test("a tapped building's card moves its workers on and off, and collects", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  await campWithPiles(page, errors);
  const sheet = page.locator('#screen-camp3d .camp3d-sheet');
  await expect(sheet).toHaveAttribute('data-state', 'shut');
  const at = await tapBoxOnScreen(page, 'workbench');
  await page.touchscreen.tap(at.x, at.y);
  await expect(sheet).toHaveAttribute('data-state', 'open');
  await expect(sheet).toHaveAttribute('data-station', 'workbench');
  const crew = Number(await sheet.getAttribute('data-crew'));
  expect(crew).toBeGreaterThan(0);

  await sheet.getByRole('button', { name: 'One worker off' }).tap();
  await expect(sheet).toHaveAttribute('data-crew', String(crew - 1));
  await expect.poll(async () => (await saved(page)).work.crew.workbench).toBe(crew - 1);
  await sheet.getByRole('button', { name: 'One worker on' }).tap();
  await expect(sheet).toHaveAttribute('data-crew', String(crew));

  // Its Collect takes the pile, as the bubble does.
  expect(total((await saved(page)).work.piles.workbench)).toBeGreaterThan(0);
  await sheet.getByRole('button', { name: /^Collect / }).tap();
  await expect.poll(async () => total((await saved(page)).work.piles.workbench)).toBe(0);
  await expect(sheet.getByRole('button', { name: /^Collect / })).toBeHidden();

  // Another building's tap swaps the card: one at a time.
  const pit = await tapBoxOnScreen(page, 'fire_pit');
  await page.touchscreen.tap(pit.x, pit.y);
  await expect(sheet).toHaveAttribute('data-station', 'fire_pit');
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
