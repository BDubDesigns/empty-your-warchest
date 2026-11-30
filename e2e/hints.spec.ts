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
const ask = (page: Page) =>
  page.locator('.fm-hint-box').getByRole('button', { name: 'Hint', exact: true });
const close = (page: Page) =>
  page.locator('.fm-hint-box').getByRole('button', { name: 'Hide hint' });

/** The wrapped hint's height: it's the same when it's brought back as when it showed first. */
const hintHeight = async (page: Page) => (await hint(page).boundingBox())?.height ?? 0;

/** The rounds the save has counted at each station. */
const savedRounds = (page: Page) =>
  page.evaluate(
    () =>
      (
        JSON.parse(localStorage.getItem('warchest.save') ?? '{}') as {
          state?: { hintRounds?: Record<string, number> };
        }
      ).state?.hintRounds,
  );

test('a station shows its hint in full for its first rounds, with a × and no ?', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openFirePit(page, hints.fadeAfterRounds - 1);
  await expect(hint(page)).toBeVisible();
  await expect(hint(page)).toContainText('Tap a fuel spot');
  await expect(ask(page)).toBeHidden();
  await expect(close(page)).toBeVisible();
  // The × is drawn small, in a touch area of 40 px at least that reaches over the hint's corner.
  const frame = await close(page).evaluate((button) => {
    const rect = button.getBoundingClientRect();
    const inset = Number.parseFloat(getComputedStyle(button, '::before').top);
    return { width: rect.width - 2 * inset, height: rect.height - 2 * inset };
  });
  expect(frame.width).toBeGreaterThanOrEqual(40);
  expect(frame.height).toBeGreaterThanOrEqual(40);
});

test('a tap on the × tucks the hint for the round (its body is touch-through), and the ? brings it back', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openFirePit(page, 0);
  const first = await hintHeight(page);
  expect(first).toBeGreaterThan(0);
  // The ×.
  await close(page).tap();
  await expect(hint(page)).toBeHidden();
  await expect(close(page)).toBeHidden();
  await expect(ask(page)).toBeVisible();
  // The ? brings it back at its full width, with the × and no ? beside it.
  await ask(page).tap();
  await expect(hint(page)).toBeVisible();
  await expect(ask(page)).toBeHidden();
  await expect(close(page)).toBeVisible();
  expect(await hintHeight(page)).toBe(first);
  // The hint's body is touch-through: a tap on it reaches the scene (a canvas gets a pointerdown)
  // and doesn't tuck it. Only the × does.
  await page.evaluate(() => {
    const w = window as unknown as { canvasDowns: number };
    w.canvasDowns = 0;
    for (const canvas of document.querySelectorAll('canvas'))
      canvas.addEventListener('pointerdown', () => (w.canvasDowns += 1));
  });
  const body = await hint(page).boundingBox();
  if (!body) throw new Error('No hint');
  await page.touchscreen.tap(body.x + body.width * 0.3, body.y + body.height / 2);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { canvasDowns: number }).canvasDowns))
    .toBeGreaterThan(0);
  await expect(hint(page)).toBeVisible();
  await expect(ask(page)).toBeHidden();
  await close(page).tap();
  await expect(hint(page)).toBeHidden();
  await expect(ask(page)).toBeVisible();
  expect(errors).toEqual([]);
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
  await expect(ask(page)).toBeHidden();
  await close(page).tap();
  await expect(hint(page)).toBeHidden();
  await expect(ask(page)).toBeVisible();
  // Counted: this round is the next one.
  expect(await savedRounds(page)).toEqual({ firemaking: hints.fadeAfterRounds + 1 });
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
