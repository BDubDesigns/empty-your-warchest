import { expect, test, type Page } from '@playwright/test';
import { skills } from '../src/data/skills';
import { stations } from '../src/data/stations';
import { tuning } from '../src/data/tuning';
import { loadGameData } from '../src/data';
import { XpCurve } from '../src/core/xp';
import { generateClearing } from '../src/stations/woodcutting/logic/generate';
import { hitsCabin, resolveFall } from '../src/stations/woodcutting/logic/chain';
import { expectAtCamp, openStation } from './openStation';

// CI draws 3D in software: a pixel ratio of 1 keeps it fast enough (this tests the flow).
test.use({ deviceScaleFactor: 1 });

const data = loadGameData();
const { woodcutting } = data;
const tile = stations.find((station) => station.id === 'tree_line');
const curve = new XpCurve(tuning.xpCurve);
const level = woodcutting.unlocks.find((unlock) => unlock.hazards)?.level ?? 0;

/**
 * A clearing to finish in one shot: a tree that hits the cabin however roughly it's aimed at it
 * (an aim on screen is only near the one meant), with a par run of a few shots to watch.
 */
function crashSeed() {
  const rules = { roll: woodcutting.feel.boulderRoll, bounce: woodcutting.feel.boulderBounce };
  for (let seed = 1; seed < 500; seed++) {
    const plan = generateClearing(woodcutting, seed, level);
    const { clearing } = plan;
    const cabin = clearing.cabin;
    if (!cabin || (plan.parRun?.length ?? 0) < 3) continue;
    const all = new Set(clearing.trees.map((tree) => tree.id));
    const tree = clearing.trees.find((candidate) => {
      const toward = Math.atan2(cabin.y - candidate.y, cabin.x - candidate.x);
      return [-8, -4, 0, 4, 8].every((degrees) => {
        const angle = toward + (degrees * Math.PI) / 180;
        const chain = resolveFall(clearing, all, candidate.id, angle, rules);
        return hitsCabin(chain) && chain.steps.length <= 2;
      });
    });
    if (tree) return { seed, tree: tree.id, plan };
  }
  throw new Error('No clearing to crash in');
}

async function touch(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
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
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

/** The save as it matters: what's in the warchest, the skills' XP and what's been done. */
const savedState = (page: Page) =>
  page.evaluate(() => {
    const save = JSON.parse(localStorage.getItem('warchest.save') ?? '{}') as {
      state?: { inventory?: unknown; skills?: unknown; done?: unknown };
    };
    return JSON.stringify([save.state?.inventory, save.state?.skills, save.state?.done]);
  });

/** Opens the tree line on clearing `seed`, past the tutorials, at the level with the cabin. */
async function openClearing(page: Page, seed: number) {
  if (!tile) throw new Error('No tree line in data');
  const xp = Object.fromEntries(
    skills.map((skill) => [skill.id, skill.id === 'woodcutting' ? curve.xpForLevel(level) : 0]),
  );
  await page.addInitScript(
    ({ xp, done }) => {
      localStorage.setItem('warchest.woodcutting.treeStyle', 'kenney');
      localStorage.setItem('warchest.woodcutting.scenery', 'off');
      // One chop fells a tree, where it's aimed.
      localStorage.setItem(
        'warchest.tuning.woodcutting',
        JSON.stringify({ goodScatter: 0, glancingScatter: 0, chopPoints: 1 }),
      );
      if (localStorage.getItem('warchest.save')) return;
      localStorage.setItem(
        'warchest.save',
        JSON.stringify({
          version: 1,
          savedAt: 1,
          state: {
            inventory: [{ item: 'log', count: 7 }],
            skills: xp,
            lastSeenAt: Date.now(),
            done,
          },
        }),
      );
    },
    { xp, done: woodcutting.tutorials.map((tutorial) => tutorial.done) },
  );
  await openStation(page, tile.id);
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'pick', {
    timeout: 30_000,
  });
  // The clearing to play, from the debug menu: the round on show ends, and the next clearing is it.
  await page.getByRole('button', { name: 'Open debug menu' }).tap();
  await page.getByRole('spinbutton', { name: 'Clearing seed' }).fill(String(seed));
  await page.getByRole('button', { name: 'Play this seed next' }).tap();
  await page.getByRole('button', { name: 'Close' }).tap();
  await page.getByRole('button', { name: 'End round' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End round' }).tap();
  const summary = page.locator('.w3d-summary');
  await summary.getByRole('button', { name: 'Next clearing' }).tap();
  // The card goes as the next clearing starts (in the same moment).
  await expect(summary).toBeHidden({ timeout: 20_000 });
  // The trees' and cabin's spots on screen were the first round's: cleared, so the tests wait for
  // this clearing's (published every 30 frames).
  await page.evaluate(() => {
    const screen = document.getElementById('screen-wood3d');
    if (screen) {
      delete screen.dataset.trees;
      delete screen.dataset.cabin;
    }
  });
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'pick', {
    timeout: 30_000,
  });
}

test('the par run: watched from the result card, with speed, pause and skip, banking nothing', async ({
  page,
}) => {
  // Software 3D in CI: a round and a replay take a while.
  test.setTimeout(150_000);
  if (!tile) throw new Error('No tree line in data');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { seed, tree, plan } = crashSeed();
  const shots = plan.parRun ?? [];
  await openClearing(page, seed);

  // Fell a tree onto the cabin: the round is over, and its card offers the par run.
  const screen = page.locator('#screen-wood3d');
  await page.waitForFunction(() => document.getElementById('screen-wood3d')?.dataset.cabin);
  const positions = JSON.parse((await screen.getAttribute('data-trees')) ?? '{}') as Record<
    string,
    [number, number]
  >;
  const cabin = JSON.parse((await screen.getAttribute('data-cabin')) ?? '[]') as [number, number];
  const at = positions[tree];
  if (!at) throw new Error(`Tree ${tree} not on screen`);
  const length = Math.hypot(cabin[0] - at[0], cabin[1] - at[1]);
  await touch(
    page,
    { x: at[0], y: at[1] },
    {
      x: at[0] - ((cabin[0] - at[0]) / length) * 60,
      y: at[1] - ((cabin[1] - at[1]) / length) * 60,
    },
  );
  await page.getByRole('button', { name: 'Chop' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-woodcutting', 'chop');
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('No viewport');
  const grab = { x: viewport.width / 2, y: viewport.height * 0.45 };
  await touch(page, grab, { x: grab.x + 60, y: grab.y + 90 });
  const summary = page.locator('.w3d-summary');
  await expect(summary).toBeVisible({ timeout: 40_000 });
  await expect(summary).toContainText('Cabin hit!');
  const watch = summary.getByRole('button', { name: 'Watch the par run' });
  await expect(watch).toBeVisible();
  const chest = page.locator('.warchest-hud');
  await expect(chest).toHaveAttribute('data-settled', 'true', { timeout: 20_000 });
  // The card's XP line is in once its stars have popped.
  await expect(page.locator('.w3d-xp-label')).toContainText('XP');
  await page.waitForTimeout(1_500);
  const before = { save: await savedState(page), chest: await chest.getAttribute('data-count') };
  const title = await summary.innerText();

  await watch.tap();
  await expect(summary).toBeHidden();
  await expect(screen).toHaveAttribute('data-par-run', 'playing');
  const label = page.locator('.w3d-par-run-label');
  await expect(label).toContainText(`tree 1 of ${String(shots.length)}`);
  await expect(label).toContainText(`0 / ${String(plan.par)} logs`);
  // It's only watched: no aim or chop buttons, no hint.
  await expect(page.getByRole('button', { name: 'Chop' })).toBeHidden();
  await expect(page.locator('.w3d-hint')).toBeHidden();

  // Speed: 1× → 2× → 3× → 0.5× → 1×.
  const speed = page.locator('.w3d-par-run-speed');
  await expect(speed).toHaveText('1×');
  for (const next of ['2×', '3×', '0.5×', '1×']) {
    await speed.tap();
    await expect(speed).toHaveText(next);
  }

  // Pause: the replay stands still until played again.
  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect(screen).toHaveAttribute('data-par-run', 'paused');
  const paused = await label.innerText();
  const phase = await page.evaluate(() => document.body.dataset.woodcutting);
  await page.waitForTimeout(1_500);
  expect(await label.innerText()).toBe(paused);
  expect(await page.evaluate(() => document.body.dataset.woodcutting)).toBe(phase);
  await page.getByRole('button', { name: 'Play' }).tap();
  await expect(screen).toHaveAttribute('data-par-run', 'playing');

  // Skip (paused, so nothing plays on between taps): each tap puts the whole chain down at once
  // and moves on to the next tree, its logs counted in the par run's own total.
  await page.getByRole('button', { name: 'Pause' }).tap();
  const shot = Number(/tree (\d+) of/.exec(await label.innerText())?.[1] ?? '0');
  expect(shot).toBeGreaterThanOrEqual(1);
  let logs = shots.slice(0, shot - 1).reduce((sum, entry) => sum + entry.logs, 0);
  await expect(label).toContainText(`${String(logs)} / ${String(plan.par)} logs`);
  const skip = page.locator('.w3d-par-run-skip');
  for (let index = shot - 1; index < shots.length; index++) {
    await skip.tap();
    logs += shots[index]?.logs ?? 0;
    if (index + 1 < shots.length) {
      await expect(label).toContainText(`tree ${String(index + 2)} of`);
      await expect(label).toContainText(`${String(logs)} / ${String(plan.par)} logs`);
    }
  }
  expect(logs).toBe(plan.par);
  const end = page.locator('.w3d-par-run-end');
  await expect(end).toBeVisible({ timeout: 20_000 });
  await expect(end).toContainText(`banked ${String(plan.par)} logs (par ${String(plan.par)})`);
  await expect(end).toContainText('You banked 0 logs');
  await expect(screen).toHaveAttribute('data-par-run', 'done');

  // Done: back to the round's card as it was, and nothing banked.
  await end.getByRole('button', { name: 'Done' }).tap();
  await expect(end).toBeHidden();
  await expect(summary).toBeVisible();
  expect(await summary.innerText()).toBe(title);
  await expect(screen).not.toHaveAttribute('data-par-run', /.*/);
  await expect(chest).toHaveAttribute('data-count', before.chest ?? '');
  // The save is written on a timer: give it the chance to (it shouldn't change).
  await page.waitForTimeout(1_500);
  expect(await savedState(page)).toBe(before.save);
  expect(errors).toEqual([]);
});

test('End round, confirmed, ends the round: its card offers the par run, not more chopping', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { seed, plan } = crashSeed();
  await openClearing(page, seed);

  // The confirm card says the round ends.
  await page.getByRole('button', { name: 'End round' }).tap();
  const endCard = page.getByRole('alertdialog', { name: 'End this round?' });
  await expect(endCard).toContainText('The round ends here.');
  await endCard.getByRole('button', { name: 'End round' }).tap();

  // A finished round's card: no going back to chop, and par's shots to watch.
  const summary = page.locator('.w3d-summary');
  await expect(summary).toBeVisible({ timeout: 20_000 });
  await expect(summary).toContainText('Round over');
  await expect(summary).toContainText(`par ${String(plan.par)}`);
  await expect(summary.getByRole('button', { name: 'Keep chopping' })).toHaveCount(0);
  await expect(summary.locator('.w3d-fell-rest-summary')).toBeHidden();
  await expect(page.getByRole('button', { name: 'End round' })).toBeHidden();
  const watch = summary.getByRole('button', { name: 'Watch the par run' });
  await expect(watch).toBeVisible();
  await watch.tap();
  await expect(summary).toBeHidden();
  const screen = page.locator('#screen-wood3d');
  await expect(screen).toHaveAttribute('data-par-run', 'playing');
  await expect(page.locator('.w3d-par-run-label')).toContainText(
    `tree 1 of ${String(plan.parRun?.length ?? 0)}`,
  );

  // Done: back to the same card, the round still over.
  await page.locator('.w3d-par-run').getByRole('button', { name: 'Done' }).tap();
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('Round over');
  await expect(screen).not.toHaveAttribute('data-par-run', /.*/);
  await summary.getByRole('button', { name: 'Back to camp' }).tap();
  await expectAtCamp(page);
  expect(errors).toEqual([]);
});
