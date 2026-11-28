import { describe, expect, it } from 'vitest';
import { BackButton, type BackButtonActions } from '../src/app/backButton';
import {
  LEAVE_WORDING,
  LeaveGuard,
  countOf,
  type LeaveAsk,
  type LeavePrompt,
} from '../src/app/leaveGuard';
import { PhoneBack, type HistoryLike } from '../src/app/phoneBack';

function setupGuard(cost: string | undefined, inStation = true) {
  const state = {
    cost,
    left: 0,
    exited: 0,
    shown: [] as LeaveAsk[],
    hidden: 0,
    paused: [] as boolean[],
  };
  const logged: { type: string; data: Record<string, unknown> }[] = [];
  /** Every log line, the pause and resume ones too (`logged` leaves them out). */
  const events: { type: string; data: Record<string, unknown> }[] = [];
  let answer: ((go: boolean) => void) | undefined;
  const prompt: LeavePrompt = {
    show(ask, onAnswer) {
      state.shown.push(ask);
      answer = onAnswer;
    },
    hide() {
      state.hidden += 1;
    },
  };
  const guard = new LeaveGuard({
    cost: () => state.cost,
    inStation: () => inStation,
    where: () => 'archery',
    prompt,
    leave: () => {
      state.left += 1;
    },
    exit: () => {
      state.exited += 1;
    },
    pause: (paused) => state.paused.push(paused),
    log: (type, data) => {
      events.push({ type, data });
      if (type !== 'app.pause' && type !== 'app.resume') logged.push({ type, data });
    },
  });
  return {
    guard,
    state,
    logged,
    events,
    answer: (go: boolean) => {
      answer?.(go);
    },
  };
}

describe('LeaveGuard', () => {
  it('freezes the station while the card is up, and resumes on Keep', () => {
    const { guard, state, events, answer } = setupGuard(undefined);
    guard.request();
    expect(state.paused).toEqual([true]);
    answer(false);
    expect(state.paused).toEqual([true, false]);
    expect(
      events.filter((entry) => entry.type.startsWith('app.p') || entry.type === 'app.resume'),
    ).toEqual([
      { type: 'app.pause', data: { station: 'archery', reason: 'leave' } },
      { type: 'app.resume', data: { station: 'archery', reason: 'kept' } },
    ]);
  });

  it('resumes before Go runs, so the station is running when it ends the round', () => {
    const { guard, state, answer } = setupGuard(undefined);
    let pausedWhenGo: boolean[] = [];
    guard.requestAction('End round', () => {
      pausedWhenGo = [...state.paused];
    });
    expect(state.paused).toEqual([true]);
    answer(true);
    expect(pausedWhenGo).toEqual([true, false]);
  });

  it('resumes when the card is dismissed under it, once', () => {
    const { guard, state, events } = setupGuard(undefined);
    guard.request();
    guard.dismiss();
    guard.dismiss();
    expect(state.paused).toEqual([true, false]);
    expect(events.at(-1)).toEqual({
      type: 'app.resume',
      data: { station: 'archery', reason: 'dismissed' },
    });
  });

  it('resumes when the phone back counts as Keep', () => {
    const { guard, state } = setupGuard(undefined);
    guard.phoneBack();
    guard.phoneBack();
    expect(state.paused).toEqual([true, false]);
  });

  it("doesn't freeze anything for the camp's Leave the game card", () => {
    const { guard, state } = setupGuard(undefined, false);
    guard.campBack();
    expect(guard.asking).toBe(true);
    guard.dismiss();
    expect(state.paused).toEqual([]);
  });

  it('does not freeze when Back to camp leaves at once (the warchest)', () => {
    const { guard, state } = setupGuard('x', false);
    guard.request();
    expect(state.paused).toEqual([]);
  });

  it('asks even when nothing is in flight, with the plain line', () => {
    const { guard, state } = setupGuard(undefined);
    guard.request();
    expect(state.left).toBe(0);
    expect(state.shown).toEqual([{ ...LEAVE_WORDING.station, text: LEAVE_WORDING.plain }]);
    expect(guard.asking).toBe(true);
  });

  it('leaves at once outside a station (the warchest), with no card', () => {
    const { guard, state, logged } = setupGuard('x', false);
    guard.request();
    expect(state.left).toBe(1);
    expect(state.shown).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('names what would be lost when the view says, and Keep playing stays', () => {
    const { guard, state, logged, answer } = setupGuard('Your brew is lost.');
    guard.request();
    expect(state.shown.map((ask) => ask.text)).toEqual(['Your brew is lost.']);
    expect(state.left).toBe(0);
    answer(false);
    expect(state.left).toBe(0);
    expect(guard.asking).toBe(false);
    expect(logged).toEqual([
      {
        type: 'app.leaveAsk',
        data: { station: 'archery', ask: 'leave', lost: 'Your brew is lost.', confirmed: false },
      },
    ]);
  });

  it('leaves once Leave is chosen, and logs it', () => {
    const { guard, state, logged, answer } = setupGuard(undefined);
    guard.request();
    answer(true);
    expect(state.left).toBe(1);
    expect(logged[0]?.data).toEqual({ station: 'archery', ask: 'leave', confirmed: true });
  });

  it('asks once however often Back to camp is tapped, and answers only once', () => {
    const { guard, state, answer } = setupGuard('x');
    guard.request();
    guard.request();
    expect(state.shown).toHaveLength(1);
    answer(true);
    answer(true);
    expect(state.left).toBe(1);
  });

  it("the phone's back is logged, and asks like the button", () => {
    const { guard, state, logged } = setupGuard(undefined);
    guard.phoneBack();
    expect(state.shown).toHaveLength(1);
    expect(state.left).toBe(0);
    expect(logged[0]).toEqual({
      type: 'app.backButton',
      data: { station: 'archery', asking: false },
    });
  });

  it("the phone's back with the card up counts as Keep playing", () => {
    const { guard, state, logged } = setupGuard('x');
    guard.request();
    guard.phoneBack();
    expect(state.left).toBe(0);
    expect(guard.asking).toBe(false);
    expect(logged.map((entry) => entry.type)).toEqual(['app.backButton', 'app.leaveAsk']);
    expect(logged[1]?.data.confirmed).toBe(false);
  });

  it("an End round action asks first, and runs only on End round; the phone's back too", () => {
    const { guard, state, logged, answer } = setupGuard(undefined);
    let ended = 0;
    const go = () => {
      ended += 1;
    };
    guard.requestAction('End round', go);
    expect(state.shown).toEqual([{ ...LEAVE_WORDING.action, go: 'End round' }]);
    answer(false);
    expect(ended).toBe(0);
    guard.phoneBack({ label: 'End round', go });
    expect(state.shown).toHaveLength(2);
    expect(ended).toBe(0);
    answer(true);
    expect(ended).toBe(1);
    expect(state.left).toBe(0);
    expect(logged.map((entry) => entry.data)).toEqual([
      { station: 'archery', ask: 'action', action: 'End round', confirmed: false },
      { station: 'archery', asking: false, action: 'End round' },
      { station: 'archery', ask: 'action', action: 'End round', confirmed: true },
    ]);
  });

  it("the phone's back with an End round card up counts as Keep playing", () => {
    const { guard } = setupGuard(undefined);
    let ended = 0;
    const action = {
      label: 'End round',
      go: () => {
        ended += 1;
      },
    };
    guard.phoneBack(action);
    guard.phoneBack(action);
    expect(guard.asking).toBe(false);
    expect(ended).toBe(0);
  });

  it("the phone's back at the camp asks about leaving the game, and Stay stays", () => {
    const { guard, state, logged, answer } = setupGuard(undefined, false);
    guard.campBack();
    expect(state.shown).toEqual([LEAVE_WORDING.game]);
    guard.campBack();
    expect(guard.asking).toBe(false);
    expect(state.exited).toBe(0);
    guard.campBack();
    answer(true);
    expect(state.exited).toBe(1);
    expect(state.left).toBe(0);
    expect(logged.at(-1)?.data).toMatchObject({ ask: 'game', confirmed: true });
  });

  it('dismiss hides the card without logging an answer', () => {
    const { guard, state, logged } = setupGuard('x');
    guard.request();
    guard.dismiss();
    expect(guard.asking).toBe(false);
    expect(state.hidden).toBe(1);
    expect(logged).toEqual([]);
  });

  it('dismissAction drops an action card only', () => {
    const { guard } = setupGuard('x');
    guard.request();
    guard.dismissAction();
    expect(guard.asking).toBe(true);
    guard.dismiss();
    guard.requestAction('End round', () => undefined);
    guard.dismissAction();
    expect(guard.asking).toBe(false);
  });
});

describe('BackButton', () => {
  function setupButton() {
    const calls: string[] = [];
    const actions: BackButtonActions = {
      back: () => calls.push('back'),
      action: (label, go) => {
        calls.push(`ask ${label}`);
        go();
      },
      changed: () => calls.push('changed'),
    };
    // No DOM in these tests: a stand-in with the little the button touches.
    const listeners: (() => void)[] = [];
    const element = {
      hidden: false,
      textContent: '',
      addEventListener: (_type: string, listener: () => void) => {
        listeners.push(listener);
      },
      click: () => {
        listeners.forEach((listener) => {
          listener();
        });
      },
    };
    const button = new BackButton(element as unknown as HTMLElement, actions);
    return { button, element, calls };
  }

  it('asks for Back to camp, and for a station action instead of running it', () => {
    const { button, element, calls } = setupButton();
    element.click();
    let ended = 0;
    button.set({
      label: 'End round',
      onTap: () => {
        ended += 1;
      },
    });
    expect(element.textContent).toBe('End round');
    element.click();
    button.tap();
    expect(calls).toEqual(['back', 'changed', 'ask End round', 'ask End round']);
    expect(ended).toBe(2);
  });

  it('does nothing when hidden', () => {
    const { button, calls } = setupButton();
    button.set('hidden');
    button.tap();
    expect(button.action).toBeUndefined();
    expect(calls).toEqual(['changed']);
  });
});

describe('countOf', () => {
  it('pluralises', () => {
    expect(countOf(1, 'spear')).toBe('1 spear');
    expect(countOf(12, 'spear')).toBe('12 spears');
  });
});

describe('PhoneBack', () => {
  function setupBack() {
    const calls: string[] = [];
    const history: HistoryLike = {
      pushState: () => calls.push('push'),
      go: (delta) => calls.push(`go ${String(delta)}`),
    };
    const presses: boolean[] = [];
    const phone = new PhoneBack(history, (away) => presses.push(away));
    return { phone, calls, presses };
  }

  it('pushes its entry once, at startup', () => {
    const { phone, calls } = setupBack();
    phone.start();
    expect(calls).toEqual(['push']);
  });

  it('puts its entry back when back pops it, and reports the press, away or at the camp', () => {
    const { phone, calls, presses } = setupBack();
    phone.start();
    phone.popped(true);
    phone.popped(false);
    expect(calls).toEqual(['push', 'push', 'push']);
    expect(presses).toEqual([true, false]);
  });

  it('leaves the game past its entry and the page', () => {
    const { phone, calls } = setupBack();
    phone.start();
    phone.exit();
    expect(calls).toEqual(['push', 'go -2']);
  });
});
