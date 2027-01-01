import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 6 to 10 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_2: readonly PilotTuning[] = [
  { cruise: 44.6, lookSec: 0.62, lookMin: 12.34, lookMax: 39.47, spring: 4.59, damper: 2.82 }, // 6: 116.4 s, on floor > ramp > floor > ramp > floor > curve > floor > ramp > curve > curve
  { cruise: 54.13, lookSec: 0.44, lookMin: 8.67, lookMax: 39.34, spring: 2.78, damper: 4.06 }, // 7: 94.6 s, on wall > wall > wall > floor > ramp > wall > floor > ramp > curve > curve
  { cruise: 44.96, lookSec: 0.71, lookMin: 16, lookMax: 26.78, spring: 8.45, damper: 5.62 }, // 8: 116.2 s, on floor > ramp > curve > curve > floor > ramp
  { cruise: 57.39, lookSec: 0.49, lookMin: 8.08, lookMax: 30.94, spring: 2.8, damper: 3.21 }, // 9: 95.8 s, on floor > wall > floor > floor > floor > floor > ramp > curve
  { cruise: 41.02, lookSec: 0.71, lookMin: 19.68, lookMax: 26.53, spring: 3.12, damper: 2.83 }, // 10: 102.0 s, on curve > curve > curve > floor > ramp > curve > floor
];
