import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 11 to 15 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_3: readonly PilotTuning[] = [
  { cruise: 39.72, lookSec: 0.65, lookMin: 11.38, lookMax: 31.58, spring: 6.2, damper: 4.61 }, // 11: 125.4 s, on floor > ramp > ceiling > floor > tube > tube > tube > tube > tube > floor > ramp > floor > ramp
  { cruise: 38.91, lookSec: 0.57, lookMin: 13.17, lookMax: 36.95, spring: 4.84, damper: 3.94 }, // 12: 134.3 s, on floor > ramp > curve > curve > curve > floor > ramp > floor > floor > ramp > wall
  { cruise: 42.51, lookSec: 0.55, lookMin: 16.3, lookMax: 36.47, spring: 2.83, damper: 2.79 }, // 13: 94.8 s, on floor > ramp > floor > curve > curve > ramp > wall
  { cruise: 42.25, lookSec: 0.69, lookMin: 14.93, lookMax: 26.82, spring: 4.29, damper: 2.93 }, // 14: 110.3 s, on floor > ramp > wall > floor > floor > floor > floor > floor > ramp > curve > floor
  { cruise: 39.92, lookSec: 0.7, lookMin: 8.17, lookMax: 32.85, spring: 3.25, damper: 3.22 }, // 15: 125.8 s, on curve > curve > floor > ramp > floor > ramp > floor > floor > ramp > wall > wall > floor
];
