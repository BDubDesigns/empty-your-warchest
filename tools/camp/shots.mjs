// Screenshots of the castle camp (Debug → Options → Camp: 3D) at two phone sizes, on High and Low:
// the default view, zoomed in (the mouse wheel) on the fire pit and the workbench, and panned to
// the left, the right and down the path to the farm. Prints what each costs to draw (the readout
// at the bottom).
// usage: node tools/camp/shots.mjs <the game's URL, e.g. http://localhost:5173/?debug> <out dir> [prefix]
// (?debug shows the Debug button, which LEVEL needs.)
// LEVEL=99: every skill set to that level first (Debug → Skills), for the signs' longest words.
// ZOOM=1: only the default view and the zoomed-in ones (no pans).
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const [url, out, prefix = 'camp-'] = process.argv.slice(2);
if (!url || !out) throw new Error('usage: node tools/camp/shots.mjs <url> <out dir> [prefix]');
await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const sizes = [
  { name: '412', width: 412, height: 915 },
  { name: '360', width: 360, height: 640 },
];
// QUICK=1: only the default view on High at the bigger size (while tuning by eye).
const quick = process.env.QUICK === '1';
const level = process.env.LEVEL;
const zoomOnly = process.env.ZOOM === '1';
for (const tier of quick ? ['high'] : ['high', 'low']) {
  for (const size of quick ? sizes.slice(0, 1) : sizes) {
    const page = await browser.newPage({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    page.on('pageerror', (error) => console.error('page error:', error.message));
    await page.addInitScript((graphics) => {
      localStorage.setItem('warchest.camp', '3d');
      localStorage.setItem('warchest.graphics', graphics);
    }, tier);
    await page.goto(url);
    await page.locator('#screen-camp3d[data-state=ready]').waitFor({ timeout: 120_000 });
    if (level) {
      await page.getByRole('button', { name: 'Open debug menu' }).click();
      const rows = page.locator('.debug-row[data-skill]');
      for (let index = 0; index < (await rows.count()); index++) {
        await rows.nth(index).locator('input').fill(level);
        await rows.nth(index).getByRole('button', { name: 'Set' }).click();
      }
      await page.getByRole('button', { name: 'Close' }).click();
    }
    await page.waitForTimeout(1500);
    const stats = page.locator('.camp3d-stats');
    const shot = async (name) => {
      await page.screenshot({ path: `${out}/${prefix}${tier}-${size.name}-${name}.png` });
      console.log(`${tier} ${size.name} ${name}: ${await stats.textContent()}`);
    };
    await shot('default');
    if (quick) {
      await page.close();
      continue;
    }
    const camp = page.locator('#screen-camp3d');
    // Until the zoom's eased all the way (software drawing runs a few frames a second).
    const settled = async () => {
      let last = '';
      for (let wait = 0; wait < 60; wait++) {
        await page.waitForTimeout(500);
        const zoom = (await camp.getAttribute('data-zoom')) ?? '';
        if (zoom === last) return;
        last = zoom;
      }
    };
    // Wheels in all the way round a station's tap box, shoots, and wheels back out.
    const zoomOn = async (station) => {
      const taps = JSON.parse((await camp.getAttribute('data-taps')) ?? '[]');
      const box = taps.find((one) => one.station === station);
      if (!box) throw new Error(`No tap box for ${station}`);
      await page.mouse.move((box.left + box.right) / 2, (box.top + box.bottom) / 2);
      for (let notch = 0; notch < 20; notch++) {
        await page.mouse.wheel(0, -100);
        // One at a time: Chrome coalesces wheel events that come together.
        await page.waitForTimeout(150);
      }
      await settled();
      await shot(`near-${station}`);
      for (let notch = 0; notch < 30; notch++) await page.mouse.wheel(0, 100);
      await settled();
    };
    // Half way in (a zoom of 0.55, past the signs' near words), a few buildings at once. A
    // wheel's notch is however many pixels the browser makes it, so it wheels until it's there.
    const halfOn = async (station) => {
      const taps = JSON.parse((await camp.getAttribute('data-taps')) ?? '[]');
      const box = taps.find((one) => one.station === station);
      if (!box) throw new Error(`No tap box for ${station}`);
      await page.mouse.move((box.left + box.right) / 2, (box.top + box.bottom) / 2);
      for (let notch = 0; notch < 30; notch++) {
        if (Number(await camp.getAttribute('data-zoom')) <= 0.55) break;
        await page.mouse.wheel(0, -50);
        await settled();
      }
      await shot(`half-${station}`);
      for (let notch = 0; notch < 30; notch++) await page.mouse.wheel(0, 100);
      await settled();
    };
    await zoomOn('fire_pit');
    await zoomOn('workbench');
    await halfOn('fletchers_bench');
    if (zoomOnly) {
      await page.close();
      continue;
    }
    const drag = async (dx, dy) => {
      const x = size.width / 2;
      const y = size.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 12 });
      await page.waitForTimeout(80);
      await page.mouse.up();
      await page.waitForTimeout(1200);
    };
    await drag(size.width * 0.6, 0);
    await shot('left');
    await drag(-size.width * 1.2, 0);
    await shot('right');
    await drag(size.width * 0.6, -size.height * 0.9);
    await shot('down');
    await drag(0, size.height * 2);
    await shot('up');
    await page.close();
  }
}
await browser.close();
