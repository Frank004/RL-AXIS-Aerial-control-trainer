import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 16 to 20 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_4: readonly PilotTuning[] = [
  { cruise: 43.18, lookSec: 0.51, lookMin: 10.58, lookMax: 35.24, spring: 4.55, damper: 3.76 }, // 16: 114.8 s, on floor > floor > floor > floor > curve > floor > ramp > wall > wall
  { cruise: 46.57, lookSec: 0.69, lookMin: 11.73, lookMax: 37.67, spring: 3.14, damper: 4.62 }, // 17: 93.8 s, on floor > ramp > floor > floor > floor > floor > curve > curve
  { cruise: 47.21, lookSec: 0.51, lookMin: 14.69, lookMax: 34.43, spring: 2.73, damper: 2.3 }, // 18: 124.5 s, on floor > floor > floor > curve > curve > floor > ramp > floor
  { cruise: 50.87, lookSec: 0.47, lookMin: 16.42, lookMax: 24.29, spring: 4.37, damper: 4.37 }, // 19: 133.5 s, on floor > ramp > floor > floor > floor > curve > floor > tube > tube > tube > tube > tube > tube > tube > tube > tube > floor > ramp > curve > curve
  { cruise: 41.76, lookSec: 0.6, lookMin: 12.58, lookMax: 34.08, spring: 5.27, damper: 4.69 }, // 20: 121.1 s, on ramp > floor > floor > ramp > wall > floor > curve
];
