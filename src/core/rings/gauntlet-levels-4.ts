import { RUN, type LevelSpec } from './gauntlet-builder.ts';

/**
 * Levels 16 to 20 of the Gauntlet, the last world: every piece and every hazard.
 *
 * A level is its name and the runs it is made of, forty rings in all. A run used by this world alone
 * is written here, with the builder's pieces; one that more worlds share is in gauntlet-builder.ts.
 */
export const LEVELS_4: readonly LevelSpec[] = [
  { en: 'Blockers', es: 'Bloqueos', runs: [RUN.blockers(), RUN.hammers(4), RUN.gates(), RUN.wallRun('right', 35, 80), RUN.double()] },
  { en: 'The Drop', es: 'La Caída', runs: [RUN.peak(), RUN.column(), RUN.drop(), RUN.rampCove('right', 110), RUN.steps([16, 16, 16])], bars: [[3, 'v'], [28, 'h']] },
  { en: 'Needle', es: 'Aguja', runs: [RUN.needle(), RUN.wallRun('left', 15, 140), RUN.archRide(44, 90), RUN.zigzag(-1), RUN.sChain(-1)], bars: [[13, 'v'], [27, 'h']] },
  { en: 'Clockwork', es: 'Relojería', runs: [RUN.tunnel(true), RUN.hammers(3), RUN.gates(), RUN.steps([12, 8, 16]), RUN.coveCross('left', 130)] },
  { en: 'Gauntlet', es: 'El Desafío', runs: [RUN.corkscrew(-1), RUN.column(), RUN.drop(), RUN.hammers(2.8), RUN.wallRun('right', 40, 100)], bars: [[13, 'v'], [36, 'h']] },
];
