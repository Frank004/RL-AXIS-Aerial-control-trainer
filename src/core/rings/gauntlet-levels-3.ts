import { RUN, type LevelSpec } from './gauntlet-builder.ts';

/**
 * Levels 11 to 15 of the Gauntlet, the third world: three and four pieces in a row.
 *
 * A level is its name and the runs it is made of, forty rings in all. A run used by this world alone
 * is written here, with the builder's pieces; one that more worlds share is in gauntlet-builder.ts.
 */
export const LEVELS_3: readonly LevelSpec[] = [
  { en: 'Corkscrew', es: 'Sacacorchos', runs: [RUN.corkscrew(), RUN.angled(20), RUN.quarter(), RUN.double(), RUN.rampCove('left', 120)], bars: [[12, 'v'], [28, 'h']] },
  { en: 'Wall to Roof', es: 'Del Muro al Techo', runs: [RUN.bank(), RUN.rampCove('right', 140), RUN.sChain(), RUN.archRide(44, 110), RUN.rampWall('right', 35)], bars: [[3, 'h'], [28, 'v']] },
  { en: 'Double Ramp', es: 'Doble Rampa', runs: [RUN.shrink(), RUN.double(), RUN.curve(-60), RUN.steps([10, 16, 10]), RUN.wallRun('left', 25, 100)], bars: [[3, 'v'], [12, 'h']] },
  { en: 'Chains', es: 'Cadenas', runs: [RUN.climb(), RUN.wallRun('right', 15, 130), RUN.sChain(-1), RUN.steps([14, 10, 16]), RUN.rampCove('left', 100)], bars: [[3, 'h'], [36, 'v']] },
  { en: 'Column', es: 'Columna', runs: [RUN.corkscrew(), RUN.column(), RUN.plunge(), RUN.archRide(38, 150), RUN.needle()], bars: [[13, 'v'], [28, 'h']] },
];
