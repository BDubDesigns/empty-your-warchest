// Screenshots of the castle camp (Debug → Options → Camp: 3D) at two phone sizes, on High and Low:
// the default view, and panned to the left, the right and down the path to the farm. Prints what
// each costs to draw (the readout at the bottom).
// usage: node tools/camp/shots.mjs <the game's URL, e.g. http://localhost:5173/> <out dir> [prefix]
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
