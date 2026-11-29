import type { GameDataInput } from './schema';

// The scroll banner (src/app/scrollBanner.ts). Brandon, Nov 28: it covered the trees near the top,
// so it opens big in the middle like a title card, then docks at the bottom under the Chop
// buttons. Feel numbers are first guesses, to tune on a phone.
export const banner = {
  rollSeconds: 0.65,
  padding: 64,
  minWidth: 220,
  margin: 12,
  card: { scale: 1.7, holdSeconds: 1.4, moveSeconds: 0.6 },
  dock: { gap: 6, scale: 1, minScale: 0.6 },
} satisfies GameDataInput['banner'];
