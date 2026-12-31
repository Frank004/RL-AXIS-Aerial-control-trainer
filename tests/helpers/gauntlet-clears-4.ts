import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 16 to 20 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_4: readonly PilotTuning[] = [
  { cruise: 44.76, lookSec: 0.76, lookMin: 13.69, lookMax: 24.63, spring: 3.09, damper: 5 }, // 16: 118.7 s, on floor > floor > floor > floor > curve > floor > ramp > wall > wall
  { cruise: 41.78, lookSec: 0.41, lookMin: 17.25, lookMax: 26.41, spring: 3.05, damper: 5.37 }, // 17: 104.8 s, on floor > ramp > floor > floor > floor > curve > curve
  { cruise: 41.02, lookSec: 0.71, lookMin: 19.68, lookMax: 26.53, spring: 3.12, damper: 2.83 }, // 18: 125.9 s, on floor > floor > floor > curve > curve > floor > ramp > floor
  { cruise: 45.47, lookSec: 0.76, lookMin: 18.84, lookMax: 25.33, spring: 7.21, damper: 4.41 }, // 19: 127.0 s, on floor > floor > floor > curve > floor > floor > ramp > curve
  { cruise: 49.84, lookSec: 0.53, lookMin: 16.04, lookMax: 28.08, spring: 3.38, damper: 2.7 }, // 20: 99.1 s, on floor > ramp > floor > ramp > wall > floor > curve
];
