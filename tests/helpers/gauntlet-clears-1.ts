import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 1 to 5 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_1: readonly PilotTuning[] = [
  { cruise: 55.79, lookSec: 0.49, lookMin: 16.51, lookMax: 23.1, spring: 2.71, damper: 2.42 }, // 1: 80.8 s, on floor > ramp > wall > floor > wall
  { cruise: 38.08, lookSec: 0.33, lookMin: 14.51, lookMax: 34.22, spring: 4.54, damper: 5.67 }, // 2: 104.7 s, on floor > curve > floor > ramp > wall
  { cruise: 45.13, lookSec: 0.56, lookMin: 14.16, lookMax: 29.32, spring: 2.7, damper: 2.64 }, // 3: 100.6 s, on curve > floor > ramp > floor > wall > floor > ramp > wall
  { cruise: 41.64, lookSec: 0.35, lookMin: 13.02, lookMax: 30.46, spring: 4.19, damper: 3.42 }, // 4: 100.0 s, on floor > curve > floor > ramp > curve > curve
  { cruise: 53.55, lookSec: 0.67, lookMin: 18.94, lookMax: 26.35, spring: 2.65, damper: 2.67 }, // 5: 94.5 s, on curve > wall > wall > floor > ramp > curve > curve
];
