import { el } from './dom';

/** A sign (sign.css): its board, its name line and its second line. */
export interface Sign {
  root: HTMLElement;
  name: HTMLElement;
  detail: HTMLElement;
}

/** What a sign says: its icon and name, and a second line (empty, there's none). */
export interface SignText {
  icon: string;
  name: string;
  detail?: string;
}

/**
 * A sign over a thing in the scene (sign.css): a wooden board on a post, its icon and name in the
 * display face, and a quieter second line under. It never takes a touch: the scene under it does
 * (the camp counts a tap on it as one on its building). `className` is the screen's own.
 */
export function uiSign(className = ''): Sign {
  const root = el('div', `ui-sign${className ? ` ${className}` : ''}`);
  const name = el('div', 'ui-sign-name');
  const detail = el('div', 'ui-sign-detail');
  root.append(name, detail);
  return { root, name, detail };
}

/** Writes a sign's words, only where they've changed (it may be set every frame). */
export function setSign(sign: Sign, text: SignText): void {
  const name = `${text.icon} ${text.name}`;
  if (sign.name.textContent !== name) sign.name.textContent = name;
  const detail = text.detail ?? '';
  if (sign.detail.textContent !== detail) sign.detail.textContent = detail;
}
