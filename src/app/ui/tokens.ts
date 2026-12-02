/**
 * The UI kit's design tokens: every colour, gap, corner, type size, shadow and timing the DOM UI
 * uses, in one place. CSS reads them as custom properties from tokens.css, which is generated from
 * this file (tests/uiTokens.test.ts fails if the two differ; `UPDATE_TOKENS=1 npx vitest run
 * tests/uiTokens.test.ts` rewrites it). Phaser and three.js read them through src/app/theme.ts.
 *
 * The look is wood and parchment, from the scroll banner: dark stained wood with gold trim, ink
 * brown on parchment, cream on wood, and raised brass for the main action.
 *
 * Two densities: these are the regular sizes, and `compact` (below) takes over on a short or
 * narrow screen, so the UI scales down with the phone instead of needing a big one. Touch areas
 * never go under `size.touch`.
 */
export const tokens = {
  color: {
    /** The page behind everything. */
    bg: '#1b1f1a',
    ground: '#233021',
    /** Cream: text on wood and on the scene. */
    fg: '#f2ead3',
    muted: '#9c9a8c',
    /** Stained wood, from the darkest (inset shadow) to the lightest (top edge highlight). */
    woodDeep: '#1c130a',
    woodDark: '#2a1e12',
    woodMid: '#3b2817',
    woodLight: '#5c4428',
    /** Aged paper, like the scroll: its face, its shaded edge, and the line round it. */
    parchment: '#f4e6c4',
    parchmentShade: '#d9bf86',
    parchmentEdge: '#b8975a',
    /** Ink brown: text on parchment. */
    ink: '#3b2817',
    inkSoft: '#6b4a2a',
    /** Gold: trim, glyphs, the selected ring. */
    gold: '#f0cd5c',
    goldDeep: '#c9a24a',
    /** Amber: the shell's accent (Phaser's buttons, highlights). */
    accent: '#c8873a',
    accentPressed: '#9e6a2c',
    /** Brass: the main button's face, light to dark, and the lip under it. */
    brassLight: '#f6c77a',
    brass: '#d79a48',
    brassDeep: '#b07230',
    brassShadow: '#8a5522',
    danger: '#c0402a',
    dangerLight: '#f0703c',
    dangerDeep: '#7a2414',
    success: '#5f9e3a',
    successLight: '#8ec75a',
    successDeep: '#35601f',
    /** Hot: the streak pills, from their light top to their deep bottom. */
    hotLight: '#f39a3b',
    hot: '#c0471c',
  },
  /** Spacing steps in px. `hud` is the clear gap between HUD pieces and the screen edge. */
  space: { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, hud: 12 },
  /** Three corner sizes (and the pill, for round ends). */
  radius: { sm: 6, md: 10, lg: 16, pill: 999 },
  font: {
    /** Titles and buttons: Cinzel (SIL OFL, public/fonts/cinzel), then the phone's own serif. */
    display: "'Cinzel', Georgia, 'Times New Roman', serif",
    /** Numbers and small text. */
    body: 'system-ui, sans-serif',
  },
  /**
   * Type sizes in px. `icon` (and its small and large) is a glyph on an icon button; `callout` and
   * `shout` are the big floating words (a callout flash, a wall broken).
   */
  text: {
    xs: 11,
    sm: 13,
    md: 15,
    lg: 18,
    xl: 22,
    xxl: 28,
    iconSm: 18,
    icon: 24,
    iconLg: 28,
    callout: 30,
    shout: 40,
  },
  /**
   * Control sizes in px: button heights and the square icon button. `tag` is the small button on a
   * thing in the scene (a plot's Skip) and `close` the × on a hint's corner; both are drawn small,
   * and their touch areas still reach `touch` round them. `touch` is
   * the floor for anything tapped, in either density (iOS asks 44 pt and Android 48 dp; 40 is ours
   * for small phones). `wide` is the main action's least width, `levelBar` a station's level bar
   * and `star` a card's big stars.
   */
  size: {
    buttonSm: 44,
    button: 56,
    buttonLg: 64,
    icon: 52,
    chip: 52,
    tag: 30,
    close: 22,
    touch: 40,
    wide: 160,
    levelBar: 38,
    star: 48,
  },
  /**
   * The padding inside the kit's pieces, in px: a button's sides (and the small and tag sizes'), a
   * chip's top and sides, a hint's and a pill's, round a tray's chips, and a card's sides, top and
   * the gap between its lines.
   */
  pad: {
    button: 16,
    buttonSm: 12,
    tag: 8,
    chipY: 4,
    chipX: 8,
    hintY: 6,
    hintX: 12,
    pillY: 4,
    pillX: 12,
    tray: 8,
    card: 16,
    cardTop: 24,
    cardGap: 10,
  },
  shadow: {
    /** Under a raised control: a hard lip, then a soft drop. */
    raised: '0 3px 0 #1a120a, 0 5px 10px rgb(0 0 0 / 0.35)',
    /** The same under a small control (a tag, the small size): a 3px lip is too heavy on those. */
    raisedSm: '0 2px 0 #1a120a, 0 4px 8px rgb(0 0 0 / 0.35)',
    pressed: '0 1px 0 #1a120a, 0 2px 4px rgb(0 0 0 / 0.3)',
    /** A panel or tray floating over the scene. */
    panel: '0 4px 12px rgb(0 0 0 / 0.45)',
    /** The selected chip's glow. */
    glow: '0 0 12px rgb(240 205 92 / 0.55)',
    /** Text on the scene, so it reads over anything. */
    text: '0 1px 3px rgb(0 0 0 / 0.8)',
    /** A card over the scene: its dark wood frame, then a deep drop. */
    card: '0 0 0 4px #3b2817, 0 12px 32px rgb(0 0 0 / 0.6)',
    /** A flash's big floating words, so they read over sky and grass alike. */
    flash: '0 2px 0 rgb(28 19 10 / 0.9), 0 3px 8px rgb(0 0 0 / 0.75)',
  },
  motion: {
    fast: '90ms',
    base: '180ms',
    slow: '350ms',
    /** A springy overshoot, for things that pop in or get picked. */
    spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    ease: 'cubic-bezier(0.2, 0.7, 0.3, 1)',
    /** A flash (flash.ts): pops in, holds, then rises away. */
    flash: '1200ms',
    /** A callout (a flash that says more: a level up, an objective done) stays up longer. */
    callout: '2500ms',
    /** A star lighting up on a star meter. */
    starPop: '600ms',
    /** A card's stars pop in one after another, this far apart. */
    starStagger: '180ms',
  },
} as const;

/**
 * The compact density: on a screen under `below` px tall or wide (a cheap 360×640 phone, or
 * 320×568), these replace the regular sizes. Smaller type, less padding, smaller gaps (the HUD's
 * edge gap too) and lower buttons; never a touch area under `size.touch`. Debug → UI kit can force
 * either density (`data-density` on the page's root) to judge it on any phone.
 */
export const compact = {
  below: { height: 720, width: 380 },
  space: { 1: 3, 2: 6, 3: 8, 4: 12, 5: 16, hud: 8 },
  text: {
    sm: 12,
    md: 13,
    lg: 16,
    xl: 19,
    xxl: 24,
    iconSm: 16,
    icon: 20,
    iconLg: 24,
    callout: 26,
    shout: 34,
  },
  size: {
    buttonSm: 40,
    button: 46,
    buttonLg: 52,
    icon: 44,
    chip: 44,
    wide: 132,
    levelBar: 34,
    star: 38,
  },
  pad: {
    button: 10,
    buttonSm: 8,
    tag: 6,
    chipY: 3,
    chipX: 5,
    hintY: 4,
    hintX: 8,
    pillY: 3,
    pillX: 9,
    tray: 5,
    card: 12,
    cardTop: 16,
    cardGap: 6,
  },
} as const satisfies {
  below: { height: number; width: number };
  space: Partial<Record<keyof typeof tokens.space, number>>;
  text: Partial<Record<keyof typeof tokens.text, number>>;
  size: Partial<Record<keyof typeof tokens.size, number>>;
  pad: Partial<Record<keyof typeof tokens.pad, number>>;
};

/** A motion token in milliseconds (`'1200ms'` is 1200), for the timers that match it. */
export function ms(time: string): number {
  const match = /^(\d+(?:\.\d+)?)ms$/.exec(time);
  if (!match?.[1]) throw new Error(`Not a time in ms: ${time}`);
  return Number(match[1]);
}

/** `#rrggbb` as a number, for Phaser and three.js. */
export function hex(color: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`Not a #rrggbb colour: ${color}`);
  return Number.parseInt(color.slice(1), 16);
}

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const px = (value: number): string => `${String(value)}px`;

/** The px groups' CSS names: `--space-2`, `--text-md`, `--size-button-sm`, `--pad-chip-y`. */
function pxProperties(
  groups: Partial<Record<'space' | 'radius' | 'text' | 'size' | 'pad', Record<string, number>>>,
): [string, string][] {
  const out: [string, string][] = [];
  for (const [group, values] of Object.entries(groups)) {
    for (const [name, value] of Object.entries(values)) {
      // The shell's long-standing name stays as it was (--hud-gap).
      const prop = group === 'space' && name === 'hud' ? '--hud-gap' : `--${group}-${kebab(name)}`;
      out.push([prop, px(value)]);
    }
  }
  return out;
}

/** Every token as a CSS custom property, `[name, value]`, in a stable order. */
export function tokenProperties(): [string, string][] {
  const out: [string, string][] = [];
  // The shell's long-standing names stay as they were (--bg, --fg, --accent, --hud-gap...).
  for (const [name, value] of Object.entries(tokens.color)) out.push([`--${kebab(name)}`, value]);
  out.push(...pxProperties({ space: tokens.space, radius: tokens.radius }));
  for (const [name, value] of Object.entries(tokens.font)) out.push([`--font-${name}`, value]);
  out.push(...pxProperties({ text: tokens.text, size: tokens.size, pad: tokens.pad }));
  for (const [name, value] of Object.entries(tokens.shadow))
    out.push([`--shadow-${kebab(name)}`, value]);
  for (const [name, value] of Object.entries(tokens.motion)) {
    out.push([`--motion-${kebab(name)}`, value]);
  }
  return out;
}

/** The compact density's properties: only the ones it changes. */
export function compactProperties(): [string, string][] {
  const { space, text, size, pad } = compact;
  return pxProperties({ space, text, size, pad });
}

/** The media query under which the compact density applies (unless the page forces one). */
export function compactQuery(): string {
  // Just under each width, so a phone exactly `below` px stays regular.
  const under = (value: number) => px(value - 0.02);
  return `(max-height: ${under(compact.below.height)}), (max-width: ${under(compact.below.width)})`;
}

/** The contents of tokens.css. */
export function tokenCss(): string {
  const block = (props: [string, string][], indent: string) =>
    props.map(([name, value]) => `${indent}${name}: ${value};`);
  return [
    '/* Generated from src/app/ui/tokens.ts: change it there, then run',
    ' * UPDATE_TOKENS=1 npx vitest run tests/uiTokens.test.ts */',
    ':root {',
    ...block(tokenProperties(), '  '),
    '}',
    '',
    '/* Compact: a short or narrow screen, unless the page forces regular (Debug → UI kit). */',
    `@media ${compactQuery()} {`,
    "  :root:not([data-density='regular']) {",
    ...block(compactProperties(), '    '),
    '  }',
    '}',
    '',
    '/* Compact forced, on any screen. */',
    ":root[data-density='compact'] {",
    ...block(compactProperties(), '  '),
    '}',
    '',
  ].join('\n');
}

/**
 * A px token as it is now on `element` (`'--hud-gap'` is 12, or 8 when compact), for code that
 * measures the layout. Falls back to the regular value if it can't be read.
 */
export function cssPx(element: Element, name: string, fallback: number): number {
  const value = Number.parseFloat(getComputedStyle(element).getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
}
