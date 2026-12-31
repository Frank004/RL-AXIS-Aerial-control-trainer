import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 16 to 20 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_4: readonly PilotTuning[] = [
  { cruise: 43.67, lookSec: 0.76, lookMin: 8.08, lookMax: 26.97, spring: 3.46, damper: 2.19 }, // 16: 100.1 s, on wall > floor > floor > ramp > floor
  { cruise: 38.43, lookSec: 0.76, lookMin: 11.26, lookMax: 38.39, spring: 2.83, damper: 2.73 }, // 17: 103.8 s, on floor > ramp > floor > ramp > curve > floor > floor > floor
  { cruise: 42.45, lookSec: 0.56, lookMin: 13.97, lookMax: 29.61, spring: 5.13, damper: 4.95 }, // 18: 107.0 s, on floor > ramp > wall > wall > floor > ramp > curve
  { cruise: 53.6, lookSec: 0.66, lookMin: 17.14, lookMax: 32.56, spring: 4.27, damper: 2.8 }, // 19: 86.7 s, on floor > floor > floor > floor > ramp
  { cruise: 45.77, lookSec: 0.68, lookMin: 11.7, lookMax: 33.69, spring: 3.16, damper: 4.11 }, // 20: 89.2 s, on floor > ramp > floor > wall > wall > floor
];
