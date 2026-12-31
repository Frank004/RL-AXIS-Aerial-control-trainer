import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 16 to 20 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_4: readonly PilotTuning[] = [
  { cruise: 42.86, lookSec: 0.56, lookMin: 15.19, lookMax: 25.44, spring: 3.36, damper: 2.3 }, // 16: 123.5 s, on floor > floor > floor > floor > curve > curve > floor > ramp > wall > wall > floor
  { cruise: 41.78, lookSec: 0.41, lookMin: 17.25, lookMax: 26.41, spring: 3.05, damper: 5.37 }, // 17: 104.8 s, on floor > ramp > floor > floor > floor > curve > curve
  { cruise: 57.33, lookSec: 0.76, lookMin: 14.83, lookMax: 32.51, spring: 3.76, damper: 2.87 }, // 18: 101.5 s, on floor > floor > floor > curve > curve > ramp > floor
  { cruise: 58, lookSec: 0.6, lookMin: 17.66, lookMax: 33.89, spring: 5.05, damper: 3.16 }, // 19: 99.8 s, on floor > ramp > floor > floor > floor > curve > floor > tube > tube > tube > floor > ramp > curve > curve
  { cruise: 49.84, lookSec: 0.53, lookMin: 16.04, lookMax: 28.08, spring: 3.38, damper: 2.7 }, // 20: 99.1 s, on floor > ramp > floor > ramp > wall > floor > curve
];
