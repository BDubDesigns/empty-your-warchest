import { expect, test, type Page } from '@playwright/test';
import { skills } from '../src/data/skills';
import { stations } from '../src/data/stations';

// CI draws 3D in software: a pixel ratio of 1 keeps it fast enough (this tests the flow, not the
// pixels).
test.use({ deviceScaleFactor: 1 });

/** Opens a station from the camp, with this inventory in the warchest. */
async function open(
  page: Page,
  mechanic: string,
  inventory: Record<string, number>,
  /** The siege's feel with these changed, as Debug's live-tuning sliders leave it. */
  tuning: Record<string, number> = {},
) {
  const station = stations.find((entry) => entry.mechanic === mechanic);
  if (!station) throw new Error(`No ${mechanic} station in data`);
  const xp = Object.fromEntries(skills.map((skill) => [skill.id, 0]));
  await page.addInitScript(
    ({ inventory, xp, tuning }) => {
      if (Object.keys(tuning).length > 0) {
        localStorage.setItem('warchest.tuning.siege', JSON.stringify(tuning));
      }
      localStorage.setItem(
        'warchest.save',
        JSON.stringify({
          version: 1,
          savedAt: 1,
          state: {
            inventory: Object.entries(inventory).map(([item, count]) => ({ item, count })),
            skills: xp,
            lastSeenAt: Date.now(),
            done: ['tutorial.woodcutting'],
          },
        }),
      );
    },
    { inventory, xp, tuning },
  );
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  const camp = await page.locator('#screen-phaser canvas').boundingBox();
  if (!camp) throw new Error('No camp canvas');
  await page.touchscreen.tap(
    camp.x + camp.width * station.camp.x,
    camp.y + camp.height * station.camp.y,
  );
  // A station's first visit builds its screen (code, models, shaders), which software 3D in CI
  // can take well over the default 5 s while the loading card shows.
  await expect(page.locator('body')).toHaveAttribute('data-view', `station:${station.id}`, {
    timeout: 30_000,
  });
}

/** Draws back and shoots at the hunting stand. */
async function shoot(page: Page) {
  const box = await page.locator('#screen-archery3d canvas').first().boundingBox();
  if (!box) throw new Error('No archery canvas');
  const x = box.x + box.width / 2;
  const y = box.y + box.height * 0.6;
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 6; step++) {
    await page.waitForTimeout(30);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x - 5, y: y + (140 * step) / 6 }],
    });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

/** Drags an ingredient off its shelf tile into the pot. */
async function dropIn(page: Page, id: string) {
  const tile = await page.locator(`.br-jar[data-ingredient="${id}"]`).boundingBox();
  if (!tile) throw new Error(`No tile for ${id}`);
  const screen = page.locator('#screen-brewing3d');
  const end = {
    x: Number(await screen.getAttribute('data-pot-x')),
    y: Number(await screen.getAttribute('data-pot-y')),
  };
  const start = { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 };
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  for (const t of [0.3, 0.7, 1]) {
    // A finger's pace: moves sent in the same instant read as a wild swipe on a GPU-drawn page,
    // and Chrome then swallows the next tap's click (Back to camp).
    await page.waitForTimeout(30);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t }],
    });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

/**
 * Gets ready to tap Back to camp the moment the first shot is counted, from inside the page: in
 * software rendering a real tap would wait for frames, long enough for the arrow to land first.
 */
const backOnFirstShot = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const screen = document.getElementById('screen-archery3d');
        if (!screen) throw new Error('No archery screen');
        new MutationObserver((_changes, observer) => {
          if (screen.dataset.shots !== '1') return;
          observer.disconnect();
          document.getElementById('back-button')?.click();
          resolve();
        }).observe(screen, { attributes: true });
      }),
  );
const back = (page: Page) => page.getByRole('button', { name: 'Back to camp' });
const card = (page: Page) => page.getByRole('alertdialog', { name: 'Leave this round?' });

test('archery: Back to camp asks while an arrow is in the air, and Keep playing stays', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, 'archery', { fletched_arrow: 20 });
  await expect(page.locator('body')).toHaveAttribute('data-archery', 'hunt', { timeout: 20_000 });
  const tapped = backOnFirstShot(page);
  await shoot(page);
  await tapped;
  await expect(card(page)).toBeVisible();
  await expect(card(page)).toContainText('in the air');
  await expect(card(page).getByRole('button', { name: 'Keep playing' })).toBeFocused();
  // Keep playing: still in the round.
  await card(page).getByRole('button', { name: 'Keep playing' }).tap();
  await expect(card(page)).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-archery', 'hunt');
  await expect(page.locator('body')).toHaveAttribute('data-view', /^station:/);
});

test('brewing: an empty pot still asks, with the plain line', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'brewing', { red_cap: 20, moss: 20, woad: 20, ash: 20 });
  await expect(page.locator('body')).toHaveAttribute('data-brewing', 'brew', { timeout: 20_000 });
  await back(page).tap();
  await expect(card(page)).toBeVisible();
  await expect(card(page)).toContainText('back to the camp');
  await card(page).getByRole('button', { name: 'Keep playing' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', /^station:/);
  await back(page).tap();
  await card(page).getByRole('button', { name: 'Leave' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await expect(card(page)).toBeHidden();
});

test('brewing: Keep playing keeps the pot, Leave goes', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'brewing', { red_cap: 20, moss: 20, woad: 20, ash: 20 });
  const screen = page.locator('#screen-brewing3d');
  await expect(page.locator('body')).toHaveAttribute('data-brewing', 'brew', { timeout: 20_000 });
  await dropIn(page, 'red_cap');
  await expect(screen).toHaveAttribute('data-fill', '1');
  await back(page).tap();
  await expect(card(page)).toContainText('Your brew is lost');
  await card(page).getByRole('button', { name: 'Keep playing' }).tap();
  await expect(card(page)).toBeHidden();
  await expect(screen).toHaveAttribute('data-fill', '1');
  await back(page).tap();
  await card(page).getByRole('button', { name: 'Leave' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
});

test("the phone's back acts like Back to camp", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'brewing', { red_cap: 20, moss: 20, woad: 20, ash: 20 });
  const screen = page.locator('#screen-brewing3d');
  await expect(page.locator('body')).toHaveAttribute('data-brewing', 'brew', { timeout: 20_000 });
  await dropIn(page, 'red_cap');
  await expect(screen).toHaveAttribute('data-fill', '1');
  // Back with something to lose: the same card; the page stays where it is.
  await page.goBack();
  await expect(card(page)).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-view', /^station:/);
  // Back again, with the card up, counts as Keep playing.
  await page.goBack();
  await expect(card(page)).toBeHidden();
  await expect(screen).toHaveAttribute('data-fill', '1');
  // Back, then Leave: at the camp, with no history entry of ours left over.
  await page.goBack();
  await card(page).getByRole('button', { name: 'Leave' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await expect(page.locator('#screen-phaser canvas')).toBeVisible();
  // At the camp, back asks about leaving the game: Stay stays.
  const gameCard = page.getByRole('alertdialog', { name: 'Leave the game?' });
  await page.goBack();
  await expect(gameCard).toBeVisible();
  await gameCard.getByRole('button', { name: 'Stay' }).tap();
  await expect(gameCard).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  // Back again, then back with the card up counts as Stay.
  await page.goBack();
  await expect(gameCard).toBeVisible();
  await page.goBack();
  await expect(gameCard).toBeHidden();
  // Leave goes for real.
  await page.goBack();
  await gameCard.getByRole('button', { name: 'Leave' }).tap();
  await expect.poll(() => page.url()).toBe('about:blank');
});

test("the phone's back with nothing to lose still asks", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'brewing', { red_cap: 20, moss: 20, woad: 20, ash: 20 });
  await expect(page.locator('body')).toHaveAttribute('data-brewing', 'brew', { timeout: 20_000 });
  await page.goBack();
  await expect(card(page)).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-view', /^station:/);
  await card(page).getByRole('button', { name: 'Leave' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await expect(page.locator('#screen-phaser canvas')).toBeVisible();
});

test("woodcutting: the phone's back and End round both ask; the summary's buttons don't", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // CI draws 3D in software: the simpler trees and no outside scenery keep it fast enough.
  await page.addInitScript(() => {
    localStorage.setItem('warchest.woodcutting.treeStyle', 'kenney');
    localStorage.setItem('warchest.woodcutting.scenery', 'off');
  });
  await open(page, 'woodcutting3d', {});
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'pick', {
    timeout: 20_000,
  });
  const endCard = page.getByRole('alertdialog', { name: 'End this round?' });
  const summary = page.locator('.w3d-summary');
  // The phone's back asks instead of ending the round.
  await page.goBack();
  await expect(endCard).toBeVisible();
  await expect(summary).toBeHidden();
  // Back again, with the card up, counts as Keep playing.
  await page.goBack();
  await expect(endCard).toBeHidden();
  await expect(summary).toBeHidden();
  // The on-screen End round asks too.
  await page.getByRole('button', { name: 'End round' }).tap();
  await expect(endCard).toBeVisible();
  await endCard.getByRole('button', { name: 'Keep playing' }).tap();
  await expect(summary).toBeHidden();
  await page.getByRole('button', { name: 'End round' }).tap();
  await endCard.getByRole('button', { name: 'End round' }).tap();
  await expect(summary).toBeVisible();
  // The summary's own button is already a deliberate choice: no second question.
  await summary.getByRole('button', { name: 'Back to camp' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await expect(card(page)).toBeHidden();
});

test('siege: the bell timer stands still while the leave card is up, and runs on after Keep playing', async ({
  page,
}) => {
  test.setTimeout(240_000);
  // A guard rings the bell on the first spear; the reinforcements are far off, so the round
  // doesn't end while it's watched. Debug stands the bell behind the keep: in the open yard (the
  // seed's pick about one round in four) that first spear breaks the bell, which then never rings.
  await page.addInitScript(() => {
    localStorage.setItem('warchest.siege.bellSpot', 'behind_keep');
  });
  await open(
    page,
    'siege',
    { spear: 60 },
    {
      alertSpearRadius: 500,
      reactSeconds: 0,
      runnerDelaySeconds: 0,
      runnerSpeed: 40,
      reinforcementSeconds: 600,
    },
  );
  await expect(page.locator('body')).toHaveAttribute('data-siege', 'aim', { timeout: 90_000 });
  const view = page.locator('#screen-siege3d');
  await page.getByRole('button', { name: 'Fire' }).tap();
  await expect(view).toHaveAttribute('data-alarm', 'rang', { timeout: 60_000 });
  const left = async () => Number(await view.getAttribute('data-reinforcements'));
  /** Waits for the timer to tick down; says how long that took (software 3D runs slow). */
  const tick = async () => {
    const was = await left();
    const started = Date.now();
    await expect.poll(left, { timeout: 60_000 }).toBeLessThan(was);
    return Date.now() - started;
  };
  await tick();
  const gap = await tick();
  await back(page).tap();
  await expect(card(page)).toBeVisible();
  await expect(view).toHaveAttribute('data-paused', '');
  // The frame already in flight when the card opened may still tick it once, so read it now.
  await page.waitForTimeout(300);
  const frozenAt = await left();
  // Long enough for the timer to have dropped twice if it were running.
  await page.waitForTimeout(Math.min(gap * 2.5, 20_000));
  expect(await left()).toBe(frozenAt);
  await card(page).getByRole('button', { name: 'Keep playing' }).tap();
  await expect(card(page)).toBeHidden();
  await expect(view).not.toHaveAttribute('data-paused', '');
  await expect.poll(left, { timeout: 60_000 }).toBeLessThan(frozenAt);
});
