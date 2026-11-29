import { LiveChoice, type KeyValueStore } from '../core';

/** Which camp shows: the Phaser camp (the default), or the castle camp while it's a preview. */
export type CampStyle = '2d' | '3d';

/**
 * Debug → Options → Camp: the 3D castle camp (C1a) behind a switch, kept on the phone, until it
 * replaces the Phaser camp (C1c).
 */
export function campStyleChoice(store: KeyValueStore): LiveChoice<CampStyle> {
  return new LiveChoice<CampStyle>(
    'warchest.camp',
    'Camp',
    [
      { value: '2d', label: '2D' },
      { value: '3d', label: '3D (preview)' },
    ],
    '2d',
    store,
  );
}
