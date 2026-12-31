import type { PilotTuning } from './gauntlet-pilot.ts';

/** The pilot settings found to clear levels 1 to 5 (see tests/rings-gauntlet-pilot.test.ts), one line a level. */
export const CLEARS_1: readonly PilotTuning[] = [
  { cruise: 44.08, lookSec: 0.69, lookMin: 16.77, lookMax: 28.78, spring: 3.67, damper: 3.13 }, // 1: 98.9 s, on floor > ramp > floor > wall
  { cruise: 44.32, lookSec: 0.51, lookMin: 16.1, lookMax: 24.8, spring: 3.08, damper: 5.41 }, // 2: 105.1 s, on floor > ramp > wall
  { cruise: 52.84, lookSec: 0.72, lookMin: 15.75, lookMax: 30.98, spring: 2.69, damper: 3.11 }, // 3: 79.6 s, on curve > floor > ramp > floor > floor > ramp > wall
  { cruise: 47.94, lookSec: 0.77, lookMin: 16.59, lookMax: 33.55, spring: 3.22, damper: 5.46 }, // 4: 93.0 s, on curve > curve
  { cruise: 52.04, lookSec: 0.53, lookMin: 18.32, lookMax: 25.18, spring: 3.73, damper: 4.57 }, // 5: 110.7 s, on curve > wall > wall > floor > ramp
];
