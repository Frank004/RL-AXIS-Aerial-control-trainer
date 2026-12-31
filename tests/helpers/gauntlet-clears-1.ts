import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 1 to 5 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_1: readonly PilotTuning[] = [
  { cruise: 55.79, lookSec: 0.49, lookMin: 16.51, lookMax: 23.1, spring: 2.71, damper: 2.42 }, // 1: 80.8 s, on floor > ramp > wall > floor > wall
  { cruise: 51.64, lookSec: 0.7, lookMin: 10.39, lookMax: 24.53, spring: 5.45, damper: 4.34 }, // 2: 86.6 s, on floor > curve > floor > ramp > wall
  { cruise: 57.85, lookSec: 0.71, lookMin: 16.11, lookMax: 36.25, spring: 3.1, damper: 4.53 }, // 3: 72.2 s, on wall > floor > ramp > wall
  { cruise: 54.58, lookSec: 0.5, lookMin: 9.6, lookMax: 39.83, spring: 4.47, damper: 5.57 }, // 4: 90.7 s, on floor > ramp > curve > floor > curve > curve
  { cruise: 53.4, lookSec: 0.38, lookMin: 16.61, lookMax: 38.3, spring: 2.52, damper: 3.79 }, // 5: 82.5 s, on curve > wall > wall > floor > ramp > curve > curve
];
