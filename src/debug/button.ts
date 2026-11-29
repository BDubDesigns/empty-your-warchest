import { LiveChoice, type KeyValueStore } from '../core';

export type DebugButton = 'shown' | 'hidden';

/**
 * Whether the Debug button shows, kept on this phone: hidden until five quick taps in the
 * bottom-left corner (src/debug/cornerTaps.ts), and the same again hides it.
 */
export function debugButtonChoice(store: KeyValueStore): LiveChoice<DebugButton> {
  return new LiveChoice<DebugButton>(
    'warchest.debugButton',
    'Debug button',
    [
      { value: 'shown', label: 'Shown' },
      { value: 'hidden', label: 'Hidden' },
    ],
    'hidden',
    store,
  );
}
