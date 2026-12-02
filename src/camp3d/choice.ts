import { LiveChoice, type KeyValueStore } from '../core';

/** Which camp shows: the castle camp (the default), or the old Phaser camp until it's deleted (C1c-3). */
export type CampStyle = '2d' | '3d';

/**
 * Debug → Options → Camp, kept on the phone: the 3D castle camp is the default (Brandon, Dec 2); the
 * Phaser camp stays behind the switch until C1c-3 deletes it.
 */
export function campStyleChoice(store: KeyValueStore): LiveChoice<CampStyle> {
  return new LiveChoice<CampStyle>(
    'warchest.camp',
    'Camp',
    [
      { value: '2d', label: '2D (old)' },
      { value: '3d', label: '3D' },
    ],
    '3d',
    store,
  );
}
