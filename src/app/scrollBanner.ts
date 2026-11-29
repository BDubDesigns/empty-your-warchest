import type { BannerData } from '../data';

/** Where it is: big in the middle (the title card), on its way down, or docked at the bottom. */
type Place = 'card' | 'moving' | 'docked';

/** Whether the phone asks for less motion: then it skips the title card and the unrolling. */
function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** An element's bottom edge on screen, while it shows. */
function bottomOf(element: HTMLElement): number | undefined {
  if (element.hidden) return undefined;
  const rect = element.getBoundingClientRect();
  return rect.height > 0 ? rect.bottom : undefined;
}

/**
 * An old parchment scroll: a title (e.g. "Chains", or a castle's name) and a smaller line under it
 * (e.g. "Tutorial · Lesson 2 of 3"). It unrolls big in the middle of the screen, like a title card,
 * then shrinks and slides down to dock at the bottom, under the screen's lowest controls
 * (`keepUnder`, as low as they've reached since it opened), and rolls back up when hidden. It never takes a touch. Drawn in CSS
 * (`.scroll-banner` in style.css), so it costs no graphics memory. Its sizes and timings are the
 * data's `banner`. Shared by every screen.
 */
export class ScrollBanner {
  readonly #data: BannerData;
  readonly #keepUnder: readonly HTMLElement[];
  readonly #root: HTMLElement;
  readonly #title: HTMLElement;
  readonly #line: HTMLElement;
  #timers: number[] = [];
  #place: Place = 'docked';
  /** Its scale docked: the data's, or less where the strip under the controls is short. */
  #dockScale = 1;
  /**
   * The lowest bottom edge `keepUnder` has reached since it was shown (a panel can grow as it
   * fills), so it never grows back into a panel that showed lower.
   */
  #lowest = -Infinity;

  constructor(parent: HTMLElement, data: BannerData, keepUnder: readonly HTMLElement[] = []) {
    this.#data = data;
    this.#keepUnder = keepUnder;
    const el = (className: string) => {
      const node = document.createElement('div');
      node.className = className;
      return node;
    };
    this.#root = el('scroll-banner');
    this.#root.hidden = true;
    this.#root.setAttribute('role', 'status');
    this.#root.style.setProperty('--scroll-roll-time', `${String(data.rollSeconds)}s`);
    this.#root.style.setProperty('--scroll-move-time', `${String(data.card.moveSeconds)}s`);
    this.#root.style.setProperty('--scroll-dock-gap', `${String(data.dock.gap)}px`);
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

  /**
   * Unrolls it with this title and line (or just changes them, if it's already up): as a title card
   * in the middle first, then docked, or straight to docked with `card: false`.
   */
  show(title: string, line = '', { card = true }: { card?: boolean } = {}): void {
    this.set(title, line);
    if (this.shown) return;
    this.#clearTimers();
    this.#root.hidden = false;
    this.#root.classList.remove('scroll-banner-closing', 'scroll-banner-moving');
    this.#lowest = -Infinity;
    this.#fit();
    this.#measureDock();
    if (card && !reducedMotion()) {
      this.#setPlace('card');
      this.#toCard();
      const { rollSeconds, card: timing } = this.#data;
      this.#later((rollSeconds + timing.holdSeconds) * 1000, () => {
        this.#setPlace('moving');
        this.#root.classList.add('scroll-banner-moving');
        this.#toDock();
        this.#later(timing.moveSeconds * 1000, () => {
          this.#setPlace('docked');
          this.#root.classList.remove('scroll-banner-moving');
        });
      });
    } else {
      this.#setPlace('docked');
      this.#toDock();
    }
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
    if (changed && !this.#root.hidden) this.refit();
  }

  /**
   * Sizes and places it again: call when the screen's size changes, or when the controls it stays
   * under change (e.g. a panel shows).
   */
  refit(): void {
    if (this.#root.hidden) return;
    const before = this.#dockScale;
    this.#fit();
    this.#measureDock();
    if (this.#place === 'card') {
      this.#toCard();
      return;
    }
    // Docked and a control showed lower: it shrinks out of the way smoothly.
    if (this.#place === 'docked' && this.#dockScale !== before && !reducedMotion()) {
      this.#root.classList.add('scroll-banner-moving');
      this.#later(this.#data.card.moveSeconds * 1000, () => {
        if (this.#place === 'docked') this.#root.classList.remove('scroll-banner-moving');
      });
    }
    this.#toDock();
  }

  /** Rolls it up and away (at once with `now`, or when the phone asks for reduced motion). */
  hide(now = false): void {
    this.#clearTimers();
    this.#root.classList.remove('scroll-banner-moving');
    if (now || this.#root.hidden || reducedMotion()) {
      this.#root.hidden = true;
      this.#root.classList.remove('scroll-banner-open', 'scroll-banner-closing');
      return;
    }
    if (this.#root.classList.contains('scroll-banner-closing')) return;
    this.#root.classList.add('scroll-banner-closing');
    this.#later(this.#data.rollSeconds * 1000, () => {
      this.#root.hidden = true;
      this.#root.classList.remove('scroll-banner-open', 'scroll-banner-closing');
    });
  }

  /** Where it is, also on `data-place` (for the e2e tests). */
  #setPlace(place: Place): void {
    this.#place = place;
    this.#root.dataset.place = place;
  }

  /** As wide as its title needs (with room for the rolls), within the screen. */
  #fit(): void {
    const { padding, minWidth, margin } = this.#data;
    const room = this.#parentWidth() - margin * 2;
    const wanted = Math.max(this.#title.scrollWidth, this.#line.scrollWidth) + padding;
    this.#root.style.setProperty(
      '--scroll-width',
      `${String(Math.round(Math.min(Math.max(wanted, minWidth), room)))}px`,
    );
  }

  /**
   * How big it docks: the data's scale, shrunk to fit the strip between its dock and the lowest of
   * `keepUnder` (its gap clear of them too), down to the data's smallest.
   */
  #measureDock(): void {
    const { dock } = this.#data;
    const bottoms = this.#keepUnder.map(bottomOf).filter((bottom) => bottom !== undefined);
    this.#lowest = Math.max(this.#lowest, ...bottoms);
    let scale = dock.scale;
    if (this.#lowest > -Infinity) {
      const room = this.#dockBottom() - this.#lowest - dock.gap;
      scale = Math.min(scale, room / Math.max(this.#root.offsetHeight, 1));
    }
    this.#dockScale = Math.max(scale, dock.minScale);
  }

  /** Its bottom edge on screen when docked (it's scaled from its bottom, so that never moves). */
  #dockBottom(): number {
    const box = this.#box();
    const offset = parseFloat(getComputedStyle(this.#root).bottom) || 0;
    return (box?.bottom ?? window.innerHeight) - offset;
  }

  /** Big in the middle of the screen (as big as the data asks, within the screen's sides). */
  #toCard(): void {
    const box = this.#box();
    const middle = box ? box.top + box.height / 2 : window.innerHeight / 2;
    const { card, margin } = this.#data;
    const width = Math.max(this.#root.offsetWidth, 1);
    const scale = Math.max(1, Math.min(card.scale, (this.#parentWidth() - margin * 2) / width));
    // Scaled from its bottom edge: lift that so its middle lands on the screen's.
    const lift = middle - this.#dockBottom() + (this.#root.offsetHeight * scale) / 2;
    this.#move(lift, scale);
  }

  #toDock(): void {
    this.#move(0, this.#dockScale);
  }

  #move(lift: number, scale: number): void {
    this.#root.style.setProperty('--scroll-lift', `${String(Math.round(lift))}px`);
    this.#root.style.setProperty('--scroll-scale', scale.toFixed(3));
  }

  /** The box it's placed in (its parent, which is positioned). */
  #box(): DOMRect | undefined {
    return this.#root.parentElement?.getBoundingClientRect();
  }

  #parentWidth(): number {
    return this.#root.parentElement?.clientWidth ?? window.innerWidth;
  }

  #later(ms: number, action: () => void): void {
    const timer = window.setTimeout(() => {
      this.#timers = this.#timers.filter((entry) => entry !== timer);
      action();
    }, ms);
    this.#timers.push(timer);
  }

  #clearTimers(): void {
    for (const timer of this.#timers) window.clearTimeout(timer);
    this.#timers = [];
  }
}
