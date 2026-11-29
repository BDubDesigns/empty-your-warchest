import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { theme } from '../src/app/theme';
import { hex, tokenCss, tokenProperties, tokens } from '../src/app/ui/tokens';

const cssFile = fileURLToPath(new URL('../src/app/ui/tokens.css', import.meta.url));

describe('UI kit tokens', () => {
  it('tokens.css is generated from tokens.ts', () => {
    if (process.env.UPDATE_TOKENS) writeFileSync(cssFile, tokenCss());
    // Run `UPDATE_TOKENS=1 npx vitest run tests/uiTokens.test.ts` after changing tokens.ts.
    expect(readFileSync(cssFile, 'utf8')).toBe(tokenCss());
  });

  it('names every property once', () => {
    const names = tokenProperties().map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^--[a-z0-9-]+$/);
    expect(names).toContain('--hud-gap');
  });

  it('gives Phaser and three.js the same colours as the CSS', () => {
    expect(theme.bg).toBe(tokens.color.bg);
    expect(theme.fgHex).toBe(hex(tokens.color.fg));
    expect(theme.accentHex).toBe(0xc8873a);
    expect(() => hex('#abc')).toThrow();
  });
});
