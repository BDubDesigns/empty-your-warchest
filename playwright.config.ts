import { defineConfig, devices } from '@playwright/test';

const port = 4173;
const origin = `http://localhost:${String(port)}`;

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  // Every test is its own page and save, so CI's shards split by test, not by file: a file of
  // slow 3D tests (camp3d.spec.ts) no longer lands on one shard.
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  // One browser per CI machine: two software-3D browsers on one runner's 4 cores slowed each
  // other's frames, and so every step, 2-3 times over, by what the other happened to run.
  ...(process.env.CI && { workers: 1 }),
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
    // The Debug button is hidden until five taps in a corner; the specs that open Debug start with
    // it shown, as it's kept on the phone (src/debug/button.ts). debug.spec.ts starts without.
    storageState: {
      cookies: [],
      origins: [{ origin, localStorage: [{ name: 'warchest.debugButton', value: 'shown' }] }],
    },
  },
  projects: [{ name: 'mobile-chromium', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: `npm run build && npm run preview -- --port ${String(port)} --strictPort`,
    port,
    reuseExistingServer: !process.env.CI,
  },
});
