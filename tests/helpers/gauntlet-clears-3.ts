import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 11 to 15 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_3: readonly PilotTuning[] = [
  { cruise: 43.45, lookSec: 0.52, lookMin: 9.42, lookMax: 24.33, spring: 2.66, damper: 4.26 }, // 11: 98.9 s, on floor > ramp > ceiling > floor > floor > ramp > floor > ramp
  { cruise: 40.3, lookSec: 0.63, lookMin: 14.78, lookMax: 34.68, spring: 2.69, damper: 2.37 }, // 12: 111.6 s, on floor > ramp > curve > curve > curve > curve > floor > ramp > floor > floor > ramp > wall
  { cruise: 50.34, lookSec: 0.78, lookMin: 19.11, lookMax: 35.89, spring: 3.52, damper: 3.41 }, // 13: 96.7 s, on floor > ramp > floor > curve > wall
  { cruise: 42.17, lookSec: 0.56, lookMin: 18.94, lookMax: 28.18, spring: 2.66, damper: 2.53 }, // 14: 107.2 s, on floor > ramp > wall > floor > floor > floor > floor > floor > ramp > curve > floor
  { cruise: 39.6, lookSec: 0.44, lookMin: 9.23, lookMax: 38.29, spring: 3.12, damper: 2.84 }, // 15: 111.0 s, on curve > curve > floor > ramp > floor > ramp > floor > floor > ramp > wall > wall > floor
];
