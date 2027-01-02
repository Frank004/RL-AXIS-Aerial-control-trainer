import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 6 to 10 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_2: readonly PilotTuning[] = [
  { cruise: 38.44, lookSec: 0.6, lookMin: 17.02, lookMax: 33.54, spring: 3.73, damper: 3.4 }, // 6: 121.4 s, on floor > ramp > floor > ramp > curve > floor > ramp > floor > curve > curve
  { cruise: 38.45, lookSec: 0.59, lookMin: 15.12, lookMax: 22.4, spring: 3.76, damper: 4.38 }, // 7: 113.9 s, on wall > floor > ramp > wall > wall > floor > ramp > wall > wall > floor > ramp > curve > curve
  { cruise: 49, lookSec: 0.64, lookMin: 17.56, lookMax: 30.58, spring: 5.44, damper: 5.66 }, // 8: 135.1 s, on curve > curve > floor > ramp
  { cruise: 47.21, lookSec: 0.51, lookMin: 14.69, lookMax: 34.43, spring: 2.73, damper: 2.3 }, // 9: 107.8 s, on floor > wall > floor > floor > floor > floor > ramp > floor > curve
  { cruise: 47.21, lookSec: 0.51, lookMin: 14.69, lookMax: 34.43, spring: 2.73, damper: 2.3 }, // 10: 95.6 s, on curve > curve > ramp > curve > floor
];
