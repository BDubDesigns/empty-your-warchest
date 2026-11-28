import { describe, expect, it } from 'vitest';
import { Game, newGameState } from '../src/core';
import { ClearingPicker, generateClearing, woodcuttingSkill } from '../src/stations/woodcutting';
import { data, testLogger } from './helpers';

const [chains, hazards] = data.woodcutting.tutorials;
if (!chains || !hazards) throw new Error('Two woodcutting tutorials in data');
const skill = woodcuttingSkill(data);

function setup() {
  const { logger, sink } = testLogger();
  const game = new Game(data, newGameState(data, 0), logger);
  let seed = 100;
  return { game, sink, logger, picker: new ClearingPicker(game, logger, () => (seed += 1)) };
}

describe('ClearingPicker', () => {
  it('plays tutorial 1 first, until it is finished, then random clearings', () => {
    const { game, picker } = setup();
    expect(picker.next()).toMatchObject({ tutorial: chains, clearing: { id: chains.clearing } });
    // Until its last lesson has passed, the next round is the tutorial again.
    expect(picker.next().tutorial).toBe(chains);
    picker.completeTutorial(chains);
    expect(game.hasDone(chains.done)).toBe(true);
    const random = picker.next();
    expect(random).toMatchObject({ seed: 101 });
    expect(random.tutorial).toBeUndefined();
    expect(picker.next().seed).toBe(102);
  });

  it('gives tutorial 1’s XP once, and logs it', async () => {
    const { game, picker, sink, logger } = setup();
    expect(picker.completeTutorial(chains)).toBe(chains.xp);
    expect(game.xp(skill)).toBe(chains.xp);
    // Replaying it (from the debug menu) gives nothing more.
    expect(picker.completeTutorial(chains)).toBe(0);
    expect(game.xp(skill)).toBe(chains.xp);
    await logger.flush();
    const rewards = sink.events.filter((event) => event.type === 'woodcutting.tutorialReward');
    expect(rewards.map((event) => event.data)).toEqual([
      { tutorial: chains.id, xp: chains.xp, first: true },
      { tutorial: chains.id, xp: 0, first: false },
    ]);
  });

  it('opens tutorial 2 on the first round at its level', async () => {
    const { game, picker, sink, logger } = setup();
    game.markDone(chains.done);
    game.setLevel(skill, hazards.level - 1);
    expect(picker.next().tutorial).toBeUndefined();
    game.setLevel(skill, hazards.level);
    expect(picker.next()).toMatchObject({ tutorial: hazards, clearing: { id: hazards.clearing } });
    picker.completeTutorial(hazards);
    expect(picker.next().tutorial).toBeUndefined();
    await logger.flush();
    expect(sink.events.some((event) => event.type === 'woodcutting.tutorialReward')).toBe(true);
  });

  it('logs the cabin and boulders unlocking when the reward reaches their level', async () => {
    const { game, picker, sink, logger } = setup();
    game.setLevel(skill, 9);
    game.addXp(skill, game.xpCurve.xpForLevel(10) - game.xp(skill) - 1);
    picker.completeTutorial(chains);
    await logger.flush();
    const unlocks = sink.events.filter((event) => event.type === 'woodcutting.unlock');
    expect(unlocks.map((event) => event.data?.text)).toContain('Cabins and boulders');
  });

  it('replays a requested seed or tutorial, once', () => {
    const { game, picker } = setup();
    game.markDone(chains.done);
    picker.requestNext({ kind: 'seed', seed: 42 });
    expect(picker.next()).toEqual(generateClearing(data.woodcutting, 42));
    picker.requestNext({ kind: 'tutorial', tutorial: hazards.id });
    expect(picker.next().tutorial).toBe(hazards);
    expect(picker.next().tutorial).toBeUndefined();
  });
});
