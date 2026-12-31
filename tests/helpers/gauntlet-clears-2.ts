import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 6 to 10 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_2: readonly PilotTuning[] = [
  { cruise: 43.71, lookSec: 0.55, lookMin: 17.35, lookMax: 25.95, spring: 4.72, damper: 5.35 }, // 6: 93.5 s, on floor > ramp > floor > ramp > floor
  { cruise: 41.9, lookSec: 0.78, lookMin: 18.25, lookMax: 29.8, spring: 4.25, damper: 5.53 }, // 7: 87.6 s, on wall > floor > ramp > wall > floor > ramp > wall > floor > ramp
  { cruise: 54.57, lookSec: 0.46, lookMin: 15.49, lookMax: 38.86, spring: 2.73, damper: 2.23 }, // 8: 84.9 s, on ramp > floor > wall > wall > floor > floor > floor > floor > ramp
  { cruise: 39.81, lookSec: 0.43, lookMin: 13.72, lookMax: 35.87, spring: 5.39, damper: 5.16 }, // 9: 104.7 s, on floor > floor > ramp > floor > floor > floor
  { cruise: 54.84, lookSec: 0.57, lookMin: 9.52, lookMax: 39.72, spring: 4.52, damper: 3.39 }, // 10: 83.9 s, on curve > floor > ramp > wall > wall > floor > floor > ramp > curve > floor
];
