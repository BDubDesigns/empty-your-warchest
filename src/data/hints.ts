import type { GameDataInput } from './schema';

export const hints = {
  // A tuning guess (Nov 29): a station's how-to hint shows in full for your first 3 rounds there,
  // then waits behind a ? (Settings → Hints can keep them on, or tuck them away from the start).
  fadeAfterRounds: 3,
} satisfies GameDataInput['hints'];
