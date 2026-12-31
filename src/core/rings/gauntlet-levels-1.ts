import { RUN, type LevelSpec } from './gauntlet-builder.ts';

/**
 * Levels 1 to 5 of the Gauntlet, the first world: one piece at a time, and chains that already climb, dive and turn.
 *
 * A level is its name and the runs it is made of, forty rings in all. A run used by this world alone
 * is written here, with the builder's pieces; one that more worlds share is in gauntlet-builder.ts.
 */
export const LEVELS_1: readonly LevelSpec[] = [
  { en: 'First Contact', es: 'Primer Contacto', runs: [RUN.weave(), RUN.ramp(30), RUN.wall('right'), RUN.peak(), RUN.wall('left')] },
  { en: 'Rise and Fall', es: 'Sube y Baja', runs: [RUN.climb(), RUN.slopeUp(), RUN.bank(), RUN.landing(), RUN.ramp(32, 10)] },
  { en: 'Launch and Catch', es: 'Salto y Atrapa', runs: [RUN.zigzag(), RUN.catch(30), RUN.wall('right'), RUN.wave(), RUN.rampWall('left', 10)] },
  { en: 'First Turn', es: 'Primer Giro', runs: [RUN.peak(-1), RUN.curve(-45), RUN.ramp(32, 10), RUN.curve(45), RUN.plunge()] },
  { en: 'Left and Right', es: 'Izquierda y Derecha', runs: [RUN.curve(-60), RUN.wallPair('left'), RUN.bank(-1), RUN.catch(34), RUN.sChain()], bars: [[19, 'v']] },
];
