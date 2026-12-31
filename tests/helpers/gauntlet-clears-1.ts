import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 1 to 5 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_1: readonly PilotTuning[] = [
  { cruise: 44.08, lookSec: 0.69, lookMin: 16.77, lookMax: 28.78, spring: 3.67, damper: 3.13 }, // 1: 98.9 s, on floor > ramp > floor > wall
  { cruise: 44.32, lookSec: 0.51, lookMin: 16.1, lookMax: 24.8, spring: 3.08, damper: 5.41 }, // 2: 105.1 s, on floor > ramp > wall
  { cruise: 40.05, lookSec: 0.48, lookMin: 14.64, lookMax: 22.12, spring: 3.88, damper: 2.59 }, // 3: 97.8 s, on floor > ramp > floor > wall > floor > ramp > wall
  { cruise: 55.64, lookSec: 0.52, lookMin: 9.05, lookMax: 25.97, spring: 2.53, damper: 2.28 }, // 4: 92.7 s, on floor > ramp > curve > curve > curve
  { cruise: 52.04, lookSec: 0.53, lookMin: 18.32, lookMax: 25.18, spring: 3.73, damper: 4.57 }, // 5: 110.7 s, on curve > wall > wall > floor > ramp
];
