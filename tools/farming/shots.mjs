// Screenshots of the farm at a phone's size (Playwright's Pixel 7), to judge its looks (Farming
// 2.0): the field with its signposts, a round at a plot (digging with the pile growing, the boot
// kicking dirt back, the seeds in, covering, sweeping the water half way, the stars), the pin
// picker and a pinned sign, the farm menu, a re-watering, and the farm on the Low tier. Prints what
// each costs to draw (draw calls, triangles, texture MB).
// usage: node tools/farming/shots.mjs <the game's URL, e.g. http://localhost:5173/> <out dir> [level]
//   [name prefix, e.g. v2-]
import { mkdir } from 'node:fs/promises';
import { chromium, devices } from '@playwright/test';

const [url, out, levelArg, prefix = ''] = process.argv.slice(2);
if (!url || !out) throw new Error('usage: node tools/farming/shots.mjs <url> <out dir> [level]');
await mkdir(out, { recursive: true });
const level = Number(levelArg ?? 10);

/** Total XP for `level`, by the curve in src/data/tuning.ts (xpCurve; keep the two the same). */
function xpForLevel(target) {
  const curve = { base: 300, doublingLevels: 7, divisor: 4 };
  let points = 0;
  let xp = 0;
  for (let next = 2; next <= target; next++) {
    const n = next - 1;
    points += Math.floor(n + curve.base * 2 ** (n / curve.doublingLevels));
    xp = Math.floor(points / curve.divisor);
  }
  return xp;
}

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** A phone at the farm on this graphics tier, with seeds, and one plot past half its growing. */
async function openFarm(tier) {
  const page = await browser.newPage({ ...devices['Pixel 7'] });
  page.on('pageerror', (error) => console.error('page error:', error.message));
  await page.addInitScript(
    ({ tier, farmingXp, commandXp }) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      const skills = [
        'woodcutting',
        'splitting',
        'firemaking',
        'command',
        'alchemy',
        'archery',
        'fletching',
        'farming',
      ];
      localStorage.setItem('warchest.graphics', tier);
      // Software-drawn frames are slow (each soaks a tenth of a second where the can is), so the
      // can pours slower here to look like a phone's sweep: wet, a puddle and dry all show.
      localStorage.setItem('warchest.tuning.farming', JSON.stringify({ pourRate: 2 }));
      localStorage.setItem(
        'warchest.save',
        JSON.stringify({
          version: 1,
          savedAt: 1,
          state: {
            inventory: [
              { item: 'woad_seed', count: 12 },
              { item: 'sunflower_seed', count: 7 },
            ],
            skills: {
              ...Object.fromEntries(skills.map((skill) => [skill, 0])),
              farming: farmingXp,
              command: commandXp,
            },
            lastSeenAt: Date.now(),
            work: { crew: {}, carry: {}, minimums: {}, piles: {}, xp: {} },
            farm: {
              minutes: 0,
              plots: [
                {},
                {},
                {},
                {
                  planting: { crop: 'woad', plantedAt: -5.2, seeds: 3, stars: 1, by: 'player' },
                  pin: 'sunflower',
                  worker: true,
                },
              ],
            },
            done: ['tutorial.woodcutting', 'farming.starter.woad', 'farming.starter.sunflower'],
          },
        }),
      );
    },
    { tier, farmingXp: xpForLevel(level), commandXp: xpForLevel(5) },
  );
  await page.goto(url);
  await page.locator('body[data-view=camp]').waitFor({ timeout: 60_000 });
  const camp = await page.locator('#screen-phaser canvas').boundingBox();
  // The farm's place in the camp (src/data/stations.ts, farm.camp).
  await page.touchscreen.tap(camp.x + camp.width * 0.27, camp.y + camp.height * 0.9);
  await page.locator('body[data-farming=farm]').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  return page;
}

const screenOf = (page) => page.locator('#screen-farming3d');

async function shot(page, name, clip) {
  await page.screenshot({ path: `${out}/${prefix}${name}.png`, ...(clip && { clip }) });
  const screen = screenOf(page);
  const [calls, triangles, mb] = await Promise.all(
    ['data-calls', 'data-triangles', 'data-texture-mb'].map((name) => screen.getAttribute(name)),
  );
  console.log(`${name}: ${calls} draw calls, ${triangles} triangles, ${mb} MB of textures`);
}

async function data(page, name) {
  return Number(await screenOf(page).getAttribute(`data-${name}`));
}

/** Where a plot's middle is on the screen. */
async function plotPoint(page, plot) {
  const tag = page.locator(`#screen-farming3d .fa-tag[data-plot="${String(plot)}"]`);
  return {
    x: Number(await tag.getAttribute('data-x')),
    y: Number(await tag.getAttribute('data-y')),
  };
}

async function finger(page) {
  const session = await page.context().newCDPSession(page);
  const send = (type, points) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  return {
    down: (x, y) => send('touchStart', [{ x, y }]),
    move: (x, y) => send('touchMove', [{ x, y }]),
    up: () => send('touchEnd', []),
  };
}

/** Holds a finger down off to the side until `until(screen data)` says so. */
async function holdUntil(page, until, name) {
  const touch = await finger(page);
  const x = await data(page, 'hole-x');
  const y = await data(page, 'hole-y');
  await touch.down(x + 60, y + 30);
  await touch.move(x + 62, y + 30);
  if (name) {
    await page.waitForTimeout(name.after);
    await shot(page, name.name);
  }
  await page.waitForFunction(until, undefined, { timeout: 30_000, polling: 16 });
  await touch.up();
}

/** Sweeps the can over the mound in rows, the stream `lift` px above the finger. */
async function sweep(
  page,
  rows,
  { linger = 0, name, closeUp, lift = 70, upTo = rows, fromRow = 0 } = {},
) {
  const touch = await finger(page);
  const x = await data(page, 'hole-x');
  const y = await data(page, 'hole-y');
  const r = (await data(page, 'mound-px')) * 0.95;
  await touch.down(x - r, y - r * 0.5 + lift);
  for (let row = fromRow; row < upTo; row++) {
    const dy = -r * 0.62 + (row / Math.max(rows - 1, 1)) * r * 1.24;
    const half = Math.sqrt(Math.max(r * r - dy * dy * 1.6, 0));
    const from = row % 2 === 0 ? -half : half;
    // Quick moves: software-drawn frames are slow, and each frame soaks where the can is.
    for (let step = 0; step <= 5; step++) {
      await touch.move(x + from - (from * 2 * step) / 5, y + dy + lift);
    }
  }
  if (linger > 0) {
    await touch.move(x + r * 0.3, y + r * 0.35 + lift);
    await page.waitForTimeout(linger);
  }
  if (name) await shot(page, name);
  if (closeUp) {
    // Wet against dry, close: the mound round the hole, the can moved off it.
    await touch.move(x + r * 2.5, y - r * 2 + lift);
    await page.waitForTimeout(400);
    const half = r * 1.5;
    await shot(page, closeUp, {
      x: x - half,
      y: y - half * 0.8,
      width: half * 2,
      height: half * 1.6,
    });
  }
  await touch.up();
}

// The High tier: a whole round.
const high = await openFarm('high');
await shot(high, 'farm-field');
// Re-water plot 3 (past half its growing).
await high.locator('.fa-rewater[data-plot="3"]').tap();
await high.locator('#screen-farming3d[data-mode=rewater]').waitFor();
await high.waitForTimeout(1500);
await sweep(high, 7, { upTo: 4, linger: 700, name: 'rewater-sweep' });
for (let pass = 0; pass < 5; pass++) {
  if ((await screenOf(high).getAttribute('data-ready')) === 'true') break;
  await sweep(high, 7);
}
await high.locator('#screen-farming3d[data-ready=true]').waitFor({ timeout: 20_000 });
await high.getByRole('button', { name: /Done/ }).tap();
await high.locator('.fa-card').waitFor({ state: 'visible', timeout: 20_000 });
await high.waitForTimeout(900);
await shot(high, 'rewater-card');
await high.getByRole('button', { name: 'Back to the farm' }).tap();
await high.locator('body[data-farming=farm]').waitFor();
await high.waitForTimeout(1200);
const plot = await plotPoint(high, 0);
await high.touchscreen.tap(plot.x, plot.y);
await high.locator('#screen-farming3d[data-phase=dig]').waitFor();
await high.waitForTimeout(1200);
await shot(high, 'dig-ring');
// Dig past the band with the shovel, the pile growing.
await holdUntil(
  high,
  () => {
    const s = document.querySelector('#screen-farming3d').dataset;
    return Number(s.hole) > Number(s.high) + 0.03;
  },
  { name: 'dig-pile-growing', after: 2200 },
);
await high.waitForTimeout(300);
await shot(high, 'dig-overdug');
// The boot: kick it back to just under.
await high.getByRole('button', { name: /Boot/ }).tap();
await holdUntil(
  high,
  () => {
    const s = document.querySelector('#screen-farming3d').dataset;
    return Number(s.hole) <= Number(s.floor) + 0.002;
  },
  { name: 'boot-kick', after: 260 },
);
// The spade into the band.
await high.getByRole('button', { name: /Spade/ }).tap();
await holdUntil(high, () => {
  const s = document.querySelector('#screen-farming3d').dataset;
  return Number(s.hole) >= (Number(s.low) + Number(s.high)) / 2;
});
await high.waitForTimeout(300);
await shot(high, 'dig-in-band');
await high.getByRole('button', { name: /Sow/ }).tap();
await high.locator('#screen-farming3d[data-phase=sow]').waitFor();
const hx = await data(high, 'hole-x');
const hy = await data(high, 'hole-y');
await high.touchscreen.tap(hx + 40, hy);
await high.touchscreen.tap(hx + 40, hy);
await high.waitForTimeout(500);
await shot(high, 'seeds-in');
await high.touchscreen.tap(hx + 40, hy);
await high.locator('#screen-farming3d[data-phase=cover]').waitFor();
// Cover: swipes in from round the rim.
{
  const touch = await finger(high);
  const radius = 150;
  for (let pass = 0; pass < 3; pass++) {
    for (let heap = 0; heap < 8; heap++) {
      const phase = await screenOf(high).getAttribute('data-phase');
      if (phase !== 'cover') break;
      const angle = (heap / 8) * Math.PI * 2 + pass * 0.2;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle) * 0.85;
      await touch.down(hx + dx * radius, hy + dy * radius);
      for (let step = 1; step <= 8; step++) {
        const t = 1 - (step / 8) * 0.9;
        await touch.move(hx + dx * radius * t, hy + dy * radius * t);
        await high.waitForTimeout(25);
      }
      if (pass === 0 && heap === 3) await shot(high, 'cover-half');
      await touch.up();
    }
  }
}
await high.locator('#screen-farming3d[data-phase=water]').waitFor();
await high.waitForTimeout(500);
await shot(high, 'water-start');
// Half a sweep, lingering at the end for a puddle: wet, puddle and dry all show.
await sweep(high, 7, { upTo: 4, linger: 400, name: 'water-sweep-mid', closeUp: 'wet-dry-closeup' });
await sweep(high, 7, { fromRow: 3 });
for (let pass = 0; pass < 4; pass++) {
  if ((await screenOf(high).getAttribute('data-ready')) === 'true') break;
  await sweep(high, 7);
}
await high.locator('#screen-farming3d[data-ready=true]').waitFor({ timeout: 20_000 });
await shot(high, 'water-ready');
await high.getByRole('button', { name: /Done/ }).tap();
await high.locator('.fa-card').waitFor({ state: 'visible', timeout: 20_000 });
await high.waitForTimeout(1200);
await shot(high, 'round-stars');
await high.getByRole('button', { name: 'Back to the farm' }).tap();
await high.locator('body[data-farming=farm]').waitFor();
await high.waitForTimeout(1500);
await shot(high, 'farm-planted');
// Signposts: plot 1's empty, then pinned.
await high.locator('.fa-sign[data-plot="1"]').tap();
await high.waitForTimeout(300);
await shot(high, 'sign-pin-picker');
await high.locator('.fa-pins .fa-seed[data-crop=woad]').tap();
await high.waitForTimeout(400);
await shot(high, 'sign-pinned');
await high.getByRole('button', { name: /Plots/ }).tap();
await high.waitForTimeout(400);
await shot(high, 'farm-menu');
await high.getByRole('button', { name: 'Close' }).tap();
// Skip plot 2.
await high.locator('.fa-skip[data-plot="2"]').tap();
await high.waitForTimeout(600);
await shot(high, 'farm-skipped');
await high.close();

// The Low tier.
const low = await openFarm('low');
await shot(low, 'low-field');
const lowPlot = await plotPoint(low, 0);
await low.touchscreen.tap(lowPlot.x, lowPlot.y);
await low.locator('#screen-farming3d[data-phase=dig]').waitFor();
await low.waitForTimeout(1000);
await holdUntil(
  low,
  () => {
    const s = document.querySelector('#screen-farming3d').dataset;
    return Number(s.hole) > Number(s.low);
  },
  { name: 'low-dig', after: 1800 },
);
await low.close();
await browser.close();
