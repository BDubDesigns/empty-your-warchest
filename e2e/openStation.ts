import { expect, type Page } from '@playwright/test';

/**
 * Opens a station straight away, without the 3D camp: `?station=<id>`, which the app takes only in
 * a browser driven by automation. CI draws 3D in software at a couple of frames a second, so a spec
 * that isn't about the camp doesn't wait on it. Back to camp still builds the camp. The camp's own
 * way in is tested by `goInFromCamp` (campVisits.ts).
 */
export async function openStation(page: Page, station: string): Promise<void> {
  await page.goto(`/?station=${station}`);
  // A station's first visit builds its screen (code, models, shaders), which software 3D in CI
  // can take well over the default 5 s while the loading card shows.
  await expect(page.locator('body')).toHaveAttribute('data-view', `station:${station}`, {
    timeout: 30_000,
  });
}

/**
 * Opens a screen that's quick to draw in CI's software 3D, for Debug to go over: the fletcher's
 * bench (about 35 frames a second there; the 3D camp draws at about 4, the fire pit at 5),
 * straight away, on the Low tier. A slow screen holds up every tap.
 */
export async function openQuiet(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('warchest.graphics', 'low');
  });
  await openStation(page, 'fletchers_bench');
}

/**
 * Back at the camp: the first time, from a station opened straight away, that builds the 3D camp,
 * which takes CI's software rendering a while.
 */
export async function expectAtCamp(page: Page): Promise<void> {
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp', { timeout: 60_000 });
}
