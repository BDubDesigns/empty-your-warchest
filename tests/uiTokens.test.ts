import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { theme } from '../src/app/theme';
import {
  compact,
  compactProperties,
  compactQuery,
  hex,
  tokenCss,
  tokenProperties,
  tokens,
} from '../src/app/ui/tokens';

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

  it('compact only shrinks tokens there are, and never past the touch floor', () => {
    const regular = new Map(tokenProperties());
    for (const [name, value] of compactProperties()) {
      expect(regular.has(name), name).toBe(true);
      expect(Number.parseFloat(value), name).toBeLessThanOrEqual(
        Number.parseFloat(regular.get(name) ?? ''),
      );
    }
    // Every control drawn smaller than a touch area is the tag or a hint's ×, which keep a touch
    // frame round them.
    const sizes = { ...tokens.size, ...compact.size };
    for (const [name, value] of Object.entries(sizes)) {
      if (name === 'tag' || name === 'close' || name === 'levelBar' || name === 'star') continue;
      expect(value, name).toBeGreaterThanOrEqual(tokens.size.touch);
    }
    expect(compact.size).not.toHaveProperty('touch');
  });

  it('puts compact under its media query, and lets the page force either density', () => {
    const css = tokenCss();
    expect(compactQuery()).toBe('(max-height: 719.98px), (max-width: 379.98px)');
    expect(css).toContain(`@media ${compactQuery()} {`);
    expect(css).toContain(":root:not([data-density='regular'])");
    expect(css).toContain(":root[data-density='compact']");
  });
});
