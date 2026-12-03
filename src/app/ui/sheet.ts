import { el } from './dom';

/** A sheet (sheet.css): its frame, which holds a kit card, docked at the bottom of the screen. */
export interface Sheet {
  root: HTMLElement;
}

/**
 * A sheet (sheet.css): one card docked along the bottom of the screen, rising into view when it's
 * shown and sinking away when it's hidden, e.g. the camp's card for the building you've picked.
 * Put a kit card (`uiCard`, placed 'plain') inside. `className` is the screen's own.
 */
export function uiSheet(className = ''): Sheet {
  const root = el('div', `ui-sheet${className ? ` ${className}` : ''}`);
  root.dataset.state = 'shut';
  return { root };
}

/** Raises the sheet into view, or sinks it away. */
export function setSheetOpen(sheet: Sheet, open: boolean): void {
  sheet.root.dataset.state = open ? 'open' : 'shut';
  sheet.root.inert = !open;
}
