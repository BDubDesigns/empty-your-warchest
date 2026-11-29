/** How many taps, how close together: `data.tuning.debugGesture`. */
export interface TapGestureRules {
  taps: number;
  windowMs: number;
}

/**
 * Counts quick taps in a row: the gesture is done once `taps` of them land within `windowMs` of
 * the first. The rules only, so it's unit tested; where a tap counts is the view's business.
 */
export class TapGesture {
  readonly #rules: TapGestureRules;
  #times: number[] = [];

  constructor(rules: TapGestureRules) {
    this.#rules = rules;
  }

  /** A tap at `now` (ms). True when it completes the gesture, which then starts over. */
  tap(now: number): boolean {
    this.#times = this.#times.filter((time) => now - time <= this.#rules.windowMs);
    this.#times.push(now);
    if (this.#times.length < this.#rules.taps) return false;
    this.#times = [];
    return true;
  }

  /** Something else was tapped: the count starts over. */
  reset(): void {
    this.#times = [];
  }
}
