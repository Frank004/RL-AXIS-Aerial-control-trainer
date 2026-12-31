import { big, chainOf, G, looping, RUN, SPACE, type LevelSpec, type Run, type Side } from './gauntlet-builder.ts';
import { cross3, dot3 } from './surfaces.ts';

/**
 * Levels 1 to 5 of the Gauntlet, the first world: one new piece a level, on paths that climb, dive and turn.
 *
 * A level is its name and the runs it is made of, forty rings in all. A run used by this world alone
 * is written here, with the builder's pieces; one that more worlds share is in gauntlet-builder.ts.
 */

/**
 * A pipe's fan comes from the builder with a mirrored frame (u x v = -n), which cannot be drawn as
 * a turn of the bar. Turning the bar's `v` round sets it right and hits nothing differently: the bar
 * is the same either way up.
 */
const squareFans = (run: Run): Run => (b, s) => {
  const from = b.hazards.length;
  run(b, s);
  for (let i = from; i < b.hazards.length; i++) {
    const h = b.hazards[i];
    if (h.role === 'rotor' && dot3(cross3(h.u, h.v), h.n) < 0) b.hazards[i] = { ...h, v: [-h.v[0], -h.v[1], -h.v[2]] };
  }
};

/** A wall to ride, and after it a slope to land on and roll down. */
const wallLand = (side: Side): Run => (b, s) => {
  const hand = side === 'right' ? -1 : 1;
  b.go(G * 0.6, 3).ring(s);
  b.go(SPACE.before, 1);
  b.wall(side, 90).go(90, 0, 0, false);
  b.go(SPACE.after, 2).ring(big(s, 1.3));
  b.go(G, 7, 8 * hand).ring(s, 0.1);
  b.go(SPACE.before + 8, -11);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  chainOf(b, s, [1, 7, 8, 3], [8, 8, 0, -8].map((t) => t * hand));
};

/** A wall to ride, and after it a climb over a crest that turns one way and back. */
const wallCrest = (side: Side): Run => (b, s) => {
  const hand = side === 'right' ? -1 : 1;
  b.go(G * 0.6, 3).ring(s);
  b.go(SPACE.before, 1);
  b.wall(side, 90).go(90, 0, 0, false);
  b.go(SPACE.after, 4).ring(big(s, 1.3));
  chainOf(b, s, [9, 13, 8, -8, -13, -9], [10, 10, -6, -10, -10, 6].map((t) => t * hand));
};

/** A chain that swings well round to the right as it climbs and comes over, so the level opens out across the map. */
const swingOut: Run = looping((b, s) => chainOf(b, s, [3, 7, 9, 7, 2, -4, -6, -4], [6, 14, 14, -5, 14, 14, 14, -5]), 66, 1);

/** A wall on one side and then one on the other, and out of the second over a crest. */
const wallSwap = (first: Side): Run => (b, s) => {
  const other: Side = first === 'right' ? 'left' : 'right';
  const hand = first === 'right' ? -1 : 1;
  b.go(G * 0.6, 3).ring(s);
  b.go(SPACE.before, 1);
  b.wall(first, 80).go(80, 0, 0, false);
  b.go(SPACE.after).ring(big(s, 1.3));
  b.go(SPACE.before, 1);
  b.wall(other, 80).go(80, 0, 0, false);
  b.go(SPACE.after).ring(big(s, 1.3));
  chainOf(b, s, [9, 12, -6, -12, -8], [-8, -10, 0, 10, 8].map((t) => t * hand));
};

/** A climb that leans one way and then the other. */
const climbTurns: Run = (b, s) => chainOf(b, s, [6, 9, 11, 11, 9, 6, 2, 0], [10, 10, 10, 0, -12, -12, -12, 0]);

/** A straight ramp met in the air: land on it, drive up it, fly off its end and turn away while coming down. */
const slopeTurn: Run = (b, s) => {
  chainOf(b, s, [1, -2]);
  b.go(SPACE.before + 10, -4);
  b.slope(44, 16);
  b.fly(56).ringArc(big(s));
  chainOf(b, s, [-6, -4, -2, -1, 0], [0, -12, -12, -12, 0]);
};

/**
 * The first pipe: level, with rings standing in it, and out of it onto a slope to land on and roll
 * down, so the car leaves the pipe for something.
 */
const pipeLand: Run = (b, s) => {
  chainOf(b, s, [2, 0]);
  b.go(SPACE.before + 10, 0, 0, false);
  b.pipe(150, { rings: [33, 117] });
  b.go(SPACE.after * 0.7).ring(big(s, 1.2));
  b.go(SPACE.before + 8, -9);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  chainOf(b, s, [6, 9], [12, -12]);
};

/**
 * The first blocking panels, each across the straight way from one ring to the next: the first is
 * passed underneath with a dip, the second round its left side, as their arrows say.
 */
const panels: Run = (b, s) => {
  chainOf(b, s, [5, 7]);
  b.go(30, 0);
  b.panel('down', 72, -2);
  b.go(60, -10, 0, false);
  b.go(24, 0, 0, false);
  b.go(72, 10, 0, false).ring(big(s, 1.3), 0.1);
  chainOf(b, s, [6, -4]);
  b.go(30, 0);
  b.panel('left', 66, -3);
  b.go(67, 0, -10, false);
  b.go(67, 0, 20, false);
  b.h -= 10;
  b.ring(big(s, 1.3));
  chainOf(b, s, [-5, -7]);
};

/**
 * The first turning walls: a long one that brings the car most of the way round, climbing out of it,
 * and then one the other way that it comes down onto.
 */
const horseshoe: Run = looping((b, s) => {
  chainOf(b, s, [1, 1]);
  b.go(SPACE.before + 14, 0, 0, false).curve(130, { radius: 52, height: 34 });
  b.go(70, 12, 0, false).ring(big(s, 1.2), 0.15);
  b.go(G, 14, 0, false).ring(s, 0.1);
  b.go(G, 4, 0, false).ring(s);
  b.go(SPACE.before + 14, -8, 0, false).curve(-60, { radius: 48, height: 34 });
  b.go(70, -8, 0, false).ring(big(s, 1.2), -0.1);
  chainOf(b, s, [-10, -7]);
}, 70);

/**
 * The first roof: off a ramp up to an arch with a panel under it, so the way on is along the arch,
 * down onto a slope and then up and over, turning both ways.
 */
const firstRoof: Run = (b, s) => {
  b.ramp(40, { runIn: 30 });
  b.fly(44).ringArc(big(s));
  b.arch(100, { clear: 16, radius: 150, block: true }).go(100, 0, 0, false);
  b.go(SPACE.before + 24, -17);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  chainOf(b, s, [3, 9, 11, -6, -11, -6], [-10, -12, 0, 12, 12, 0]);
};

export const LEVELS_1: readonly LevelSpec[] = [
  { en: 'First Contact', es: 'Primer Contacto', runs: [RUN.bank(-1), RUN.ramp(30, 12), wallLand('right'), RUN.peak(), wallCrest('left')] },
  { en: 'Rise and Fall', es: 'Sube y Baja', runs: [climbTurns, slopeTurn, pipeLand, RUN.peak(-1), RUN.ramp(32, 10)], bars: [[27, 'h']] },
  { en: 'Launch and Catch', es: 'Salto y Atrapa', runs: [swingOut, RUN.catch(30), squareFans(RUN.pipe({ pitch: -9, fans: 1, rate: 0.6 })), wallCrest('right'), RUN.rampWall('left', 10)], bars: [[13, 'v']] },
  { en: 'First Turn', es: 'Primer Giro', runs: [panels, RUN.curve(-45), RUN.ramp(32, 10), horseshoe, RUN.plunge()], bars: [[13, 'v'], [38, 'h']] },
  { en: 'Left and Right', es: 'Izquierda y Derecha', runs: [RUN.curve(-60), wallSwap('left'), RUN.bank(-1), firstRoof, RUN.sChain()], bars: [[19, 'v'], [29, 'h']] },
];
