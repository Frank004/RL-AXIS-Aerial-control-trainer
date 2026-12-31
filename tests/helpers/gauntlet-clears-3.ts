import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 11 to 15 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_3: readonly PilotTuning[] = [
  { cruise: 43.45, lookSec: 0.52, lookMin: 9.42, lookMax: 24.33, spring: 2.66, damper: 4.26 }, // 11: 98.9 s, on floor > ramp > ceiling > floor > floor > ramp > floor > ramp
  { cruise: 51.22, lookSec: 0.67, lookMin: 14.84, lookMax: 35.58, spring: 3.69, damper: 4.28 }, // 12: 114.6 s, on curve > curve > curve > floor > ramp > floor > wall
  { cruise: 50.34, lookSec: 0.78, lookMin: 19.11, lookMax: 35.89, spring: 3.52, damper: 3.41 }, // 13: 96.7 s, on floor > ramp > floor > curve > wall
  { cruise: 42.17, lookSec: 0.56, lookMin: 18.94, lookMax: 28.18, spring: 2.66, damper: 2.53 }, // 14: 107.2 s, on floor > ramp > wall > floor > floor > floor > floor > floor > ramp > curve > floor
  { cruise: 41.07, lookSec: 0.48, lookMin: 13.63, lookMax: 32.04, spring: 4.2, damper: 4.14 }, // 15: 119.9 s, on curve > curve > floor > ramp > floor > ramp > floor > floor > ramp > wall > wall > floor
];
