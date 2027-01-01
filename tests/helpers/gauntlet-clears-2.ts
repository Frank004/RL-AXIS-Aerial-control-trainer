import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 6 to 10 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_2: readonly PilotTuning[] = [
  { cruise: 44.6, lookSec: 0.62, lookMin: 12.34, lookMax: 39.47, spring: 4.59, damper: 2.82 }, // 6: 116.4 s, on floor > ramp > floor > ramp > floor > curve > floor > ramp > curve > curve
  { cruise: 54.13, lookSec: 0.44, lookMin: 8.67, lookMax: 39.34, spring: 2.78, damper: 4.06 }, // 7: 94.6 s, on wall > wall > wall > floor > ramp > wall > floor > ramp > curve > curve
  { cruise: 41.69, lookSec: 0.79, lookMin: 19.86, lookMax: 30.81, spring: 5.82, damper: 5.96 }, // 8: 143.6 s, on floor > ramp > floor > curve > curve > ceiling > floor > ramp
  { cruise: 46.32, lookSec: 0.32, lookMin: 19.69, lookMax: 24.24, spring: 2.7, damper: 2.33 }, // 9: 111.2 s, on floor > wall > floor > floor > floor > floor > ramp > floor > curve
  { cruise: 39.03, lookSec: 0.64, lookMin: 14.09, lookMax: 32.38, spring: 2.62, damper: 2.13 }, // 10: 99.4 s, on curve > curve > curve > ramp > floor
];
