import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 1 to 5 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_1: readonly PilotTuning[] = [
  { cruise: 57.44, lookSec: 0.77, lookMin: 11.32, lookMax: 33.9, spring: 2.97, damper: 3.16 }, // 1: 69.6 s, on floor > ramp > wall > wall
  { cruise: 57.91, lookSec: 0.4, lookMin: 13.08, lookMax: 34.94, spring: 3.37, damper: 2.35 }, // 2: 70.0 s, on floor > ramp
  { cruise: 58.01, lookSec: 0.79, lookMin: 16.34, lookMax: 35.92, spring: 4.82, damper: 2.15 }, // 3: 67.4 s, on wall > wall
  { cruise: 59.11, lookSec: 0.76, lookMin: 14.93, lookMax: 36.08, spring: 3.23, damper: 2.58 }, // 4: 69.7 s, on ramp > curve > curve
  { cruise: 55.68, lookSec: 0.53, lookMin: 11.56, lookMax: 36.08, spring: 2.64, damper: 4.99 }, // 5: 78.3 s, on curve > wall > wall > floor > ramp
];
