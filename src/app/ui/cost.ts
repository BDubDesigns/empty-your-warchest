import { el } from './dom';

/**
 * A cost on a card (cost.css): a heading, then what it takes as small tags that wrap ("12/30
 * logs", "Splitting 10"), each one still short of what it needs marked so, and a quiet note under
 * them (why it can't be done yet). The camp's Upgrade shows the next tier's.
 */
export interface Cost {
  root: HTMLElement;
  heading: HTMLElement;
  parts: HTMLElement;
  note: HTMLElement;
}

/** One thing a cost takes, and whether it's still short. */
export interface CostPart {
  text: string;
  short: boolean;
}

/** A kit cost (cost.css). `className` is the screen's own (placing it, test hooks). */
export function uiCost(className = ''): Cost {
  const root = el('div', `ui-cost ${className}`.trim());
  const heading = el('div', 'ui-cost-heading');
  const parts = el('div', 'ui-cost-parts');
  const note = el('div', 'ui-cost-note');
  root.append(heading, parts, note);
  return { root, heading, parts, note };
}

/** Writes a cost: its heading, its parts (short ones marked), and its note (none: hidden). */
export function setCost(
  cost: Cost,
  text: { heading: string; parts: readonly CostPart[]; note?: string },
): void {
  if (cost.heading.textContent !== text.heading) cost.heading.textContent = text.heading;
  const key = text.parts.map((part) => `${part.text}|${String(part.short)}`).join('\n');
  if (cost.parts.dataset.key !== key) {
    cost.parts.dataset.key = key;
    cost.parts.replaceChildren(
      ...text.parts.map((part) => {
        const tag = el('span', 'ui-cost-part', part.text);
        if (part.short) tag.dataset.short = '';
        return tag;
      }),
    );
  }
  const note = text.note ?? '';
  if (cost.note.textContent !== note) cost.note.textContent = note;
}
