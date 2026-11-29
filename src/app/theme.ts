import { hex, tokens } from './ui/tokens';

const { color } = tokens;

/**
 * The shell's colours for Phaser and three.js, read from the UI kit's tokens (src/app/ui/tokens.ts)
 * so the canvas and the CSS can't drift. The few colours only the canvases use live here.
 */
export const theme = {
  font: tokens.font.body,
  bg: color.bg,
  ground: color.ground,
  fg: color.fg,
  fgHex: hex(color.fg),
  muted: color.muted,
  mutedHex: hex(color.muted),
  gridHex: 0x33382f,
  accentHex: hex(color.accent),
  accentPressedHex: hex(color.accentPressed),
  tileHex: 0x2f3a2c,
  tilePressedHex: 0x3d4a39,
  chestHex: 0x6b4a22,
  chestPressedHex: 0x86602f,
} as const;
