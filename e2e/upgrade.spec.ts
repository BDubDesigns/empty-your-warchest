import { expect, test, type Page } from '@playwright/test';
import { skills } from '../src/data/skills';
import { stationTiers } from '../src/data/stationTiers';
import { tapBoxOnScreen } from './campVisits';

// Station tiers (C2a): a station's camp card shows its next tier's cost and Upgrade, greyed with
// why until it can be paid; Upgrade pays from the warchest, the new building goes up piece by
// piece (a tap puts it up at once), and the station takes a second worker. Pinned to the Low tier,
// the lighter build, as CI draws the 3D camp in software; each case its own test and save.

const workbench = stationTiers.find((entry) => entry.station === 'workbench')?.tiers[1];
if (!workbench) throw new Error('No workbench tier 2 in data');
/** What the workbench's tier 2 costs. */
const cost = workbench.cost ?? [];

/** XP for the level a tier needs (the XP curve's, from data: Splitting 10 is 1154). */
const XP_FOR = { 5: 388, 10: 1154 } as const;

/** A save with `inventory`, Splitting at the workbench's tier 2 level and Command 5 (a free worker). */
async function seed(page: Page, inventory: { item: string; count: number }[]): Promise<void> {
  if (workbench?.level !== 10) throw new Error('The seeded XP is for Splitting 10');
  const xp = Object.fromEntries(skills.map((skill) => [skill.id, 0]));
  xp.splitting = XP_FOR[10];
  xp.command = XP_FOR[5];
  await page.addInitScript(
    ({ xp, inventory }) => {
      localStorage.setItem('warchest.graphics', 'low');
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'warchest.save',
        JSON.stringify({
          version: 1,
          savedAt: 1,
          state: { inventory, skills: xp, lastSeenAt: Date.now(), done: [] },
        }),
      );
    },
    { xp, inventory },
  );
}

/** The camp up, and the workbench's card raised. */
async function openWorkbenchCard(page: Page) {
  await page.goto('/');
  const camp = page.locator('#screen-camp3d');
  await expect(camp).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  const at = await tapBoxOnScreen(page, 'workbench');
  await page.touchscreen.tap(at.x, at.y);
  const sheet = camp.locator('.camp3d-sheet');
  await expect(sheet).toHaveAttribute('data-station', 'workbench');
  await expect(sheet).toHaveAttribute('data-state', 'open');
  return { camp, sheet };
}

test("a station's card greys Upgrade and says why while it can't be paid", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // One log short.
  await seed(
    page,
    cost.map((stack) => ({
      item: stack.item,
      count: stack.item === 'log' ? stack.count - 1 : stack.count,
    })),
  );
  const { sheet } = await openWorkbenchCard(page);
  await expect(sheet).toHaveAttribute('data-tier', '1');
  await expect(sheet).toHaveAttribute('data-slots', '1');
  await expect(sheet.locator('.ui-cost-part[data-short]')).toHaveText([/logs/]);
  await expect(sheet.locator('.ui-cost-note')).toHaveText('Needs more logs');
  await expect(sheet.locator('.camp3d-card-upgrade')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('Upgrade pays, the building goes up (a tap puts it up), and the station takes two', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await seed(
    page,
    cost.map((stack) => ({ ...stack })),
  );
  const { camp, sheet } = await openWorkbenchCard(page);
  await expect(sheet).toHaveAttribute('data-slots', '1');
  // One on already (the starting crew), none more till tier 2.
  await expect(sheet.getByRole('button', { name: 'One worker on' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Upgrade', exact: true }).tap();
  // The card sinks while it goes up; a tap on the camp puts it up at once.
  await expect(camp).toHaveAttribute('data-build', 'assembling', { timeout: 60_000 });
  const canvas = await camp.locator('canvas').boundingBox();
  if (!canvas) throw new Error('No camp canvas');
  await page.touchscreen.tap(canvas.x + canvas.width / 2, canvas.y + canvas.height / 3);
  await expect(camp).toHaveAttribute('data-build', 'done', { timeout: 30_000 });
  // Its card is back, at tier 2, with room for a second worker.
  await expect(sheet).toHaveAttribute('data-station', 'workbench');
  await expect(sheet).toHaveAttribute('data-tier', '2');
  await expect(sheet).toHaveAttribute('data-slots', '2');
  await sheet.getByRole('button', { name: 'One worker on' }).tap();
  await expect(sheet).toHaveAttribute('data-crew', '2');
  // Paid from the warchest, and saved.
  const saved = await page.evaluate(
    () =>
      (
        JSON.parse(localStorage.getItem('warchest.save') ?? '{}') as {
          state: { inventory: { item: string }[]; tiers: Record<string, number> };
        }
      ).state,
  );
  expect(saved.tiers.workbench).toBe(2);
  for (const stack of cost) {
    expect(saved.inventory.some((one) => one.item === stack.item)).toBe(false);
  }
  expect(errors).toEqual([]);
});
