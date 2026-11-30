import { expect, test, type Page } from '@playwright/test';
import { skills } from '../src/data/skills';
import { splitting } from '../src/data/splitting';
import { stations } from '../src/data/stations';
import { testOpensFromCampTwice } from './campVisits';

// CI draws 3D in software: a pixel ratio of 1 keeps it fast enough (this tests the flow, not the
// pixels).
test.use({ deviceScaleFactor: 1 });

const bench = stations.find((station) => station.mechanic === 'splitting');
const feel = splitting.feel;

/** Opens the workbench with `logs` logs in the warchest (and `splittingXp` XP in Splitting). */
async function openWorkbench(page: Page, logs: number, splittingXp = 0) {
  if (!bench) throw new Error('No splitting station in data');
  // Every skill in data at 0, so the save fits the data and isn't discarded.
  const xp = Object.fromEntries(
    skills.map((skill) => [skill.id, skill.id === 'splitting' ? splittingXp : 0]),
  );
  await page.addInitScript(
    ({ count, xp }) => {
      localStorage.setItem(
        'warchest.save',
        JSON.stringify({
          version: 1,
          savedAt: 1,
          state: {
            inventory: count > 0 ? [{ item: 'log', count }] : [],
            skills: xp,
            lastSeenAt: Date.now(),
            done: ['tutorial.woodcutting'],
          },
        }),
      );
    },
    { count: logs, xp },
  );
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  const camp = await page.locator('#screen-phaser canvas').boundingBox();
  if (!camp) throw new Error('No camp canvas');
  await page.touchscreen.tap(
    camp.x + camp.width * bench.camp.x,
    camp.y + camp.height * bench.camp.y,
  );
  // A station's first visit builds its screen (code, models, shaders), which software 3D in CI
  // can take well over the default 5 s while the loading card shows.
  await expect(page.locator('body')).toHaveAttribute('data-view', `station:${bench.id}`, {
    timeout: 30_000,
  });
}

/** One stroke of the pump: a quick swipe down past the stroke, then the finger lifts. */
async function pump(page: Page) {
  const box = await page.locator('#screen-splitting3d .sp-canvas').boundingBox();
  if (!box) throw new Error('No splitting canvas');
  const session = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const y = box.y + box.height * 0.3;
  const steps = 5;
  const travel = feel.pumpTravel * 1.3;
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= steps; step++) {
    await page.waitForTimeout(30);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: y + (travel * step) / steps }],
    });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(150);
}

test('splits a log into staves that land in the chest', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openWorkbench(page, 3);
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-splitting', 'plan', { timeout: 20_000 });
  // Pick the 4-way head, turn the cuts a step, then strike and pump it through.
  const fourWay = page.getByRole('radio', { name: '4-way head', exact: true });
  await fourWay.tap();
  await expect(fourWay).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.sp-sum')).toContainText('4 staves');
  const turn = page.locator('.sp-turn');
  await expect(turn).toHaveText(/^\d+°$/);
  const before = Number((await turn.textContent())?.replace('°', ''));
  await page.getByRole('button', { name: 'Turn the cuts counter-clockwise' }).tap();
  await expect(turn).toHaveText(`${String((before + 1) % 360)}°`);
  await page.getByRole('button', { name: 'Strike', exact: true }).tap();
  await expect(body).toHaveAttribute('data-splitting', 'pump');
  for (let stroke = 0; stroke < feel.pumpsMany + 2; stroke++) {
    if ((await body.getAttribute('data-splitting')) !== 'pump') break;
    await pump(page);
  }
  await expect(body).toHaveAttribute('data-splitting', 'done', { timeout: 15_000 });
  await expect(page.locator('.sp-card')).toContainText(/\d+ staves?( ×\S+)* = \d+/, {
    timeout: 10_000,
  });
  // The staves pour into the chest.
  await expect(page.locator('.warchest-hud')).toHaveAttribute('data-settled', 'true', {
    timeout: 20_000,
  });
  const staves = Number(await page.locator('.warchest-hud').getAttribute('data-count'));
  expect(staves).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

/** Strikes and pumps the head through. */
async function splitThrough(page: Page) {
  const body = page.locator('body');
  await page.getByRole('button', { name: 'Strike', exact: true }).tap();
  await expect(body).toHaveAttribute('data-splitting', 'pump');
  for (let stroke = 0; stroke < feel.pumpsMany + 2; stroke++) {
    if ((await body.getAttribute('data-splitting')) !== 'pump') break;
    await pump(page);
  }
  await expect(body).toHaveAttribute('data-splitting', 'done', { timeout: 15_000 });
}

test('the lightbulb shows the best split, and that log pays no XP', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openWorkbench(page, 3);
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-splitting', 'plan', { timeout: 20_000 });
  const bulb = page.getByRole('button', { name: 'Show the best' });
  await bulb.tap();
  const card = page.getByRole('alertdialog', { name: 'Show the best split?' });
  await expect(card).toContainText("This log won't earn XP or a star bonus.");
  // Keeping on trying leaves the plan alone.
  const worth = await page.locator('#screen-splitting3d').getAttribute('data-worth');
  await card.getByRole('button', { name: 'Keep trying first' }).tap();
  await expect(card).toBeHidden();
  await expect(bulb).toBeEnabled();
  await bulb.tap();
  await card.getByRole('button', { name: 'Show me', exact: true }).tap();
  await expect(card).toBeHidden();
  await expect(page.locator('.sp-star-text')).toContainText('Shown: no XP');
  // On the best, the bulb rests; turn away and it lights again, and snaps back with no ask.
  await expect(bulb).toBeDisabled();
  const bestTurn = await page.locator('.sp-turn').textContent();
  await page.getByRole('button', { name: 'Turn the cuts clockwise' }).tap();
  await expect(bulb).toBeEnabled();
  await bulb.tap();
  await expect(card).toBeHidden();
  await expect(page.locator('.sp-turn')).toHaveText(bestTurn ?? '');
  await expect(bulb).toBeDisabled();
  expect(
    Number(await page.locator('#screen-splitting3d').getAttribute('data-worth')),
  ).toBeGreaterThan(Number(worth));
  await splitThrough(page);
  await expect(page.locator('.sp-card')).toContainText('Shown: no XP', { timeout: 10_000 });
  await expect(page.locator('.sp-card .reveal-best')).toBeHidden();
  expect(errors).toEqual([]);
});

test('after a split under 3 stars the result shows the best and a ghost of it', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openWorkbench(page, 3);
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-splitting', 'plan', { timeout: 20_000 });
  // A log starts well short of its best, so striking at once is under 3 stars.
  await splitThrough(page);
  const best = page.locator('.sp-card .reveal-best');
  await expect(best).toContainText(/Best: \d+ staves? with the \d+-way/, { timeout: 10_000 });
  await best.getByRole('button', { name: 'Show me' }).tap();
  await expect(page.locator('.sp-ghost')).toBeVisible();
  await expect(page.locator('.sp-card')).toBeHidden();
  await page.locator('.sp-ghost').getByRole('button', { name: 'Done' }).tap();
  await expect(page.locator('.sp-ghost')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Next log' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('with no logs the workbench says so', async ({ page }) => {
  await openWorkbench(page, 0);
  await expect(page.locator('.sp-card')).toContainText('No logs', { timeout: 20_000 });
});

test('the head picker sits on a panel whose scroll bar shows once the row overflows', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // A few heads fit: the panel is there, the scroll bar is not.
  await openWorkbench(page, 3);
  await expect(page.locator('body')).toHaveAttribute('data-splitting', 'plan', {
    timeout: 20_000,
  });
  await expect(page.locator('.hud-tray')).toBeVisible();
  await expect(page.locator('.hud-tray-track')).toBeHidden();
  expect(errors).toEqual([]);
});

test('with many heads open the scroll bar shows and its thumb follows the swipe', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openWorkbench(page, 3, 1_000_000_000);
  await expect(page.locator('body')).toHaveAttribute('data-splitting', 'plan', {
    timeout: 20_000,
  });
  const track = page.locator('.hud-tray-track');
  const thumb = page.locator('.hud-tray-thumb');
  await expect(page.locator('.hud-tray')).toBeVisible();
  await expect(track).toBeVisible();
  await expect(thumb).toBeVisible();
  // Back to the start (the row opens centred on the chosen head), then to the far end.
  await page.locator('.sp-heads').evaluate((heads) => {
    heads.scrollLeft = 0;
  });
  const trackBox = await track.boundingBox();
  if (!trackBox) throw new Error('No scroll bar');
  // The thumb is the visible share, so narrower than the track, and rests at its left end.
  await expect
    .poll(async () => (await thumb.boundingBox())?.x ?? 99999)
    .toBeLessThan(trackBox.x + 2);
  const start = await thumb.boundingBox();
  if (!start) throw new Error('No thumb');
  expect(start.width).toBeLessThan(trackBox.width - 10);
  await page.locator('.sp-heads').evaluate((heads) => {
    heads.scrollLeft = heads.scrollWidth;
  });
  await expect.poll(async () => (await thumb.boundingBox())?.x ?? 0).toBeGreaterThan(start.x + 10);
  const end = await thumb.boundingBox();
  if (!end) throw new Error('No thumb');
  // At the far end the thumb reaches the track's right end.
  expect(end.x + end.width).toBeGreaterThan(trackBox.x + trackBox.width - 2);
  expect(errors).toEqual([]);
});

// The practice log's lesson never fades by itself, but its × hides it (Brandon, Nov 29: a lesson
// repeats too), and the ? brings it back. A warning has no ×.
test("the practice log's lesson can be closed with its ×, and the ? brings it back", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openWorkbench(page, 3);
  const hint = page.locator('.sp-hint');
  const box = page.locator('.sp-hint-box');
  await expect(hint).toContainText('run one through the rot', { timeout: 20_000 });
  await box.getByRole('button', { name: 'Hide hint' }).tap();
  await expect(hint).toBeHidden();
  const ask = box.getByRole('button', { name: 'Hint', exact: true });
  await expect(ask).toBeVisible();
  await ask.tap();
  await expect(hint).toContainText('run one through the rot');
  await expect(box.getByRole('button', { name: 'Hide hint' })).toBeVisible();
});

// Opened from the 3D camp twice in a row, it stays open and its round starts (#64's white screens).
testOpensFromCampTwice('splitting');
