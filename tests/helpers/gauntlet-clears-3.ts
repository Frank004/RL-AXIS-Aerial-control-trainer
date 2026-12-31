import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 11 to 15 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_3: readonly PilotTuning[] = [
  { cruise: 43.45, lookSec: 0.52, lookMin: 9.42, lookMax: 24.33, spring: 2.66, damper: 4.26 }, // 11: 98.9 s, on floor > ramp > ceiling > floor > floor > ramp > floor > ramp
  { cruise: 51.22, lookSec: 0.67, lookMin: 14.84, lookMax: 35.58, spring: 3.69, damper: 4.28 }, // 12: 114.6 s, on curve > curve > curve > floor > ramp > floor > wall
  { cruise: 38.48, lookSec: 0.57, lookMin: 18.68, lookMax: 28.39, spring: 3.33, damper: 2.22 }, // 13: 100.8 s, on floor > ramp > floor > curve > curve > floor > ramp > wall > floor
  { cruise: 42.17, lookSec: 0.56, lookMin: 18.94, lookMax: 28.18, spring: 2.66, damper: 2.53 }, // 14: 107.2 s, on floor > ramp > wall > floor > floor > floor > floor > floor > ramp > curve > floor
  { cruise: 52.95, lookSec: 0.7, lookMin: 11.48, lookMax: 39.7, spring: 4.51, damper: 3.68 }, // 15: 112.1 s, on curve > floor > ramp > floor > ramp > floor > ramp > wall > wall > floor
];
