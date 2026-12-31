import { RUN, type LevelSpec } from './gauntlet-builder.ts';

/**
 * Levels 6 to 10 of the Gauntlet, the second world: pieces start to follow one another.
 *
 * A level is its name and the runs it is made of, forty rings in all. A run used by this world alone
 * is written here, with the builder's pieces; one that more worlds share is in gauntlet-builder.ts.
 */
export const LEVELS_2: readonly LevelSpec[] = [
  { en: 'Over the Top', es: 'Por Encima', runs: [RUN.climb(), RUN.quarter(), RUN.zigzag(-1), RUN.archRide(36, 100), RUN.landing()], bars: [[19, 'h']] },
  { en: 'Leaning Walls', es: 'Muros Inclinados', runs: [RUN.wall('right', 30), RUN.rampWall('left', 30), RUN.plunge(), RUN.wallRun('right', 30, 90), RUN.quarter()], bars: [[12, 'v']] },
  { en: 'Under the Arch', es: 'Bajo el Arco', runs: [RUN.shrink(), RUN.archRide(40, 140), RUN.wallPair('right', 25), RUN.steps([8, 8, 10]), RUN.catch(36)], bars: [[20, 'h']] },
  { en: 'Long Climb', es: 'Subida Larga', runs: [RUN.slopeUp(), RUN.quarter(true), RUN.peak(), RUN.steps([12, 14, 16]), RUN.landing()], bars: [[12, 'v'], [19, 'h']] },
  { en: 'Tunnel', es: 'Túnel', runs: [RUN.zigzag(-1), RUN.tunnel(), RUN.curve(60), RUN.wallRun('left', 10, 120), RUN.rampCove('right', 80)], bars: [[3, 'h'], [28, 'v']] },
];
