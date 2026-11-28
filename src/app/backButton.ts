/** What a station can turn the top-left button into while it's open. */
export type BackOverride = { label: string; onTap: () => void } | 'hidden';

const DEFAULT_LABEL = 'Back to camp';

/** What the shell does when the button is used: Back to camp, or the station's own action. */
export interface BackButtonActions {
  /** Back to camp asked for. */
  back(): void;
  /** The station's own action (End round) asked for; `go` runs it. */
  action(label: string, go: () => void): void;
  /** The station changed or took away its own action. */
  changed(): void;
}

/**
 * The shell's top-left button: Back to camp everywhere but the camp. A station can turn it into
 * its own action for a while (woodcutting's End round) or hide it (while its own summary shows).
 * Neither goes straight through: the shell asks first.
 */
export class BackButton {
  readonly #element: HTMLElement;
  readonly #actions: BackButtonActions;
  #shown = false;
  #override: BackOverride | undefined;

  constructor(element: HTMLElement, actions: BackButtonActions) {
    this.#element = element;
    this.#actions = actions;
    element.addEventListener('click', () => {
      this.tap();
    });
    this.#render();
  }

  /** What a tap does (and what the phone's back does): the station's own action, else Back to camp. */
  tap(): void {
    const action = this.action;
    if (action) this.#actions.action(action.label, action.go);
    else if (this.#override === undefined) this.#actions.back();
  }

  /** The station's own action in the button (woodcutting's End round), if it has one. */
  get action(): { label: string; go: () => void } | undefined {
    const override = this.#override;
    if (override === undefined || override === 'hidden') return undefined;
    return { label: override.label, go: override.onTap };
  }

  /** Shown outside the camp (navigation decides). */
  setShown(shown: boolean): void {
    this.#shown = shown;
    this.#render();
  }

  /** Changes what the button does; `undefined` puts Back to camp back. */
  set(override: BackOverride | undefined): void {
    this.#override = override;
    this.#render();
    this.#actions.changed();
  }

  #render(): void {
    const override = this.#override;
    this.#element.hidden = !this.#shown || override === 'hidden';
    this.#element.textContent =
      override === undefined || override === 'hidden' ? DEFAULT_LABEL : override.label;
  }
}
