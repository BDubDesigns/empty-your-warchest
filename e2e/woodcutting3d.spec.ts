import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { stations } from '../src/data/stations';
import { testOpensFromCampTwice } from './campVisits';

// CI draws 3D in software: a pixel ratio of 1 keeps it fast enough (this tests the flow, not the
// pixels).
test.use({ deviceScaleFactor: 1 });

const tile = stations.find((station) => station.id === 'tree_line');

async function touch(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  holdMs = 0,
) {
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  // Two moves: each touch event waits on a frame, and software 3D in CI draws only a few a second.
  for (let step = 1; step <= 2; step++) {
    // A finger's pace: moves sent in the same instant read as a wild swipe on a GPU-drawn page, and
    // Chrome then swallows the next tap's click.
    await page.waitForTimeout(30);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: from.x + ((to.x - from.x) * step) / 2, y: from.y + ((to.y - from.y) * step) / 2 },
      ],
    });
  }
  if (holdMs > 0) await page.waitForTimeout(holdMs);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

const phase = (page: Page) => page.evaluate(() => document.body.dataset.woodcutting);
const screen = (page: Page) => page.locator('#screen-wood3d');

/**
 * A fresh game (so the first round is tutorial 1) opened at the tree line, with the simpler trees
 * and no scenery (the detailed ones, and carving them, are slow in software rendering). Chops
 * here are timed by guesswork, so their aim drift is tuned off: a lesson's shot goes where aimed.
 * And one chop fells a tree: how many it took otherwise hung on the round's seed (where each
 * yellow zone lands) and the frame rate (where the marker stops), and in CI's software 3D each
 * chop costs seconds.
 */
async function openTutorial(page: Page) {
  if (!tile) throw new Error('No 3D tree line in data');
  await page.addInitScript(() => {
    localStorage.setItem('warchest.woodcutting.treeStyle', 'kenney');
    localStorage.setItem('warchest.woodcutting.scenery', 'off');
    localStorage.setItem(
      'warchest.tuning.woodcutting',
      JSON.stringify({ goodScatter: 0, glancingScatter: 0, chopPoints: 1 }),
    );
  });
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  const camp = await page.locator('#screen-phaser canvas').boundingBox();
  if (!camp) throw new Error('No camp canvas');
  await page.touchscreen.tap(camp.x + camp.width * tile.camp.x, camp.y + camp.height * tile.camp.y);
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'wood3d', {
    timeout: 30_000,
  });
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'pick', {
    timeout: 20_000,
  });
}

/** Where each standing tree is on screen, as the view publishes it. */
async function treePositions(page: Page) {
  await page.waitForFunction(() => document.getElementById('screen-wood3d')?.dataset.trees);
  return JSON.parse(
    (await page.evaluate(() => document.getElementById('screen-wood3d')?.dataset.trees)) ?? '{}',
  ) as Record<string, [number, number]>;
}

/** Touches `from` and pulls back (away from `toward`, so it falls toward it, or `away` from it). */
async function aim(page: Page, from: string, toward: string, away = false) {
  const positions = await treePositions(page);
  const a = positions[from];
  const b = positions[toward];
  if (!a || !b) throw new Error(`Trees ${from} and ${toward} not on screen`);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const sign = away ? -1 : 1;
  await touch(
    page,
    { x: a[0], y: a[1] },
    {
      x: a[0] - ((b[0] - a[0]) / length) * 60 * sign,
      y: a[1] - ((b[1] - a[1]) / length) * 60 * sign,
    },
  );
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'aim');
}

/** Chop, then chop in the close-up until the tree goes. */
async function chopDown(page: Page) {
  await page.getByRole('button', { name: 'Chop' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'chop');
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('No viewport');
  const grab = { x: viewport.width / 2, y: viewport.height * 0.45 };
  for (let chops = 0; chops < 10 && (await phase(page)) === 'chop'; chops++) {
    await touch(page, grab, { x: grab.x + 60, y: grab.y + 90 }, (chops * 173) % 900);
    // The swing lands a few frames after the finger lifts (round time, which runs slow in
    // software 3D): wait for the tree to go rather than a fixed while, then chop again if not.
    await page
      .waitForFunction(() => document.body.dataset.woodcutting !== 'chop', undefined, {
        timeout: 5_000,
      })
      .catch(() => undefined);
  }
}

test('3D woodcutting: tutorial 1’s first lesson, chop in the close-up, logs to the warchest', async ({
  page,
}) => {
  // Headless browsers render 3D in software, so a full round takes a while.
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTutorial(page);

  // The first lesson: its tree ringed and its line drawn, and its words under the clearing.
  await expect(screen(page)).toHaveAttribute('data-lesson', 'row');
  await expect(page.locator('.w3d-hint')).toContainText('each knocks over the next');
  // The tutorial's scroll: a title card in the middle, then docked under the Chop buttons.
  const banner = page.locator('.scroll-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Chains');
  await expect(banner).toContainText('Tutorial · Lesson 1 of 3');
  await expect(banner).toHaveAttribute('data-place', 'docked', { timeout: 10_000 });
  await aim(page, 'a1', 'a2');
  await expect(screen(page)).toHaveAttribute('data-lined-up', 'true');
  await expect(page.locator('.w3d-hint')).toHaveText(/Lined up/);
  // Docked clear of the aim buttons.
  const buttons = await page.locator('.w3d-aim').boundingBox();
  const docked = await banner.boundingBox();
  if (!buttons || !docked) throw new Error('No aim buttons or banner');
  expect(docked.y).toBeGreaterThanOrEqual(buttons.y + buttons.height);
  await chopDown(page);
  // Software rendering in CI is slow, and a chain takes a while to fall.
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'pick', {
    timeout: 30_000,
  });
  // Passed: on to the angled row.
  await expect(screen(page)).toHaveAttribute('data-lesson', 'angled_row');
  await expect(banner).toContainText('Lesson 2 of 3');

  // The logs pour into the HUD chest, which then shows the warchest's total.
  const chest = page.locator('.warchest-hud');
  await expect(chest).toHaveAttribute('data-settled', 'true', { timeout: 20_000 });
  const shown = await chest.getAttribute('data-count');
  expect(shown).toBe('9');

  // End round, confirmed, ends the round: its card, with no going back to chop more. A tutorial
  // has no par run to watch.
  await page.getByRole('button', { name: 'End round' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End round' }).tap();
  const summary = page.locator('.w3d-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('Round over');
  await expect(summary).toContainText('Tutorial: Chains');
  await expect(summary).toHaveAttribute('data-stars', /[1-3]/);
  await expect(summary.getByRole('button', { name: 'Keep chopping' })).toHaveCount(0);
  await expect(summary.getByRole('button', { name: 'Watch the par run' })).toBeHidden();
  // Next clearing goes straight into a new one, with this screen's and the HUD chest's graphics
  // still alive (giving them back and asking again in the same moment left the screen white).
  // The tutorial isn't finished, so it starts again.
  await summary.getByRole('button', { name: 'Next clearing' }).tap();
  await expect(summary).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'pick');
  await expect(screen(page)).toHaveAttribute('data-lesson', 'row');
  await page.waitForTimeout(500);
  const lost = await page.evaluate(
    () =>
      [...document.querySelectorAll('canvas')].filter((canvas) => {
        const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
        return canvas.checkVisibility() && (gl?.isContextLost() ?? false);
      }).length,
  );
  expect(lost).toBe(0);
  await page.getByRole('button', { name: 'End round' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End round' }).tap();
  await summary.getByRole('button', { name: 'Back to camp' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  await expect(page.getByText(/^Log × \d+$/)).toBeVisible();
  await expect(page.getByText(`Log × ${shown ?? '?'}`)).toBeVisible();
  const download = page.getByRole('button', { name: 'Download logs' });
  await expect(download).toBeEnabled();
  const [file] = await Promise.all([page.waitForEvent('download'), download.tap()]);
  const exported = JSON.parse(await readFile(await file.path(), 'utf8')) as {
    events: { type: string; data?: Record<string, unknown> }[];
  };
  const roundStart = exported.events.find((event) => event.type === 'woodcutting.roundStart');
  expect(roundStart?.data?.view).toBe('3d');
  expect(roundStart?.data?.tutorial).toBe('chains');
  // Each End round ended its round, in the rules' log too.
  const ends = exported.events.filter((event) => event.type === 'woodcutting.roundEnd');
  expect(ends.map((event) => event.data?.reason)).toEqual(['ended', 'ended']);
  const types = exported.events.map((event) => event.type);
  for (const type of [
    'woodcutting.aim',
    'woodcutting.chop',
    'woodcutting.fell',
    'woodcutting.bank',
    'woodcutting.lessonStart',
    'woodcutting.lessonTry',
    'woodcutting.lessonPass',
    'woodcutting3d.endRound',
    'woodcutting3d.perf',
  ]) {
    expect(types).toContain(type);
  }
  expect(errors).toEqual([]);
});

test('a missed tutorial try says so, stands its tree back up and lets you go again', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTutorial(page);
  // Felled away from the row: only a1 goes down.
  await aim(page, 'a1', 'a2', true);
  await expect(screen(page)).toHaveAttribute('data-lined-up', 'false');
  await chopDown(page);
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'retry', {
    timeout: 30_000,
  });
  await expect(page.locator('.w3d-hint')).toHaveText('Not quite! Try again');
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'pick', {
    timeout: 20_000,
  });
  // The same lesson, with a1 standing again and nothing banked.
  await expect(screen(page)).toHaveAttribute('data-lesson', 'row');
  await expect.poll(async () => Object.keys(await treePositions(page))).toContain('a1');
  await expect(page.locator('.warchest-hud')).toHaveAttribute('data-count', '0');
  expect(errors).toEqual([]);
});

// Opened from the 3D camp twice in a row, it stays open and its round starts (#64's white screens).
testOpensFromCampTwice('woodcutting3d');
