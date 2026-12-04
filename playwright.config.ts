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
  // qc-kit's e2e-shards reporter splits CI's shards by measured times (PW_TIMINGS) and records
  // them (PW_TIMES_OUT); without those it does nothing.
  reporter: [
    ...(process.env.CI ? [['github'] as const] : []),
    ['list'],
    ['@qcfailed/kit/e2e-shards/reporter'],
  ],
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
    // Local runs draw 3D on the machine's GPU (ANGLE on Vulkan, as the budget phone does): about 5×
    // faster than the software renderer, and a machine with no GPU falls back to software anyway.
    // CI's runners have no GPU and stay in software; PW_SOFTWARE=1 does the same locally.
    ...(!process.env.CI &&
      !process.env.PW_SOFTWARE && {
        launchOptions: {
          args: [
            '--use-angle=vulkan',
            '--enable-features=Vulkan',
            '--ignore-gpu-blocklist',
            '--enable-gpu',
          ],
        },
      }),
    // The Debug button is hidden until five taps in a corner; the specs that open Debug start with
    // it shown, as it's kept on the phone (src/debug/button.ts). debug.spec.ts starts without.
    // Specs that aren't about the camp open their station straight away (e2e/openStation.ts), so
    // they don't wait on the 3D camp, slow in CI's software rendering.
    storageState: {
      cookies: [],
      origins: [
        {
          origin,
          localStorage: [{ name: 'warchest.debugButton', value: 'shown' }],
        },
      ],
    },
  },
  projects: [{ name: 'mobile-chromium', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: `npm run build && npm run preview -- --port ${String(port)} --strictPort`,
    port,
    reuseExistingServer: !process.env.CI,
  },
});
