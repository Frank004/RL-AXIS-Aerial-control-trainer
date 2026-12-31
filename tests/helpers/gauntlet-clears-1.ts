import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 1 to 5 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_1: readonly PilotTuning[] = [
  { cruise: 56.86, lookSec: 0.71, lookMin: 14.28, lookMax: 35.34, spring: 5.71, damper: 4.24 }, // 1: 83.3 s, on wall > floor > wall
  { cruise: 57.53, lookSec: 0.7, lookMin: 15.98, lookMax: 39.77, spring: 3.85, damper: 5.92 }, // 2: 83.8 s, on floor > wall
  { cruise: 58.81, lookSec: 0.61, lookMin: 13.23, lookMax: 34.82, spring: 3.36, damper: 4.62 }, // 3: 72.4 s, on curve > wall > floor > ramp > wall
  { cruise: 55.64, lookSec: 0.52, lookMin: 9.05, lookMax: 25.97, spring: 2.53, damper: 2.28 }, // 4: 92.7 s, on floor > ramp > curve > curve > curve
  { cruise: 56.96, lookSec: 0.79, lookMin: 13.92, lookMax: 29.84, spring: 2.85, damper: 4.68 }, // 5: 91.0 s, on curve > ramp > curve
];
