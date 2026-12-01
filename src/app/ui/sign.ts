import { el } from './dom';

/** A sign (sign.css): its board, its name line, its second line, and its row of buttons. */
export interface Sign {
  root: HTMLElement;
  name: HTMLElement;
  detail: HTMLElement;
  /** Kit buttons the screen puts on the board (they take their own taps); empty, it's gone. */
  actions: HTMLElement;
}

/** What a sign says: its icon and name, and a second line (empty, there's none). */
export interface SignText {
  icon: string;
  name: string;
  detail?: string;
}

/**
 * A sign over a thing in the scene (sign.css): a wooden board on a post, its icon and name in the
 * display face, a quieter second line under, and a row for the screen's buttons (tag-sized kit
 * buttons, e.g. the camp's Collect). The board never takes a touch: the scene under it does (the
 * camp counts a tap on it as one on its building); only its buttons take their own. `className`
 * is the screen's own.
 */
export function uiSign(className = ''): Sign {
  const root = el('div', `ui-sign${className ? ` ${className}` : ''}`);
  const name = el('div', 'ui-sign-name');
  const detail = el('div', 'ui-sign-detail');
  const actions = el('div', 'ui-sign-actions');
  root.append(name, detail, actions);
  return { root, name, detail, actions };
}

/** Writes a sign's words, only where they've changed (it may be set every frame). */
export function setSign(sign: Sign, text: SignText): void {
  const name = `${text.icon} ${text.name}`;
  if (sign.name.textContent !== name) sign.name.textContent = name;
  const detail = text.detail ?? '';
  if (sign.detail.textContent !== detail) sign.detail.textContent = detail;
}

/**
 * Turns a sign's post to point at what it names, `dx` across and `dy` down from the post's top
 * (the middle of the board's foot, CSS px). Straight below is today's upright post; it turns at
 * most flat to either side, never up through its own board (a thing above the foot is pointed at
 * flat, or straight down if right under). The post is longer the more it turns. Writes only when the turn has changed, so placing a sign
 * on every camera move costs nothing more while it stays put.
 */
export function aimSign(sign: Sign, dx: number, dy: number): void {
  // Whole degrees (`|| 0` makes -0 plain 0).
  const degrees = Math.round((Math.atan2(-dx, Math.max(dy, 0)) * 180) / Math.PI) || 0;
  const turn = `${String(degrees)}deg`;
  if ((sign.root.style.getPropertyValue('--ui-sign-turn') || '0deg') === turn) return;
  sign.root.style.setProperty('--ui-sign-turn', turn);
  // The post grows with the turn (sign.css), so the way it points reads even turned near flat.
  sign.root.style.setProperty('--ui-sign-lean', (Math.abs(degrees) / 90).toFixed(2));
}
