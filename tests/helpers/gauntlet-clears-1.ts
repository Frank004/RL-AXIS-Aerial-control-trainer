import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 1 to 5 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_1: readonly PilotTuning[] = [
  { cruise: 48.4, lookSec: 0.59, lookMin: 10.41, lookMax: 35.3, spring: 5.42, damper: 5.24 }, // 1: 95.5 s, on floor > ramp > curve > wall > floor > wall
  { cruise: 44.76, lookSec: 0.76, lookMin: 13.69, lookMax: 24.63, spring: 3.09, damper: 5 }, // 2: 101.0 s, on floor > curve > floor > ramp > wall
  { cruise: 49.72, lookSec: 0.54, lookMin: 11.45, lookMax: 25.75, spring: 4.82, damper: 3.32 }, // 3: 83.0 s, on floor > ramp > wall > floor > ramp > wall
  { cruise: 43.4, lookSec: 0.72, lookMin: 17.86, lookMax: 24.16, spring: 5.49, damper: 5.39 }, // 4: 103.5 s, on curve > floor > ramp > curve > curve
  { cruise: 45.69, lookSec: 0.49, lookMin: 14.31, lookMax: 37.98, spring: 3.66, damper: 2.71 }, // 5: 99.8 s, on curve > wall > wall > floor > ramp > curve
];
