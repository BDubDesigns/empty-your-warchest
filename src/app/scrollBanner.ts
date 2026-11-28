/** How long the scroll takes to unroll or roll up (ms): matches `.scroll-banner`'s animations. */
const ROLL_MS = 650;
/** Its width (px): the words plus room for the rolls, at least FIT_MIN, inside the screen's sides. */
const FIT_PADDING = 64;
const FIT_MIN = 220;
const FIT_MARGIN = 12;

/**
 * An old parchment scroll across the top of a station's screen, under its HUD: a title (e.g.
 * "Tutorial · Chains") and a smaller line under it (e.g. "Lesson 2 of 3"). It unrolls from the
 * middle when shown and rolls back up when hidden. Drawn in CSS (`.scroll-banner` in style.css),
 * so it costs no graphics memory. Shared by every station's tutorials.
 */
export class ScrollBanner {
  readonly #root: HTMLElement;
  readonly #title: HTMLElement;
  readonly #line: HTMLElement;
  #timer: number | undefined;

  constructor(parent: HTMLElement) {
    const el = (className: string) => {
      const node = document.createElement('div');
      node.className = className;
      return node;
    };
    this.#root = el('scroll-banner');
    this.#root.hidden = true;
    this.#root.setAttribute('role', 'status');
    const paper = el('scroll-paper');
    this.#title = el('scroll-title');
    this.#line = el('scroll-line');
    paper.append(this.#title, this.#line);
    this.#root.append(
      paper,
      el('scroll-roll scroll-roll-left'),
      el('scroll-roll scroll-roll-right'),
    );
    parent.append(this.#root);
  }

  /** Whether it's up (or unrolling). */
  get shown(): boolean {
    return !this.#root.hidden && !this.#root.classList.contains('scroll-banner-closing');
  }

  /** Unrolls it with this title and line (or just changes them, if it's already up). */
  show(title: string, line = ''): void {
    this.set(title, line);
    if (this.shown) return;
    this.#clearTimer();
    this.#root.hidden = false;
    this.#fit();
    this.#root.classList.remove('scroll-banner-closing');
    // Restart the unrolling.
    this.#root.classList.remove('scroll-banner-open');
    this.#root.getBoundingClientRect();
    this.#root.classList.add('scroll-banner-open');
  }

  /** Changes its words without rolling it again. */
  set(title: string, line = ''): void {
    const changed = this.#title.textContent !== title;
    if (changed) this.#title.textContent = title;
    if (this.#line.textContent !== line) this.#line.textContent = line;
    this.#line.hidden = line === '';
    if (changed && !this.#root.hidden) this.#fit();
  }

  /** As wide as its title needs (with room for the rolls), within the screen. */
  #fit(): void {
    const room = (this.#root.parentElement?.clientWidth ?? window.innerWidth) - FIT_MARGIN * 2;
    const wanted = Math.max(this.#title.scrollWidth, this.#line.scrollWidth) + FIT_PADDING;
    this.#root.style.setProperty(
      '--scroll-width',
      `${String(Math.round(Math.min(Math.max(wanted, FIT_MIN), room)))}px`,
    );
  }

  /** Rolls it up and away (at once with `now`). */
  hide(now = false): void {
    this.#clearTimer();
    if (now || this.#root.hidden) {
      this.#root.hidden = true;
      this.#root.classList.remove('scroll-banner-open', 'scroll-banner-closing');
      return;
    }
    if (this.#root.classList.contains('scroll-banner-closing')) return;
    this.#root.classList.add('scroll-banner-closing');
    this.#timer = window.setTimeout(() => {
      this.#timer = undefined;
      this.#root.hidden = true;
      this.#root.classList.remove('scroll-banner-open', 'scroll-banner-closing');
    }, ROLL_MS);
  }

  #clearTimer(): void {
    if (this.#timer !== undefined) window.clearTimeout(this.#timer);
    this.#timer = undefined;
  }
}
