import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 16 to 20 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_4: readonly PilotTuning[] = [
  { cruise: 38.56, lookSec: 0.58, lookMin: 10.93, lookMax: 27.98, spring: 5.25, damper: 5.68 }, // 16: 134.4 s, on floor > floor > floor > curve > curve > floor > ramp > wall > wall
  { cruise: 41.78, lookSec: 0.41, lookMin: 17.25, lookMax: 26.41, spring: 3.05, damper: 5.37 }, // 17: 104.8 s, on floor > ramp > floor > floor > floor > curve > curve
  { cruise: 38.56, lookSec: 0.58, lookMin: 10.93, lookMax: 27.98, spring: 5.25, damper: 5.68 }, // 18: 138.7 s, on floor > floor > floor > curve > curve > floor > ramp > floor
  { cruise: 46.82, lookSec: 0.31, lookMin: 11.21, lookMax: 22.67, spring: 2.78, damper: 2.49 }, // 19: 117.3 s, on floor > floor > floor > curve > floor > floor > ramp > curve
  { cruise: 49.84, lookSec: 0.53, lookMin: 16.04, lookMax: 28.08, spring: 3.38, damper: 2.7 }, // 20: 99.1 s, on floor > ramp > floor > ramp > wall > floor > curve
];
