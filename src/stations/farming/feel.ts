import { LiveTuning, type KeyValueStore, type Tunable } from '../../core';
import type { FarmingFeel } from '../../data';

/** Slider ranges for the debug menu's live tuning panel. */
export const farmingTunables: readonly Tunable[] = [
  { key: 'shovelRate', label: 'Shovel digs (m a second)', min: 0.02, max: 0.2, step: 0.005 },
  { key: 'spadeRate', label: 'Spade digs (m a second)', min: 0.005, max: 0.08, step: 0.001 },
  { key: 'bootRate', label: 'Boot kicks back (m a second)', min: 0.03, max: 0.4, step: 0.01 },
  { key: 'pourRate', label: 'Can soaks (a wetting a second)', min: 0.5, max: 8, step: 0.1 },
  { key: 'pushPerMetre', label: 'Push moves (heaps a metre)', min: 1, max: 20, step: 0.5 },
  { key: 'liftPx', label: 'Stream lands above the finger (px)', min: 0, max: 160, step: 5 },
  {
    key: 'scoopSeconds',
    label: 'A scoop of dirt every (s)',
    min: 0.1,
    max: 1,
    step: 0.02,
    more: true,
  },
  { key: 'shakeStrength', label: 'Shake strength', min: 0, max: 3, step: 0.1, more: true },
  { key: 'buzzScoopMs', label: 'Vibrate: a scoop (ms)', min: 0, max: 60, step: 1, more: true },
  { key: 'buzzKickMs', label: 'Vibrate: a kick (ms)', min: 0, max: 60, step: 1, more: true },
  { key: 'buzzBandMs', label: 'Vibrate: in the ring (ms)', min: 0, max: 80, step: 1, more: true },
  { key: 'buzzSeedMs', label: 'Vibrate: a seed in (ms)', min: 0, max: 60, step: 1, more: true },
  { key: 'buzzPushMs', label: 'Vibrate: a push (ms)', min: 0, max: 40, step: 1, more: true },
  { key: 'buzzPuddleMs', label: 'Vibrate: a puddle (ms)', min: 0, max: 80, step: 1, more: true },
  { key: 'buzzHarvestMs', label: 'Vibrate: a harvest (ms)', min: 0, max: 80, step: 1, more: true },
];

export function farmingFeel(defaults: FarmingFeel, store: KeyValueStore): LiveTuning<FarmingFeel> {
  return new LiveTuning('farming', defaults, farmingTunables, store);
}
