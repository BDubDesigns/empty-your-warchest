import { expect, test, type Page } from '@playwright/test';
import { skills } from '../src/data/skills';
import { firemaking } from '../src/data/firemaking';
import { stations } from '../src/data/stations';
import { tuning } from '../src/data/tuning';
import { XpCurve } from '../src/core/xp';
import { testOpensFromCampTwice } from './campVisits';

// CI draws 3D in software: a pixel ratio of 1 keeps it fast enough (this tests the flow, not the
// pixels).
test.use({ deviceScaleFactor: 1 });

const pit = stations.find((station) => station.mechanic === 'firemaking');

/**
 * Opens the fire pit with `staves` staves and `logs` logs in the warchest, at `firemakingXp`.
 */
async function openFirePit(page: Page, staves: number, logs: number, firemakingXp = 0) {
  if (!pit) throw new Error('No firemaking station in data');
  // Every skill in data, so the save fits the data and isn't discarded.
  const xp = Object.fromEntries(
    skills.map((skill) => [skill.id, skill.id === pit.skill ? firemakingXp : 0]),
  );
  await page.addInitScript(
    ({ staves, logs, xp }) => {
      const inventory = [
        ...(logs > 0 ? [{ item: 'log', count: logs }] : []),
        ...(staves > 0 ? [{ item: 'stave', count: staves }] : []),
      ];
      localStorage.setItem(
        'warchest.save',
        JSON.stringify({
          version: 1,
          savedAt: 1,
          state: { inventory, skills: xp, lastSeenAt: Date.now(), done: ['tutorial.woodcutting'] },
        }),
      );
    },
    { staves, logs, xp },
  );
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  const camp = await page.locator('#screen-phaser canvas').boundingBox();
  if (!camp) throw new Error('No camp canvas');
  await page.touchscreen.tap(camp.x + camp.width * pit.camp.x, camp.y + camp.height * pit.camp.y);
  // A station's first visit builds its screen (code, models, shaders), which software 3D in CI
  // can take well over the default 5 s while the loading card shows.
  await expect(page.locator('body')).toHaveAttribute('data-view', `station:${pit.id}`, {
    timeout: 30_000,
  });
}

test('hardens a rack of staves into spears that land in the chest', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openFirePit(page, 6, 4);
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-firemaking', 'plan', { timeout: 20_000 });
  // A log into the first spot, then lay the rack.
  // The hint and the rack-size picker sit on the shared HUD panels, not bare on the scene.
  await expect(page.locator('.fm-hint')).toHaveClass(/ui-hint/);
  await expect(page.locator('.hud-tray.fm-dock .fm-sizes')).toBeVisible();
  const spot = page.getByRole('button', { name: 'Fuel spot 1' });
  await spot.tap();
  await expect(spot).toHaveAttribute('data-logs', '1');
  await page.getByRole('button', { name: 'Lay the rack' }).tap();
  await expect(body).toHaveAttribute('data-firemaking', 'cook');
  // Pull as soon as any stave has hardened: grab the handle and drag it toward you.
  const screen = page.locator('#screen-firemaking3d');
  await expect(screen).toHaveAttribute('data-finishes', /hardened/, { timeout: 60_000 });
  const x = Number(await screen.getAttribute('data-handle-x'));
  const y = Number(await screen.getAttribute('data-handle-y'));
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 5; step++) {
    await page.waitForTimeout(30);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: y + step * 20 }],
    });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(body).toHaveAttribute('data-firemaking', 'done', { timeout: 15_000 });
  await expect(page.locator('.fm-card')).toContainText(/\d+ spears?/, { timeout: 15_000 });
  // The spears pour into the chest.
  await expect(page.locator('.warchest-hud')).toHaveAttribute('data-settled', 'true', {
    timeout: 20_000,
  });
  const spears = Number(await page.locator('.warchest-hud').getAttribute('data-count'));
  expect(spears).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('with no staves the fire pit says so', async ({ page }) => {
  await openFirePit(page, 0, 4);
  await expect(page.locator('.fm-card')).toContainText('No staves', { timeout: 20_000 });
});

test('a level up opens a bigger rack, and a smaller one can still be picked', async ({ page }) => {
  const second = firemaking.rack.sizes[1];
  if (!second) throw new Error('Only one rack size in data');
  const xp = new XpCurve(tuning.xpCurve).xpForLevel(second.level);
  await openFirePit(page, 30, 4, xp);
  await expect(page.locator('body')).toHaveAttribute('data-firemaking', 'plan', {
    timeout: 20_000,
  });
  // The biggest open size is the default.
  const spots = page.locator('.fm-spot');
  await expect(spots).toHaveCount(second.spots);
  const first = firemaking.rack.sizes[0];
  if (!first) throw new Error('No rack sizes in data');
  const smaller = page.getByRole('radio', {
    name: `${String(first.spots * firemaking.rack.stavesPerSpot)}-stave rack`,
    exact: true,
  });
  await smaller.tap();
  await expect(spots).toHaveCount(first.spots);
  await expect(smaller).toHaveAttribute('aria-checked', 'true');
});

// Opened from the 3D camp twice in a row, it stays open and its round starts (#64's white screens).
testOpensFromCampTwice('firemaking');
