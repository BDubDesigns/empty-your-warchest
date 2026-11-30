import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { castle } from '../src/data/castle';
import { characters } from '../src/data/characters';
import { siege } from '../src/data/siege';
import { skills } from '../src/data/skills';
import { stations } from '../src/data/stations';
import { testOpensFromCampTwice } from './campVisits';

// CI draws 3D in software: a pixel ratio of 1 keeps it fast enough (this tests the flow, not the
// pixels).
test.use({ deviceScaleFactor: 1 });

const tent = stations.find((station) => station.mechanic === 'siege');
const feel = siege.feel;
/** An aimed volley at Command 1. */
const ballista = siege.weapons.find((weapon) => weapon.id === siege.weapon);
const volley = ballista?.aimed.start ?? 0;

/**
 * Opens the War tent with `spears` spears (and `potions` Sense potions, and `logs` logs) in the
 * warchest, and the siege's feel with `tuning` changed (as Debug's live-tuning sliders leave it).
 */
async function openTent(
  page: Page,
  spears: number,
  potions = 0,
  tuning: Partial<typeof siege.feel> = {},
  logs = 0,
) {
  if (!tent) throw new Error('No siege station in data');
  // Every skill in data at 0, so the save fits the data and isn't discarded.
  const xp = Object.fromEntries(skills.map((skill) => [skill.id, 0]));
  await page.addInitScript(
    ({ count, potions, xp, tuning, logs }) => {
      if (Object.keys(tuning).length > 0) {
        localStorage.setItem('warchest.tuning.siege', JSON.stringify(tuning));
      }
      localStorage.setItem(
        'warchest.save',
        JSON.stringify({
          version: 1,
          savedAt: 1,
          state: {
            inventory: [
              ...(count > 0 ? [{ item: 'spear', count }] : []),
              ...(potions > 0 ? [{ item: 'sense_potion', count: potions }] : []),
              ...(logs > 0 ? [{ item: 'log', count: logs }] : []),
            ],
            skills: xp,
            lastSeenAt: Date.now(),
            done: ['tutorial.woodcutting'],
          },
        }),
      );
    },
    { count: spears, potions, xp, tuning, logs },
  );
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  const camp = await page.locator('#screen-phaser canvas').boundingBox();
  if (!camp) throw new Error('No camp canvas');
  await page.touchscreen.tap(camp.x + camp.width * tent.camp.x, camp.y + camp.height * tent.camp.y);
  // A station's first visit builds its screen (code, models, shaders), which software 3D in CI
  // can take well over the default 5 s while the loading card shows.
  await expect(page.locator('body')).toHaveAttribute('data-view', `station:${tent.id}`, {
    timeout: 30_000,
  });
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'siege3d', {
    timeout: 30_000,
  });
}

test('Siege: the castle from the hill, drag to look, Fire and follow, and Sense', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTent(page, 60, 1);
  // The castle is built (and drawn) first.
  await expect(page.locator('body')).toHaveAttribute('data-siege', 'aim', { timeout: 90_000 });
  // The hint sits on the shared text panel, not bare on the scene.
  await expect(page.locator('.sg-hint')).toHaveClass(/ui-hint/);
  const view = page.locator('#screen-siege3d');
  await expect(view).toHaveAttribute('data-draw-calls', /\d+/, { timeout: 60_000 });
  // Drawn at the phone's graphics tier (CI draws in software, which Auto puts on low).
  await expect(view).toHaveAttribute('data-graphics', /^(high|low)$/);
  await expect(view).toHaveAttribute('data-camera', 'vantage');
  const count = page.locator('#screen-siege3d .warchest-count');
  await expect(count).toHaveText('60');
  await expect(page.getByRole('radio', { name: /Aimed/ })).toContainText(
    `${String(volley)} spears`,
  );
  await expect(page.getByRole('radio', { name: /Barrage/ })).toContainText(
    `${String(volley * (ballista?.barrageTimes ?? 0))} spears`,
  );
  // Every objective listed, each saying where it is from here (in view, a way to turn, or hidden).
  const objectives = page.getByRole('list', { name: 'Objectives' }).getByRole('listitem');
  await expect(objectives).toHaveCount(siege.objectives.count);
  for (const line of await objectives.all()) {
    await expect(line).toHaveAttribute('data-where', /^(|left|right|up|down|hidden)$/);
  }

  // The first spot to start (moving up to the others is its own test).
  const [first] = castle.vantages;
  if (!first) throw new Error('A vantage point needed');
  await expect(view).toHaveAttribute('data-vantage', first.id);
  await expect(page.getByRole('radio', { name: first.name })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  // A drag turns the view under the crosshair (the camera stays where it stands): the aim goes
  // the way the finger does, right and up.
  await expect(page.locator('#screen-siege3d .sg-crosshair')).toBeVisible();
  const aim = async () =>
    ((await view.getAttribute('data-aim')) ?? '0 0').split(' ').map(Number) as [number, number];
  const [x0, y0] = await aim();
  const box = await page.locator('#screen-siege3d .sg-canvas').boundingBox();
  if (!box) throw new Error('No siege canvas');
  const session = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const y = box.y + box.height * 0.6;
  const touch = async (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    points: { x: number; y: number }[],
  ) => {
    // A finger's pace: moves sent in the same instant read as a wild swipe on a GPU-drawn page,
    // and Chrome then swallows the next tap's click (Fire).
    if (type === 'touchMove') await page.waitForTimeout(30);
    await session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  };
  await touch('touchStart', [{ x, y }]);
  for (let step = 1; step <= 5; step++) {
    await touch('touchMove', [{ x: x + step * 8, y: y - step * 4 }]);
  }
  await touch('touchEnd', []);
  const [x1, y1] = await aim();
  const perPx = (first.fov / box.height) * feel.aimPerPx;
  expect(x1).toBeCloseTo(x0 + 40 * perPx, 0);
  expect(y1).toBeCloseTo(y0 + 20 * perPx, 0);
  await expect(view).toHaveAttribute('data-camera', 'vantage');
  // It turns no further than the vantage point lets it: strokes of 300 px leftwards, one more
  // than it takes to reach the limit. (Each touch event waits on a frame, and software 3D in CI
  // draws only a few a first, so the strokes are as few and as coarse as will do.)
  const strokes = Math.ceil((first.yaw + x1) / (300 * perPx)) + 1;
  for (let stroke = 0; stroke < strokes; stroke++) {
    await touch('touchStart', [{ x: x + 150, y }]);
    for (let step = 1; step <= 2; step++) {
      await touch('touchMove', [{ x: x + 150 - step * 150, y }]);
    }
    await touch('touchEnd', []);
  }
  expect((await aim())[0]).toBeCloseTo(-first.yaw, 0);
  // The buttons are still there to use.
  await expect(page.getByRole('radio', { name: first.name })).toBeVisible();
  await expect(objectives.first()).toBeVisible();

  // Fire: an aimed volley, out of the warchest, and the camera goes after its lead spear.
  const fire = page.getByRole('button', { name: 'Fire' });
  await expect(fire).toBeEnabled();
  await fire.tap();
  await expect(view).toHaveAttribute('data-camera', 'follow', { timeout: 20_000 });
  await expect(count).toHaveText(String(60 - volley));
  await expect(view).toHaveAttribute('data-thrown', String(volley));
  await expect(page.locator('#screen-siege3d .sg-crosshair')).toBeHidden();
  // A tap skips back to the vantage point.
  await touch('touchStart', [{ x, y }]);
  await touch('touchEnd', []);
  await expect(view).toHaveAttribute('data-camera', 'vantage', { timeout: 30_000 });
  await expect(page.locator('#screen-siege3d .sg-crosshair')).toBeVisible();

  // A Sense potion: guards in red through walls, counting down.
  const sense = page.getByRole('button', { name: /Sense/ });
  await expect(sense).toHaveText('Sense ×1');
  await sense.tap();
  await expect(sense).toHaveText(/Sense \d+s/);
  await expect(sense).toHaveAttribute('aria-pressed', 'true');

  // The ghost line of the last shot can be turned off, and stays off.
  const ghost = page.getByRole('button', { name: 'Ghost line' });
  await expect(ghost).toHaveAttribute('aria-pressed', 'true');
  await ghost.tap();
  await expect(ghost).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => localStorage.getItem('warchest.siege.ghost'))).toContain('off');

  // Withdraw asks first, and Keep fighting (the safe answer) goes back to the round.
  await page.getByRole('button', { name: 'Withdraw' }).tap();
  const confirm = page.getByRole('alertdialog', { name: 'Withdraw from the siege?' });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Objectives done:');
  await expect(confirm).toContainText('stay in the warchest');
  await expect(confirm.getByRole('button', { name: 'Keep fighting' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Keep fighting' }).tap();
  await expect(confirm).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-siege', 'aim');
  await expect(page.getByRole('button', { name: 'Fire' })).toBeVisible();

  // Confirmed, it ends the round with what's done, on a card.
  await page.getByRole('button', { name: 'Withdraw' }).tap();
  await confirm.getByRole('button', { name: 'Withdraw' }).tap();
  const card = page.locator('#screen-siege3d .sg-card:not(.sg-confirm)');
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card).toContainText('Objectives:');
  await expect(page.locator('body')).toHaveAttribute('data-siege', 'done');

  // It's logged for playtest data.
  await card.getByRole('button', { name: 'Back to camp' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  const download = page.getByRole('button', { name: 'Download logs' });
  const [file] = await Promise.all([page.waitForEvent('download'), download.tap()]);
  const exported = JSON.parse(await readFile(await file.path(), 'utf8')) as {
    events: { type: string; data?: Record<string, unknown> }[];
  };
  const types = exported.events.map((event) => event.type);
  for (const type of [
    'siege.roundStart',
    'siege.throw',
    'siege.look',
    'siege.follow',
    'siege.throwDone',
    'siege.potion',
    'siege.ghost',
    'siege.withdrawAsk',
    'siege.end',
    'siege.cost',
    'graphics.tier',
  ]) {
    expect(types).toContain(type);
  }
  const started = exported.events.find((event) => event.type === 'siege.roundStart');
  expect(started?.data?.feel).toMatchObject({ aimPerPx: feel.aimPerPx });
  // Each guard's look (the new characters, picked from the round's seed).
  const looks = (started?.data?.guards as { look?: string }[]).map((guard) => guard.look);
  expect(looks.length).toBeGreaterThan(0);
  for (const look of looks) expect(characters.guards).toContain(look);
  // Where the bell stands: one of the castle's spots, picked from the seed.
  expect(castle.anchors.bellSpots.map((spot) => spot.id)).toContain(started?.data?.bellSpot);
  expect(started?.data?.bellSpotFrom).toBe('seed');
  // Withdraw asked twice: kept fighting, then confirmed.
  expect(
    exported.events
      .filter((event) => event.type === 'siege.withdrawAsk')
      .map((event) => event.data?.confirmed),
  ).toEqual([false, true]);
  const thrown = exported.events.find((event) => event.type === 'siege.throw');
  expect(thrown?.data).toMatchObject({
    mode: 'aimed',
    spears: volley,
    vantage: first.id,
    power: ballista?.speed,
  });
  expect(thrown?.data?.aim).toMatchObject({ yaw: expect.any(Number), tilt: expect.any(Number) });
  // How far the view was turned for the shot, whether its follow shot was skipped, and what it
  // broke.
  const looked = exported.events.find((event) => event.type === 'siege.look');
  expect(looked?.data).toMatchObject({ vantage: first.id, yaw: -first.yaw });
  expect(exported.events.find((event) => event.type === 'siege.follow')?.data).toMatchObject({
    throw: 1,
    skipped: expect.any(Boolean),
  });
  expect(exported.events.find((event) => event.type === 'siege.throwDone')?.data).toMatchObject({
    throw: 1,
    partsBroken: expect.any(Number),
  });
  expect(exported.events.find((event) => event.type === 'siege.end')?.data).toMatchObject({
    ending: expect.stringMatching(/withdrew|all/),
  });
  expect(errors).toEqual([]);
});

test('Siege: the front spot is locked at first, opens once cleared, is built with logs, and pushed up', async ({
  page,
}) => {
  test.setTimeout(200_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const logs = 120;
  const cost = ballista?.build.count ?? 0;
  await openTent(page, 60, 0, {}, logs);
  await expect(page.locator('body')).toHaveAttribute('data-siege', 'aim', { timeout: 90_000 });
  const view = page.locator('#screen-siege3d');
  await expect(view).toHaveAttribute('data-draw-calls', /\d+/, { timeout: 60_000 });
  const [hill, low] = castle.vantages;
  if (!hill || !low) throw new Error('Two vantage points needed');
  const spot = (name: string) => page.getByRole('radio', { name: new RegExp(`^${name}:`) });
  // On the hill, with the front spot locked, saying what opens it.
  await expect(view).toHaveAttribute('data-vantage', hill.id);
  await expect(spot(hill.name)).toContainText('Here');
  await expect(spot(low.name)).toHaveAttribute('data-status', 'locked');
  await expect(spot(low.name)).toContainText('🔒 Front battlement');
  await expect(view).toHaveAttribute('data-logs', String(logs));
  // A tap on it says what's needed, and stays put.
  await spot(low.name).tap();
  await expect(page.locator('#screen-siege3d .sg-title')).toContainText(`opens ${low.name}`);
  await expect(view).toHaveAttribute('data-vantage', hill.id);

  // Cleared: Debug opens every spot, mid-round (as clearing the front battlement does).
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  const menu = page.getByRole('dialog', { name: 'Debug menu' });
  const setting = menu.locator('.debug-choice', { hasText: 'Siege: spots' });
  await setting.getByRole('button', { name: 'All open', exact: true }).tap();
  await menu.getByRole('button', { name: 'Close' }).tap();
  await expect(spot(low.name)).toHaveAttribute('data-status', 'open');
  await expect(spot(low.name)).toContainText(`Build · ${String(cost)} 🪵`);

  // Building asks first, saying what it takes; Not now takes nothing.
  await spot(low.name).tap();
  const ask = page.getByRole('alertdialog', { name: `Build a ballista at ${low.name}?` });
  await expect(ask).toBeVisible();
  await expect(ask).toContainText(
    `${String(cost)} logs from the warchest (you have ${String(logs)})`,
  );
  await expect(ask.getByRole('button', { name: 'Not now' })).toBeFocused();
  await ask.getByRole('button', { name: 'Not now' }).tap();
  await expect(ask).toBeHidden();
  await expect(view).toHaveAttribute('data-logs', String(logs));
  await expect(view).toHaveAttribute('data-vantage', hill.id);
  // Built: the logs leave the warchest, and your men push it up (a tap skips).
  await spot(low.name).tap();
  await ask.getByRole('button', { name: /^Build/ }).tap();
  await expect(view).toHaveAttribute('data-camera', 'push');
  await expect(view).toHaveAttribute('data-logs', String(logs - cost));
  await expect(page.locator('#screen-siege3d .sg-pushing')).toContainText('tap to skip');
  const box = await page.locator('#screen-siege3d .sg-canvas').boundingBox();
  if (!box) throw new Error('No siege canvas');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  // The camera takes the new spot.
  await expect(view).toHaveAttribute('data-vantage', low.id, { timeout: 20_000 });
  await expect(view).toHaveAttribute('data-camera', 'vantage');
  await expect(spot(low.name)).toHaveAttribute('aria-checked', 'true');
  await expect(spot(hill.name)).toContainText('Ready');
  // Back and forth is free now.
  await spot(hill.name).tap();
  await expect(view).toHaveAttribute('data-vantage', hill.id);
  await spot(low.name).tap();
  await expect(view).toHaveAttribute('data-vantage', low.id);
  await expect(view).toHaveAttribute('data-logs', String(logs - cost));

  // It's logged for playtest data.
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    menu.getByRole('button', { name: 'Download logs' }).tap(),
  ]);
  const exported = JSON.parse(await readFile(await file.path(), 'utf8')) as {
    events: { type: string; data?: Record<string, unknown> }[];
  };
  const builds = exported.events.filter((event) => event.type === 'siege.build');
  expect(builds.map((event) => event.data)).toEqual([
    expect.objectContaining({
      vantage: low.id,
      result: 'built',
      cost,
      had: logs,
      left: logs - cost,
    }),
  ]);
  const types = exported.events.map((event) => event.type);
  for (const type of [
    'siege.spotTap',
    'siege.debugOpenSpots',
    'siege.spotOpen',
    'siege.buildAsk',
    'siege.pushStart',
    'siege.pushEnd',
    'siege.vantage',
  ]) {
    expect(types).toContain(type);
  }
  expect(exported.events.find((event) => event.type === 'siege.pushEnd')?.data).toMatchObject({
    vantage: low.id,
    skipped: true,
  });
  expect(errors).toEqual([]);
});

test('Siege: with no spears in the warchest, it says so', async ({ page }) => {
  test.setTimeout(120_000);
  await openTent(page, 0);
  const card = page.locator('#screen-siege3d .sg-card:not(.sg-confirm)');
  await expect(card).toBeVisible({ timeout: 90_000 });
  await expect(card).toContainText('No spears');
  await card.getByRole('button', { name: 'Back to camp' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
});

test('Siege: a spear alerts the guards, a runner rings the bell, and reinforcements end it', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Debug stands the bell behind the keep, the longest run. Every guard hears the first spear and
  // reacts at once; the runner is quick, and so are the reinforcements (a second of round time: CI
  // draws in software, where round time runs slow).
  await page.addInitScript(() => {
    localStorage.setItem('warchest.siege.bellSpot', 'behind_keep');
  });
  await openTent(page, 60, 0, {
    alertSpearRadius: 500,
    reactSeconds: 0,
    runnerDelaySeconds: 0,
    runnerSpeed: 40,
    reinforcementSeconds: 1,
  });
  await expect(page.locator('body')).toHaveAttribute('data-siege', 'aim', { timeout: 90_000 });
  const view = page.locator('#screen-siege3d');
  await expect(view).toHaveAttribute('data-alarm', 'quiet');
  await page.getByRole('button', { name: 'Fire' }).tap();
  // The bell rings: the time left until reinforcements, at the top.
  await expect(view).toHaveAttribute('data-alarm', 'rang', { timeout: 60_000 });
  const timer = page.getByRole('timer', { name: 'Reinforcements' });
  await expect(timer).toBeVisible();
  await expect(timer).toHaveText(/^Reinforcements in 0:0\d$/);
  // They arrive: the round is lost, and the card says why it got its stars.
  const card = page.locator('#screen-siege3d .sg-card:not(.sg-confirm)');
  await expect(card).toBeVisible({ timeout: 120_000 });
  await expect(card).toContainText('Reinforcements arrived');
  await expect(card).toContainText(/Nothing done: no stars|objectives: 1 star/);
  await expect(card).toContainText('The bell rang');
  expect(errors).toEqual([]);
});

// Opened from the 3D camp twice in a row, it stays open and its round starts (#64's white screens).
testOpensFromCampTwice('siege');
