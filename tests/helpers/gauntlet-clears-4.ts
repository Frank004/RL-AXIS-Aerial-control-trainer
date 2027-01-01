import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 16 to 20 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_4: readonly PilotTuning[] = [
  { cruise: 42.76, lookSec: 0.8, lookMin: 19.57, lookMax: 32.81, spring: 4.2, damper: 3.23 }, // 16: 123.6 s, on floor > floor > floor > floor > curve > floor > ramp > wall > wall > floor
  { cruise: 42.42, lookSec: 0.42, lookMin: 16.76, lookMax: 38.45, spring: 3.34, damper: 3.54 }, // 17: 98.2 s, on floor > ramp > floor > floor > floor > floor > curve > curve
  { cruise: 41.12, lookSec: 0.42, lookMin: 11.02, lookMax: 30.62, spring: 4.01, damper: 3.66 }, // 18: 124.1 s, on floor > floor > floor > curve > curve > floor > ramp > floor
  { cruise: 41.95, lookSec: 0.65, lookMin: 13.16, lookMax: 25.44, spring: 3.62, damper: 2.91 }, // 19: 122.9 s, on floor > ramp > floor > floor > floor > curve > floor > floor > ramp > curve > curve
  { cruise: 38.71, lookSec: 0.61, lookMin: 17.86, lookMax: 34.23, spring: 4.15, damper: 5.34 }, // 20: 110.4 s, on tube > floor > ramp > floor > floor > ramp > wall > floor > curve
];
