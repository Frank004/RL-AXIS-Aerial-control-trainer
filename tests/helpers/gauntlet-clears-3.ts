import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 11 to 15 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_3: readonly PilotTuning[] = [
  { cruise: 44.25, lookSec: 0.78, lookMin: 16.51, lookMax: 29.78, spring: 3.28, damper: 4.69 }, // 11: 89.2 s, on floor > ramp > floor > ramp > floor
  { cruise: 46.27, lookSec: 0.77, lookMin: 12.44, lookMax: 33.64, spring: 2.82, damper: 5.01 }, // 12: 94.5 s, on curve > curve > floor > ramp > wall
  { cruise: 47.85, lookSec: 0.32, lookMin: 11.04, lookMax: 24.84, spring: 5.65, damper: 5.08 }, // 13: 102.3 s, on ramp > floor > curve > floor > floor > floor > floor > ramp > wall
  { cruise: 40.33, lookSec: 0.46, lookMin: 17.52, lookMax: 33.26, spring: 3.26, damper: 2.71 }, // 14: 108.4 s, on ramp > wall > curve > curve > floor > floor > floor > floor > ramp > curve > floor
  { cruise: 42.14, lookSec: 0.75, lookMin: 9.46, lookMax: 28.75, spring: 3.19, damper: 4.78 }, // 15: 103.3 s, on floor > ramp > floor
];
