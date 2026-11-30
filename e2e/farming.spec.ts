import { readFile } from 'node:fs/promises';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { farming } from '../src/data/farming';
import { skills } from '../src/data/skills';
import { stations } from '../src/data/stations';
import { testOpensFromCampTwice } from './campVisits';

// CI draws 3D in software: a pixel ratio of 1 keeps it fast enough (this tests the flow, not the
// pixels).
test.use({ deviceScaleFactor: 1 });

const farm = stations.find((station) => station.mechanic === 'farming');
const woad = farming.crops.find((crop) => crop.id === 'woad');

/** The saved game, as the page has it. */
function saved(page: Page) {
  return page.evaluate(
    () =>
      (
        JSON.parse(localStorage.getItem('warchest.save') ?? '{}') as {
          state: { inventory: { item: string; count: number }[] };
        }
      ).state,
  );
}

const screenOf = (page: Page) => page.locator('#screen-farming3d');

/** A number the farm's screen shows in a data attribute. */
async function data(page: Page, name: string) {
  return Number(await screenOf(page).getAttribute(`data-${name}`));
}

/** Where a plot's middle is on the screen (its tag says, in CSS px of the farm's screen). */
async function plotPoint(page: Page, plot: number) {
  const tag = page.locator(`#screen-farming3d .fa-tag[data-plot="${String(plot)}"]`);
  const box = await screenOf(page).boundingBox();
  const x = Number(await tag.getAttribute('data-x'));
  const y = Number(await tag.getAttribute('data-y'));
  return { x: (box?.x ?? 0) + x, y: (box?.y ?? 0) + y };
}

/** The round's hole on the screen, and the mound's radius there (CSS px). */
async function holePoint(page: Page) {
  const box = await screenOf(page).boundingBox();
  return {
    x: (box?.x ?? 0) + (await data(page, 'hole-x')),
    y: (box?.y ?? 0) + (await data(page, 'hole-y')),
    r: await data(page, 'mound-px'),
  };
}

function touches(session: CDPSession) {
  const send = async (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    points: { x: number; y: number }[],
  ) => {
    // A finger's pace: moves sent in the same instant read as a wild swipe on a GPU-drawn page,
    // and Chrome then swallows the next tap's click.
    if (type === 'touchMove') await new Promise((done) => setTimeout(done, 30));
    await session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  };
  return {
    down: (x: number, y: number) => send('touchStart', [{ x, y }]),
    move: (x: number, y: number) => send('touchMove', [{ x, y }]),
    up: () => send('touchEnd', []),
  };
}

/** A finger dragged through `points`, a few moves between each. */
async function swipe(session: CDPSession, page: Page, points: { x: number; y: number }[]) {
  const [first, ...rest] = points;
  if (!first) return;
  const touch = touches(session);
  await touch.down(first.x, first.y);
  let from = first;
  for (const to of rest) {
    for (let step = 1; step <= 5; step++) {
      await touch.move(
        from.x + ((to.x - from.x) * step) / 5,
        from.y + ((to.y - from.y) * step) / 5,
      );
      await page.waitForTimeout(20);
    }
    from = to;
  }
  await touch.up();
}

/** The hole as the screen's data has it, read in one round trip. */
function holeNow(page: Page) {
  return screenOf(page).evaluate((screen) => {
    const read = (name: string) => Number(screen.dataset[name]);
    return { size: read('hole'), low: read('low'), high: read('high'), floor: read('floor') };
  });
}

/**
 * Holds a finger down beside the hole until the hole's size (data-hole) passes `until`. It digs
 * on while the test reads, so use it only where running past the mark is harmless (the shovel
 * past the band, the boot down to its floor).
 */
async function holdUntil(
  session: CDPSession,
  page: Page,
  until: (hole: { size: number; low: number; high: number; floor: number }) => boolean,
) {
  const touch = touches(session);
  const hole = await holePoint(page);
  await touch.down(hole.x + 60, hole.y + 20);
  await touch.move(hole.x + 61, hole.y + 20);
  await expect
    .poll(async () => until(await holeNow(page)), { timeout: 30_000, intervals: [30] })
    .toBe(true);
  await touch.up();
}

/**
 * Digs in short presses until the hole passes `until`, reading it with the finger up, so the
 * hole can only grow by one press (a frame or two) past the mark however slow the machine is. A
 * hold read while digging overshot the spade's band on a loaded CI runner: each read takes long
 * enough there for seconds of digging to go by before the finger lifts.
 */
async function pressUntil(
  session: CDPSession,
  page: Page,
  until: (hole: { size: number; low: number; high: number; floor: number }) => boolean,
) {
  const touch = touches(session);
  const point = await holePoint(page);
  await expect
    .poll(
      async () => {
        if (until(await holeNow(page))) return true;
        await touch.down(point.x + 60, point.y + 20);
        await touch.move(point.x + 61, point.y + 20);
        await page.waitForTimeout(60);
        await touch.up();
        return until(await holeNow(page));
      },
      { timeout: 60_000, intervals: [0] },
    )
    .toBe(true);
}

test('plants a plot through the whole round, skips another, and harvests both', async ({
  page,
}) => {
  test.setTimeout(180_000);
  if (!farm || !woad) throw new Error('No farm or woad in data');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Every skill in data, so the save fits the data and isn't discarded. No seeds: the starter pack.
  const xp = Object.fromEntries(skills.map((skill) => [skill.id, 0]));
  await page.addInitScript((xp) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(
      'warchest.save',
      JSON.stringify({
        version: 1,
        savedAt: 1,
        state: {
          inventory: [],
          skills: xp,
          lastSeenAt: Date.now(),
          done: ['tutorial.woodcutting'],
        },
      }),
    );
  }, xp);
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  const camp = await page.locator('#screen-phaser canvas').boundingBox();
  if (!camp) throw new Error('No camp canvas');
  await page.touchscreen.tap(camp.x + camp.width * farm.camp.x, camp.y + camp.height * farm.camp.y);
  await expect(page.locator('body')).toHaveAttribute('data-view', `station:${farm.id}`);
  await expect(page.locator('body')).toHaveAttribute('data-farming', 'farm', { timeout: 20_000 });
  const screen = screenOf(page);
  const seed = page.locator('.fa-seed[data-crop="woad"]');
  // The starter pack.
  await expect(seed).toContainText(`· ${String(woad.starter)}`);
  await seed.tap();
  const session = await page.context().newCDPSession(page);

  // A round at plot 0: tap it, and the camera comes down to dig.
  const first = await plotPoint(page, 0);
  await page.touchscreen.tap(first.x, first.y);
  await expect(screen).toHaveAttribute('data-phase', 'dig', { timeout: 10_000 });
  await page.waitForTimeout(800);
  // Dig past the ring with the shovel, kick it back with the boot, then the spade into the band.
  await holdUntil(session, page, (hole) => hole.size > hole.high + 0.01);
  await page.getByRole('button', { name: /Boot/ }).tap();
  await expect(screen).toHaveAttribute('data-tool', 'boot');
  await holdUntil(session, page, (hole) => hole.size <= hole.floor + 0.001);
  expect(await data(page, 'hole')).toBeLessThan(await data(page, 'low'));
  await page.getByRole('button', { name: /Spade/ }).tap();
  await expect(screen).toHaveAttribute('data-tool', 'spade');
  // Into the band, a little past its near edge, in presses that can't run past it.
  await pressUntil(session, page, (hole) => hole.size >= hole.low + (hole.high - hole.low) * 0.2);
  const dug = await holeNow(page);
  expect(dug.size).toBeLessThan(dug.high);
  await page.getByRole('button', { name: /Sow/ }).tap();
  await expect(screen).toHaveAttribute('data-phase', 'sow');
  // One seed a hole at level 1.
  const hole = await holePoint(page);
  await page.touchscreen.tap(hole.x + 30, hole.y);
  await expect(screen).toHaveAttribute('data-phase', 'cover');
  // Swipe the dug dirt back in from all round the rim.
  for (let pass = 0; pass < 4; pass++) {
    for (let heap = 0; heap < 8; heap++) {
      if ((await screen.getAttribute('data-phase')) !== 'cover') break;
      const angle = (heap / 8) * Math.PI * 2 + pass * 0.2;
      const out = { x: Math.cos(angle) * 150, y: Math.sin(angle) * 120 };
      await swipe(session, page, [
        { x: hole.x + out.x, y: hole.y + out.y },
        { x: hole.x + out.x * 0.1, y: hole.y + out.y * 0.1 },
      ]);
    }
  }
  await expect(screen).toHaveAttribute('data-phase', 'water');
  // Sweep the can over the mound, row by row, until enough is wet to finish.
  const mound = await holePoint(page);
  const touch = touches(session);
  const lift = farming.feel.liftPx;
  for (let pass = 0; pass < 6; pass++) {
    if ((await screen.getAttribute('data-ready')) === 'true') break;
    await touch.down(mound.x - mound.r, mound.y - mound.r * 0.6 + lift);
    for (let row = 0; row < 7; row++) {
      const dy = -mound.r * 0.65 + (row / 6) * mound.r * 1.3;
      const half = Math.sqrt(Math.max(mound.r * mound.r - dy * dy, 0));
      const from = row % 2 === 0 ? -half : half;
      for (let step = 0; step <= 10; step++) {
        await touch.move(mound.x + from - (from * 2 * step) / 10, mound.y + dy + lift);
        await page.waitForTimeout(16);
      }
    }
    await touch.up();
  }
  await expect(screen).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.getByRole('button', { name: /Done/ }).tap();
  await expect(page.locator('.fa-card')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.fa-card')).toContainText('The hole was just right');
  const stars = Number(await screen.getAttribute('data-stars'));
  expect(stars).toBeGreaterThanOrEqual(2);
  await page.getByRole('button', { name: 'Back to the farm' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-farming', 'farm');
  const planted = screen.locator('.fa-tag[data-plot="0"]');
  await expect(planted).toHaveAttribute('data-crop', 'woad');
  await expect(planted).toHaveAttribute('data-stars', String(stars));

  // Skip plot 1: planted at once, at 1 star.
  await page.locator('.fa-skip[data-plot="1"]').tap();
  const skipped = screen.locator('.fa-tag[data-plot="1"]');
  await expect(skipped).toHaveAttribute('data-crop', 'woad');
  await expect(skipped).toHaveAttribute('data-stars', '1');
  await expect(seed).toContainText(`· ${String(woad.starter - 2)}`);

  // Time passes (Debug → +30 min counts as time away, which the crops grow on).
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  await page.getByRole('button', { name: '+30 min' }).tap();
  await page.getByRole('button', { name: 'Close' }).tap();
  for (const tag of [planted, skipped]) await expect(tag).toHaveAttribute('data-ripe', 'true');

  // Harvest both with one swipe: a woad a seed, into the warchest.
  const second = await plotPoint(page, 1);
  await swipe(session, page, [first, second]);
  await expect(screen).toHaveAttribute('data-ripe', '0');
  await expect
    .poll(async () => (await saved(page)).inventory.find((stack) => stack.item === 'woad')?.count)
    .toBe(2 * woad.yield);

  // The logs have every step of the round, the skip, growth's end and the harvests.
  await page.getByRole('button', { name: 'Back to camp' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Leave' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download logs' }).tap(),
  ]);
  const exported = JSON.parse(await readFile(await file.path(), 'utf8')) as {
    events: { type: string; data?: Record<string, unknown> }[];
  };
  const of = (type: string) => exported.events.filter((event) => event.type === type);
  expect(of('farming.starter')).toHaveLength(2);
  expect(of('farming.roundStart')[0]?.data?.feel).toBeDefined();
  for (const type of [
    'farming.dig',
    'farming.tool',
    'farming.kick',
    'farming.hole',
    'farming.sow',
    'farming.cover',
    'farming.water',
  ]) {
    expect(of(type).length, type).toBeGreaterThan(0);
  }
  expect(of('farming.hole')[0]?.data).toMatchObject({ inBand: true });
  expect(of('farming.stars')[0]?.data).toMatchObject({ stars });
  expect(of('farming.plant')).toHaveLength(2);
  expect(of('farming.skip')).toHaveLength(1);
  expect(of('farming.ripe')).toHaveLength(2);
  expect(of('farming.harvest')).toHaveLength(2);
  expect(errors).toEqual([]);
});

// Opened from the 3D camp twice in a row, it stays open and its round starts (#64's white screens).
testOpensFromCampTwice('farming');
