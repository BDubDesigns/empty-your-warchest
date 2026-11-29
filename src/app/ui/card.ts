import { el } from './dom';
import { ms, tokens } from './tokens';

/** A kit card's parts (card.css), each also given the screen's own `hook` class as a test hook. */
export interface Card {
  root: HTMLElement;
  /** The star row, filled by `fillCardStars` (empty, it takes no room). */
  stars: HTMLElement;
  title: HTMLElement;
  text: HTMLElement;
  /** The button row along the bottom. */
  buttons: HTMLElement;
}

export interface CardOptions {
  /**
   * The prefix of the parts' own classes: with 'fm-card' they get fm-card-stars, fm-card-title,
   * fm-card-text and fm-card-buttons, as test hooks and for what's unique inside them.
   */
  hook?: string;
  /** 'float' (default): an end-of-round card over the scene, a little way down. 'plain': placed
   * by its parent (a layer, a dialog). */
  place?: 'float' | 'plain';
  /** Leave out the star row. */
  stars?: boolean;
  title?: string;
}

/**
 * A kit card (card.css): parchment with gold trim and a dark wood frame, ink on paper. Its stars,
 * title, text and buttons are made in order; append anything else between them as needed.
 * `className` is the screen's own (placing it, test hooks), never its look.
 */
export function uiCard(className = '', options: CardOptions = {}): Card {
  const { hook, place = 'float', stars: withStars = true, title = '' } = options;
  const part = (name: string) => `ui-card-${name}${hook ? ` ${hook}-${name}` : ''}`;
  const root = el('div', `ui-card${place === 'float' ? ' ui-card-float' : ''} ${className}`.trim());
  const stars = el('div', `ui-card-stars ${part('stars')}`);
  const titleElement = el('div', part('title'), title);
  const text = el('div', part('text'));
  const buttons = el('div', `${part('buttons')} ui-btn-row`);
  if (withStars) root.append(stars);
  root.append(titleElement, text, buttons);
  return { root, stars, title: titleElement, text, buttons };
}

/**
 * Fills a card's star row: `earned` gold stars popping in one after another, then the missed ones
 * small and dim. Returns the stars, in order.
 */
export function fillCardStars(row: HTMLElement, earned: number, total = 3): HTMLElement[] {
  const stagger = ms(tokens.motion.starStagger);
  const stars = Array.from({ length: total }, (_, index) => {
    const star = el('span', `ui-star ${index < earned ? 'ui-star-on' : 'ui-star-off'}`, '★');
    star.style.animationDelay = `${String(index * stagger)}ms`;
    return star;
  });
  row.replaceChildren(...stars);
  return stars;
}

/** Blank stars, for a row that lights them one by one itself (`lightCardStar`). */
export function blankCardStars(row: HTMLElement, total = 3): HTMLElement[] {
  const stars = Array.from({ length: total }, () => el('span', 'ui-star', '★'));
  row.replaceChildren(...stars);
  return stars;
}

/** Pops one of `blankCardStars` in, earned (gold) or missed (dim). */
export function lightCardStar(star: HTMLElement, on: boolean): void {
  star.className = `ui-star ${on ? 'ui-star-on' : 'ui-star-off'}`;
}

/** Clears a row of `blankCardStars` back to blank, for the next showing. */
export function resetCardStar(star: HTMLElement): void {
  star.className = 'ui-star';
}

/** A row on a card (card.css): a line of what was unlocked, an item and its count. */
export function cardRow(className = '', text = ''): HTMLElement {
  return el('div', `ui-card-row${className ? ` ${className}` : ''}`, text);
}
