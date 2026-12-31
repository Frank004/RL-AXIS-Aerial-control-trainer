import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 6 to 10 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_2: readonly PilotTuning[] = [
  { cruise: 52.09, lookSec: 0.78, lookMin: 16.27, lookMax: 32.94, spring: 2.84, damper: 5.53 }, // 6: 113.1 s, on floor > ramp > ramp > curve > floor > ramp > curve > curve
  { cruise: 48.26, lookSec: 0.53, lookMin: 12.84, lookMax: 30.91, spring: 2.69, damper: 4.04 }, // 7: 105.2 s, on wall > floor > ramp > wall > wall > floor > ramp > wall > wall
  { cruise: 50.76, lookSec: 0.78, lookMin: 13.54, lookMax: 24.26, spring: 3.41, damper: 2.4 }, // 8: 105.3 s, on floor > ramp > curve > curve > floor > ramp > curve > floor
  { cruise: 57.39, lookSec: 0.49, lookMin: 8.08, lookMax: 30.94, spring: 2.8, damper: 3.21 }, // 9: 95.8 s, on floor > wall > floor > floor > floor > floor > ramp > curve
  { cruise: 54.06, lookSec: 0.74, lookMin: 14.56, lookMax: 38.14, spring: 2.55, damper: 3.91 }, // 10: 87.5 s, on curve > curve > curve > floor > ramp > curve
];
