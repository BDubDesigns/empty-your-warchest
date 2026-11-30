import { expect, test, type Page } from '@playwright/test';
import { hints } from '../src/data/hints';
import { skills } from '../src/data/skills';
import { stations } from '../src/data/stations';

// CI draws 3D in software: a pixel ratio of 1 keeps it fast enough (this tests the flow, not the
// pixels).
test.use({ deviceScaleFactor: 1 });

const pit = stations.find((station) => station.mechanic === 'firemaking');

/**
 * Opens the fire pit with staves and logs, after `rounds` rounds there, with the Hints setting
 * `setting` (or the default).
 */
async function openFirePit(page: Page, rounds: number, setting?: string) {
  if (!pit) throw new Error('No firemaking station in data');
  const xp = Object.fromEntries(skills.map((skill) => [skill.id, 0]));
  await page.addInitScript(
    ({ rounds, xp, setting }) => {
      localStorage.setItem(
        'warchest.save',
        JSON.stringify({
          version: 1,
          savedAt: 1,
          state: {
            inventory: [
              { item: 'log', count: 4 },
              { item: 'stave', count: 6 },
            ],
            skills: xp,
            lastSeenAt: Date.now(),
            done: ['tutorial.woodcutting'],
            hintRounds: rounds > 0 ? { firemaking: rounds } : {},
          },
        }),
      );
      if (setting) localStorage.setItem('warchest.hints', setting);
    },
    { rounds, xp, setting },
  );
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  const camp = await page.locator('#screen-phaser canvas').boundingBox();
  if (!camp) throw new Error('No camp canvas');
  await page.touchscreen.tap(camp.x + camp.width * pit.camp.x, camp.y + camp.height * pit.camp.y);
  await expect(page.locator('body')).toHaveAttribute('data-view', `station:${pit.id}`, {
    timeout: 30_000,
  });
  await expect(page.locator('body')).toHaveAttribute('data-firemaking', 'plan', {
    timeout: 20_000,
  });
}

const hint = (page: Page) => page.locator('.fm-hint');
const ask = (page: Page) => page.locator('.fm-hint-box').getByRole('button', { name: 'Hint' });

test('a station shows its hint in full for its first rounds, with no ?', async ({ page }) => {
  test.setTimeout(120_000);
  await openFirePit(page, hints.fadeAfterRounds - 1);
  await expect(hint(page)).toBeVisible();
  await expect(hint(page)).toContainText('Tap a fuel spot');
  await expect(ask(page)).toBeHidden();
});

test('after its first rounds the hint waits behind a ?, which brings it back for the round', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openFirePit(page, hints.fadeAfterRounds);
  await expect(ask(page)).toBeVisible();
  await expect(hint(page)).toBeHidden();
  // The ? is a kit button with a full touch area.
  const box = await ask(page).boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
  await ask(page).tap();
  await expect(hint(page)).toBeVisible();
  await expect(ask(page)).toHaveAttribute('aria-pressed', 'true');
  await ask(page).tap();
  await expect(hint(page)).toBeHidden();
  await expect(ask(page)).toHaveAttribute('aria-pressed', 'false');
  // Counted: this round is the next one.
  const saved = await page.evaluate(
    () =>
      (
        JSON.parse(localStorage.getItem('warchest.save') ?? '{}') as {
          state?: { hintRounds?: Record<string, number> };
        }
      ).state?.hintRounds,
  );
  expect(saved).toEqual({ firemaking: hints.fadeAfterRounds + 1 });
  expect(errors).toEqual([]);
});

test('Hints Off tucks it from the first round, and On brings it back at once', async ({ page }) => {
  test.setTimeout(120_000);
  await openFirePit(page, 0, 'off');
  await expect(ask(page)).toBeVisible();
  await expect(hint(page)).toBeHidden();
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  const menu = page.getByRole('dialog', { name: 'Debug menu' });
  const setting = menu.locator('.debug-choice', { hasText: 'Hints' });
  await setting.getByRole('button', { name: 'On', exact: true }).tap();
  await expect(setting.getByRole('button', { name: 'On', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await menu.getByRole('button', { name: 'Close' }).tap();
  await expect(hint(page)).toBeVisible();
  await expect(ask(page)).toBeHidden();
});
