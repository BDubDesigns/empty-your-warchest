import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { XpCurve } from '../src/core/xp';
import { levelUps } from '../src/data/levelUps';
import { skills } from '../src/data/skills';
import { stations } from '../src/data/stations';
import { tuning } from '../src/data/tuning';

// CI draws 3D in software: a pixel ratio of 1 keeps it fast enough (this tests the flow, not the
// pixels).
test.use({ deviceScaleFactor: 1 });

const bench = stations.find((station) => station.mechanic === 'fletching');
const curve = new XpCurve(tuning.xpCurve);
/** Fletching's first level with an unlock. */
const unlockLevel = Math.min(
  ...levelUps.unlocks.fletching.flatMap((entry) => ('level' in entry ? [entry.level] : [])),
);
/** Set LEVEL_REVEAL_SHOTS to a folder to save screenshots of the reveal there. */
const shots = process.env.LEVEL_REVEAL_SHOTS;

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

/** Opens the fletcher's bench with one stave, one XP short of `level`, on a graphics tier. */
async function openBenchShortOf(page: Page, level: number, graphics = 'high') {
  if (!bench) throw new Error('No fletching station in data');
  // Every skill in data, so the save fits the data and isn't discarded.
  const xp = Object.fromEntries(skills.map((skill) => [skill.id, 0]));
  xp.fletching = curve.xpForLevel(level) - 1;
  await page.addInitScript(
    ({ xp, graphics }) => {
      localStorage.setItem('warchest.graphics', graphics);
      localStorage.setItem(
        'warchest.save',
        JSON.stringify({
          version: 1,
          savedAt: 1,
          state: {
            inventory: [{ item: 'stave', count: 1 }],
            skills: xp,
            lastSeenAt: Date.now(),
            done: ['tutorial.woodcutting'],
          },
        }),
      );
    },
    { xp, graphics },
  );
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  const camp = await page.locator('#screen-phaser canvas').boundingBox();
  if (!camp) throw new Error('No camp canvas');
  await page.touchscreen.tap(
    camp.x + camp.width * bench.camp.x,
    camp.y + camp.height * bench.camp.y,
  );
  await expect(page.locator('body')).toHaveAttribute('data-fletching', 'make', { timeout: 20_000 });
}

interface Logged {
  type: string;
  data?: Record<string, unknown>;
}

test('a round that reaches a level with unlocks reveals them, once, after the round', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openBenchShortOf(page, unlockLevel);
  const reveal = page.locator('.lr-layer');
  // A bare arrow's XP is the last one short.
  await page.getByRole('button', { name: 'Bare' }).tap();
  await expect(page.locator('.fl-card')).toBeVisible({ timeout: 10_000 });
  // Over the round's card, never before it.
  await expect(reveal).toBeVisible();
  await expect(reveal).toHaveAttribute('data-level', String(unlockLevel));
  await expect(reveal.locator('.lr-title')).toHaveText(`Fletching ${String(unlockLevel)}!`);
  // The unlocks drip in, then the confirm button.
  await expect(reveal).toHaveAttribute('data-state', 'ready', { timeout: 5_000 });
  await expect(reveal.locator('.lr-unlock.lr-in')).toHaveCount(1);
  await expect(reveal.locator('.lr-unlock')).toContainText('2 arrows');
  const button = reveal.getByRole('button');
  await expect(button).toBeVisible();
  await page.waitForTimeout(400);
  await button.tap();
  await expect(reveal).toBeHidden();
  await expect(page.locator('.fl-card')).toBeVisible();

  // Once only: back to camp and in again shows no card.
  await page.locator('.fl-card').getByRole('button', { name: 'Back to camp' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'camp');
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download logs' }).tap(),
  ]);
  const exported = JSON.parse(await readFile(await file.path(), 'utf8')) as { events: Logged[] };
  const show = exported.events.filter((event) => event.type === 'levelReveal.show');
  expect(show).toHaveLength(1);
  expect(show[0]?.data).toMatchObject({ skill: 'fletching', level: unlockLevel, preview: false });
  expect(show[0]?.data?.unlocks).toEqual([expect.stringContaining('2 arrows')]);
  const confirm = exported.events.filter((event) => event.type === 'levelReveal.confirm');
  expect(confirm[0]?.data).toMatchObject({ skill: 'fletching', level: unlockLevel });
  const saved = await page.evaluate(() => localStorage.getItem('warchest.save'));
  const savedFile = JSON.parse(saved ?? '{}') as { state: { revealed: Record<string, number> } };
  expect(savedFile.state.revealed.fletching).toBe(unlockLevel);
  expect(errors).toEqual([]);
});

// High previews Command (two unlocks a level, so there's a drip to see), Low woodcutting.
const previews = [
  { tier: 'high', skill: 'command', from: 5, to: 10 },
  { tier: 'low', skill: 'woodcutting', from: 15, to: 20 },
];

for (const { tier, skill, from, to } of previews) {
  test(`Debug previews a two-level jump: taps wait out each card's cooldown (${tier})`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await openBenchShortOf(page, 2, tier);
    await page.getByRole('button', { name: 'Open debug menu' }).tap();
    await page.getByRole('combobox', { name: 'Reveal skill' }).selectOption(skill);
    await page.getByRole('combobox', { name: 'Reveal from level' }).selectOption(String(from));
    await page.getByRole('combobox', { name: 'Reveal to level' }).selectOption(String(to));
    // Taps on the button and off the card, early in the first card's cooldown, do nothing. Timed
    // in the page, from the moment it shows, so a slow machine can't let the cooldown end first.
    const tapped = page.evaluate(
      (ms) =>
        new Promise<string>((resolve) => {
          const layer = document.querySelector<HTMLElement>('.lr-layer');
          if (!layer) throw new Error('No reveal layer');
          const watch = new MutationObserver(() => {
            if (layer.hidden) return;
            watch.disconnect();
            window.setTimeout(() => {
              const state = layer.dataset.state ?? '';
              layer.querySelector<HTMLElement>('.lr-confirm')?.click();
              layer.click();
              resolve(state);
            }, ms);
          });
          watch.observe(layer, { attributes: true });
        }),
      levelUps.reveal.burst * 1000,
    );
    await page.getByRole('button', { name: 'Preview level-up reveal' }).tap();
    const reveal = page.locator('.lr-layer');
    const button = reveal.locator('.lr-confirm');
    expect(await tapped).not.toBe('ready');
    await expect(reveal).toHaveAttribute('data-level', String(from));
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(reveal).toHaveAttribute('data-tier', tier);
    await expect(reveal.locator('.lr-rays')).toBeVisible({ visible: tier === 'high' });
    await expect(reveal.locator('.lr-page')).toHaveText('1 of 2');
    // The cooldown ends as the last unlock lands.
    await expect(reveal).toHaveAttribute('data-state', 'ready', { timeout: 5_000 });
    await expect(button).toHaveAttribute('aria-disabled', 'false');
    await expect(reveal.locator('.lr-unlock.lr-in')).toHaveCount(
      await reveal.locator('.lr-unlock').count(),
    );
    await page.waitForTimeout(levelUps.reveal.shine * 500);
    await shot(page, `${tier}-3-ready`);
    // Ready, taps on the backdrop and on the card still don't confirm: they nudge the button.
    const layerBox = await reveal.boundingBox();
    if (!layerBox) throw new Error('No reveal layer box');
    await page.touchscreen.tap(layerBox.x + 8, layerBox.y + layerBox.height - 8);
    await reveal.locator('.lr-title').tap();
    await reveal.locator('.lr-unlock').first().tap();
    await expect(button).toHaveClass(/lr-nudge/);
    await expect(reveal).toHaveAttribute('data-level', String(from));
    await expect(reveal.locator('.lr-page')).toHaveText('1 of 2');
    // Only the button goes on.
    await button.tap();
    // The second card has its own cooldown: a tap in it does nothing.
    await expect(reveal).toHaveAttribute('data-level', String(to));
    await expect(reveal.locator('.lr-page')).toHaveText('2 of 2');
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await page.waitForTimeout(levelUps.reveal.cooldown.least * 400);
    await shot(page, `${tier}-2-cooling`);
    // Clicked in the page only while it's still cooling, so a slow machine can't confirm it.
    await reveal.evaluate((layer) => {
      if (layer.dataset.state !== 'ready') layer.querySelector<HTMLElement>('.lr-confirm')?.click();
    });
    await expect(reveal).toBeVisible();
    await expect(reveal).toHaveAttribute('data-level', String(to));
    await expect(reveal).toHaveAttribute('data-state', 'ready', { timeout: 5_000 });
    await page.waitForTimeout(500);
    await shot(page, `${tier}-4-second-card`);
    await page.touchscreen.tap(layerBox.x + 8, layerBox.y + 8);
    await expect(reveal).toBeVisible();
    // Ready, the button has focus: Enter confirms.
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(reveal).toBeHidden();
  });
}
