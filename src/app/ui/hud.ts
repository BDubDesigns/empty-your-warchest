import { el } from './dom';

/** The zones of a station's HUD, top to bottom. See hud.css. */
export interface HudZones {
  root: HTMLElement;
  top: HTMLElement;
  hint: HTMLElement;
  readout: HTMLElement;
  selector: HTMLElement;
  actions: HTMLElement;
  bottom: HTMLElement;
}

/**
 * A station HUD laid out in named zones (hud.css): put each piece in its zone instead of placing
 * it by hand, and the zones keep one fixed gap (--hud-gap) between whatever is showing. `className`
 * is the station's own class on the root (e.g. to set --hud-top and --hud-bottom).
 */
export function hudLayout(className = ''): HudZones {
  const zone = (name: string) => {
    const element = el('div', `ui-hud-zone ui-hud-${name}`);
    element.dataset.zone = name;
    return element;
  };
  const root = el('div', `ui-hud${className ? ` ${className}` : ''}`);
  const top = zone('top');
  const hint = zone('hint');
  const readout = zone('readout');
  const selector = zone('selector');
  const actions = zone('actions');
  const bottom = zone('bottom');
  const dock = el('div', 'ui-hud-dock');
  dock.append(hint, readout, selector, actions, bottom);
  root.append(top, dock);
  return { root, top, hint, readout, selector, actions, bottom };
}

/**
 * Holds a zone (or lets it go): held, it keeps its room but shows nothing and takes no taps, so
 * nothing above it moves. Hiding it (`hidden`) gives its room back instead.
 */
export function holdZone(zone: HTMLElement, held: boolean): void {
  zone.dataset.held = String(held);
  zone.inert = held;
}
