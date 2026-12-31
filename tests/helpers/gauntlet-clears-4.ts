import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 16 to 20 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_4: readonly PilotTuning[] = [
  { cruise: 38.56, lookSec: 0.58, lookMin: 10.93, lookMax: 27.98, spring: 5.25, damper: 5.68 }, // 16: 134.4 s, on floor > floor > floor > curve > curve > floor > ramp > wall > wall
  { cruise: 41.78, lookSec: 0.41, lookMin: 17.25, lookMax: 26.41, spring: 3.05, damper: 5.37 }, // 17: 104.8 s, on floor > ramp > floor > floor > floor > curve > curve
  { cruise: 38.56, lookSec: 0.58, lookMin: 10.93, lookMax: 27.98, spring: 5.25, damper: 5.68 }, // 18: 138.7 s, on floor > floor > floor > curve > curve > floor > ramp > floor
  { cruise: 53.14, lookSec: 0.67, lookMin: 14.97, lookMax: 27.54, spring: 5.72, damper: 5.43 }, // 19: 107.4 s, on floor > floor > floor > curve > floor > floor > ramp > curve > curve
  { cruise: 49.84, lookSec: 0.53, lookMin: 16.04, lookMax: 28.08, spring: 3.38, damper: 2.7 }, // 20: 99.1 s, on floor > ramp > floor > ramp > wall > floor > curve
];
