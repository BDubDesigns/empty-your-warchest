import { el } from './dom';
import { ms, tokens } from './tokens';

/**
 * A line of help on the scene (panel.css): cream words on a dark wood panel with a gold edge, as
 * wide as its words. Empty, it shows nothing. `className` is the station's own (placing it, and as
 * a test hook), never its look.
 */
export function uiHint(className = '', text = ''): HTMLElement {
  return el('div', `ui-hint${className ? ` ${className}` : ''}`, text);
}

export interface PillOptions {
  /** 'sm' for a quiet second line (supplies), 'lg' for a big readout (the turn in degrees). */
  size?: 'sm' | 'lg';
  /** 'hot' for a streak, 'danger' for a countdown, 'good' for ready. Wood by default. */
  tone?: 'hot' | 'danger' | 'good';
  text?: string;
}

/** A pill on the scene (panel.css): a status, a streak, a readout. One line, as wide as its words. */
export function uiPill(className = '', options: PillOptions = {}): HTMLElement {
  const classes = ['ui-pill'];
  if (options.size) classes.push(`ui-pill-${options.size}`);
  if (options.tone) classes.push(`ui-pill-${options.tone}`);
  if (className) classes.push(className);
  return el('div', classes.join(' '), options.text ?? '');
}

/** A star meter (panel.css): the round's stars so far, a bar to the next, and a line under. */
export interface StarMeter {
  root: HTMLElement;
  icons: HTMLElement[];
  /** The bar to the next star (only with `bar`). */
  fill: HTMLElement | undefined;
  text: HTMLElement;
}

/**
 * The live stars panel: `count` stars that light up as they're earned (`setMeterStar`), an
 * optional bar filling toward the next, and a line of text. `textClass` is the text's own hook.
 * `data-tone='danger'` on the root turns the lit stars red (e.g. after a cabin hit).
 */
export function uiStarMeter(
  className: string,
  options: { count?: number; bar?: boolean; textClass?: string } = {},
): StarMeter {
  const { count = 3, bar = false, textClass } = options;
  const root = el('div', `ui-panel ui-meter ${className}`);
  const row = el('div', 'ui-meter-row');
  const icons = Array.from({ length: count }, () => el('span', 'ui-meter-star', '★'));
  row.append(...icons);
  root.append(row);
  let fill: HTMLElement | undefined;
  if (bar) {
    const track = el('div', 'ui-meter-bar');
    fill = el('div', 'ui-meter-fill');
    track.append(fill);
    root.append(track);
  }
  const text = el('div', `ui-meter-text${textClass ? ` ${textClass}` : ''}`);
  root.append(text);
  return { root, icons, fill, text };
}

/**
 * Lights a meter's star (or puts it out). Lighting one pops it; returns whether it just lit, so the
 * station can ring and buzz for it.
 */
export function setMeterStar(icon: HTMLElement, on: boolean): boolean {
  const was = icon.classList.contains('ui-meter-star-on');
  icon.classList.toggle('ui-meter-star-on', on);
  if (!on || was) return false;
  icon.classList.remove('ui-meter-star-pop');
  icon.getBoundingClientRect();
  icon.classList.add('ui-meter-star-pop');
  window.setTimeout(() => {
    icon.classList.remove('ui-meter-star-pop');
  }, ms(tokens.motion.starPop));
  return true;
}
