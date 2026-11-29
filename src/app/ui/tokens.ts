/**
 * The UI kit's design tokens: every colour, gap, corner, type size, shadow and timing the DOM UI
 * uses, in one place. CSS reads them as custom properties from tokens.css, which is generated from
 * this file (tests/uiTokens.test.ts fails if the two differ; `UPDATE_TOKENS=1 npx vitest run
 * tests/uiTokens.test.ts` rewrites it). Phaser and three.js read them through src/app/theme.ts.
 *
 * The look is wood and parchment, from the scroll banner: dark stained wood with gold trim, ink
 * brown on parchment, cream on wood, and raised brass for the main action.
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
  /** Type sizes in px. */
  text: { xs: 11, sm: 13, md: 15, lg: 18, xl: 22, xxl: 28 },
  /**
   * Control sizes in px: button heights and the square icon button. `tag` is the small button on a
   * thing in the scene (a plot's Skip); its touch area still reaches `touch` round it. `signPost`
   * is how long a sign's post (its pointer) is.
   */
  size: {
    buttonSm: 44,
    button: 56,
    buttonLg: 64,
    icon: 52,
    chip: 52,
    tag: 30,
    touch: 40,
    signPost: 8,
  },
  shadow: {
    /** Under a raised control: a hard lip, then a soft drop. */
    raised: '0 3px 0 #1a120a, 0 5px 10px rgb(0 0 0 / 0.35)',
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

/** Every token as a CSS custom property, `[name, value]`, in a stable order. */
export function tokenProperties(): [string, string][] {
  const out: [string, string][] = [];
  // The shell's long-standing names stay as they were (--bg, --fg, --accent, --hud-gap...).
  for (const [name, value] of Object.entries(tokens.color)) out.push([`--${kebab(name)}`, value]);
  for (const [name, value] of Object.entries(tokens.space)) {
    out.push([name === 'hud' ? '--hud-gap' : `--space-${name}`, px(value)]);
  }
  for (const [name, value] of Object.entries(tokens.radius))
    out.push([`--radius-${name}`, px(value)]);
  for (const [name, value] of Object.entries(tokens.font)) out.push([`--font-${name}`, value]);
  for (const [name, value] of Object.entries(tokens.text)) out.push([`--text-${name}`, px(value)]);
  for (const [name, value] of Object.entries(tokens.size)) {
    out.push([`--size-${kebab(name)}`, px(value)]);
  }
  for (const [name, value] of Object.entries(tokens.shadow)) out.push([`--shadow-${name}`, value]);
  for (const [name, value] of Object.entries(tokens.motion)) {
    out.push([`--motion-${kebab(name)}`, value]);
  }
  return out;
}

/** The contents of tokens.css. */
export function tokenCss(): string {
  const lines = tokenProperties().map(([name, value]) => `  ${name}: ${value};`);
  return [
    '/* Generated from src/app/ui/tokens.ts: change it there, then run',
    ' * UPDATE_TOKENS=1 npx vitest run tests/uiTokens.test.ts */',
    ':root {',
    ...lines,
    '}',
    '',
  ].join('\n');
}
