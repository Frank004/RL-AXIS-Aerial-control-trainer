import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 1 to 5 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_1: readonly PilotTuning[] = [
  { cruise: 46.62, lookSec: 0.34, lookMin: 11.27, lookMax: 35.88, spring: 4.24, damper: 4.11 }, // 1: 85.1 s, on floor > ramp > wall > wall
  { cruise: 48.4, lookSec: 0.59, lookMin: 10.41, lookMax: 35.3, spring: 5.42, damper: 5.24 }, // 2: 81.2 s, on floor > floor > ramp
  { cruise: 50, lookSec: 0.45, lookMin: 14, lookMax: 30, spring: 4.5, damper: 3.2 }, // 3: 81.6 s, on wall > floor > ramp > wall
  { cruise: 52.04, lookSec: 0.53, lookMin: 18.32, lookMax: 25.18, spring: 3.73, damper: 4.57 }, // 4: 74.9 s, on floor > ramp > curve
  { cruise: 55.93, lookSec: 0.43, lookMin: 12.83, lookMax: 22.24, spring: 4.48, damper: 5.49 }, // 5: 81.6 s, on curve > wall > wall > floor > ramp
];
