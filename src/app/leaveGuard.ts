/** What the card says: a title, a line under it, and the two buttons (Keep, then Go). */
export interface LeaveAsk {
  title: string;
  text: string;
  keep: string;
  go: string;
}

/** The card's wording, in one place. A view's own `leaveCost` line replaces `plain` when it has one. */
export const LEAVE_WORDING = {
  /** Back to camp from a station. */
  station: { title: 'Leave this round?', keep: 'Keep playing', go: 'Leave' },
  /** Said when the view has nothing in flight to name. */
  plain: "You'll go back to the camp.",
  /** A station's own top-left action (woodcutting's End round); its label is the Go button. */
  action: {
    title: 'End this round?',
    text: "The round ends here. You'll see its summary.",
    keep: 'Keep playing',
  },
  /** The phone's back at the camp. */
  game: { title: 'Leave the game?', text: 'Your camp is saved.', keep: 'Stay', go: 'Leave' },
} as const;

/** The card the guard shows; `answer(true)` is the Go button, `answer(false)` is Keep. */
export interface LeavePrompt {
  show(ask: LeaveAsk, answer: (go: boolean) => void): void;
  hide(): void;
}

export interface LeaveGuardDeps {
  /** What leaving the screen now would lose; `undefined` when nothing is in flight. */
  cost(): string | undefined;
  /** Whether the player is in a station (its Back to camp always asks; the warchest's doesn't). */
  inStation(): boolean;
  /** Where the player is, for the log: the station id, "warchest" or "camp". */
  where(): string;
  prompt: LeavePrompt;
  /** Goes back to the camp. */
  leave(): void;
  /** Leaves the game (the phone's back at the camp). */
  exit(): void;
  /** Freezes (or unfreezes) the station behind the card; the work clock keeps running. */
  pause(paused: boolean): void;
  log(type: string, data: Record<string, unknown>): void;
}

/** What is being asked about, for the log. */
type AskKind = 'leave' | 'action' | 'game';

interface Pending {
  kind: AskKind;
  ask: LeaveAsk;
  /** What the Go button does. */
  go: () => void;
  /** The named action ("End round"), when it's one. */
  action?: string;
  /** What leaving would lose, when the view named it. */
  lost?: string | undefined;
}

/**
 * Stands between the player and anything that ends or leaves a round: Back to camp (the top-left
 * button, or the phone's back), a station's own action in that button (End round), and the phone's
 * back at the camp. It always asks first, so a stray tap or swipe never ends a round.
 */
export class LeaveGuard {
  readonly #deps: LeaveGuardDeps;
  #pending: Pending | undefined;
  /** Whether the station behind the card is frozen (so it is resumed exactly once). */
  #frozen = false;

  constructor(deps: LeaveGuardDeps) {
    this.#deps = deps;
  }

  /** Whether the card is up. */
  get asking(): boolean {
    return this.#pending !== undefined;
  }

  /** Back to camp asked for: always asks in a station (naming what's lost, if anything). */
  request(): void {
    if (this.asking) return;
    if (!this.#deps.inStation()) {
      this.#deps.leave();
      return;
    }
    const lost = this.#deps.cost();
    this.#open({
      kind: 'leave',
      ask: { ...LEAVE_WORDING.station, text: lost ?? LEAVE_WORDING.plain },
      go: () => {
        this.#deps.leave();
      },
      lost,
    });
  }

  /** A station's own action (End round) asked for: asks first, then runs `go`. */
  requestAction(action: string, go: () => void): void {
    if (this.asking) return;
    this.#open({ kind: 'action', ask: { ...LEAVE_WORDING.action, go: action }, go, action });
  }

  /**
   * The phone's back: as Back to camp (or as the button's own action, when it carries one),
   * except with the card up it counts as Keep (the way back closes a dialog). Logged either way.
   */
  phoneBack(action?: { label: string; go: () => void }): void {
    this.#deps.log('app.backButton', {
      station: this.#deps.where(),
      asking: this.asking,
      ...(action ? { action: action.label } : {}),
    });
    if (this.asking) this.#answer(false);
    else if (action) this.requestAction(action.label, action.go);
    else this.request();
  }

  /** The phone's back at the camp: asks whether to leave the game; with the card up, stays. */
  campBack(): void {
    this.#deps.log('app.backButton', { station: 'camp', asking: this.asking });
    if (this.asking) {
      this.#answer(false);
      return;
    }
    this.#open({
      kind: 'game',
      ask: LEAVE_WORDING.game,
      go: () => {
        this.#deps.exit();
      },
    });
  }

  /** The screen changed under the card (the round ended, or the player left another way). */
  dismiss(): void {
    if (!this.#pending) return;
    this.#pending = undefined;
    this.#deps.prompt.hide();
    this.#resume('dismissed');
  }

  /** The station took its own action away (its round ended): a card asking about it goes. */
  dismissAction(): void {
    if (this.#pending?.kind === 'action') this.dismiss();
  }

  #open(pending: Pending): void {
    this.#pending = pending;
    this.#freeze(pending.kind);
    this.#deps.prompt.show(pending.ask, (go) => {
      this.#answer(go);
    });
  }

  #answer(go: boolean): void {
    const pending = this.#pending;
    if (!pending) return;
    this.#pending = undefined;
    this.#deps.prompt.hide();
    this.#resume(go ? 'confirmed' : 'kept');
    this.#deps.log('app.leaveAsk', {
      station: this.#deps.where(),
      ask: pending.kind,
      ...(pending.action ? { action: pending.action } : {}),
      ...(pending.lost ? { lost: pending.lost } : {}),
      confirmed: go,
    });
    if (go) pending.go();
  }

  /** A station's card freezes what's behind it; the camp's "Leave the game?" has nothing to freeze. */
  #freeze(kind: AskKind): void {
    if (kind === 'game' || this.#frozen) return;
    this.#frozen = true;
    this.#deps.pause(true);
    this.#deps.log('app.pause', { station: this.#deps.where(), reason: kind });
  }

  #resume(reason: 'kept' | 'confirmed' | 'dismissed'): void {
    if (!this.#frozen) return;
    this.#frozen = false;
    this.#deps.pause(false);
    this.#deps.log('app.resume', { station: this.#deps.where(), reason });
  }
}

/** "1 spear", "12 spears". */
export function countOf(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? '' : 's'}`;
}
