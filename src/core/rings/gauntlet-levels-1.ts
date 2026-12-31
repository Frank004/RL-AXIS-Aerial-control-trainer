import { big, chainOf, G, LevelBuilder, looping, meet, RUN, SPACE, type LevelSpec, type Run, type Side } from './gauntlet-builder.ts';

/**
 * Levels 1 to 5 of the Gauntlet, the first world. Every obstacle and every kind of platform is here
 * from the start, large ringed and slow; what grows from level to level is how much of it there is.
 *
 * A level is its name and the runs it is made of, forty rings in all. A run used by this world alone
 * is written here, with the builder's pieces; one that more worlds share is in gauntlet-builder.ts.
 */

/**
 * A pad with a slow hammer swinging over it: down onto the pad, through while the head is away, and
 * up off it. The cursor is left where the next ring goes.
 */
function hammerPad(b: LevelBuilder, phase = 0): LevelBuilder {
  b.go(G, -5).hammer(24, { periodSec: 4.5, phase }).floor(52, 14);
  return b.go(G, 8);
}

/** A launch off a ramp, down onto a turning wall that carries the car round, and out of it up over a crest that swings back. */
const rampTurn = (turn: number): Run => (b, s) => {
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  chainOf(b, s, [-6, -6]);
  b.go(SPACE.before + 14).curve(turn, { radius: 44, height: 34 });
  b.go(64).ring(big(s, 1.2));
  chainOf(b, s, [9, 11, -8, -12], [-8, -12, 10, 14]);
};

/**
 * A wall that turns the car by `turn`, and out of it over a crest that swings from side to side, or
 * as `rises` and `turns` say.
 */
const curveCrest = (turn: number, rises: readonly number[] = [9, 6, -9, -10], turns?: readonly number[]): Run => (b, s) => {
  const hand = Math.sign(turn);
  chainOf(b, s, [1, 1]);
  b.go(SPACE.before + 14).curve(turn, { radius: 44, height: 34 });
  b.go(64).ring(big(s, 1.2));
  b.go(G).ring(s);
  chainOf(b, s, rises, turns ?? [-8, -12, 4, 12].map((t) => t * hand));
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

/** A dive onto a slope, down it to a pad under a hammer, and off a second slope up into the air. */
const hammerSlopes = (hand: 1 | -1): Run => (b, s) => {
  chainOf(b, s, [-4, -9], [8 * hand, 8 * hand]);
  b.go(SPACE.before + 8, -9);
  b.slope(56, -16);
  b.go(30, -4).hammer(24, { periodSec: 4.5 }).floor(52, 14);
  b.go(G, 8).ring(big(s, 1.2), 0.15);
  b.go(SPACE.before + 10, -4);
  b.slope(44, 16);
  b.fly(56).ringArc(big(s));
  chainOf(b, s, [-6, -8, -4, 3], [-10, -12, -12, 10].map((t) => t * hand));
};

/** A wall to ride, and after it a climb over a crest that turns one way and back, or as `turns` says. */
const wallCrest = (side: Side, turns?: readonly number[]): Run => (b, s) => {
  const hand = side === 'right' ? -1 : 1;
  b.go(G * 0.6, 3).ring(s);
  b.go(SPACE.before, 1);
  b.wall(side, 90).go(90, 0, 0, false);
  b.go(SPACE.after, 4).ring(big(s, 1.3));
  chainOf(b, s, [9, 13, 8, -8, -13, -9], turns ?? [10, 10, -6, -10, -10, 6].map((t) => t * hand));
};

/** A climb that leans one way, comes over and dives back the other, and swings round again. */
const climbTurns: Run = (b, s) => chainOf(b, s, [6, 11, 13, 9, -4, -11, -10, -4], [12, 14, 14, -12, -14, -8, 14, 15]);

/** A straight ramp met in the air: land on it, drive up it, fly off its end and turn away while coming down. */
const slopeTurn: Run = (b, s) => {
  chainOf(b, s, [1, -2]);
  b.go(SPACE.before + 10, -4);
  b.slope(44, 16);
  b.fly(56).ringArc(big(s));
  chainOf(b, s, [-8, -10, -4, 8, 10], [0, -14, -14, 10, 14]);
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
 * Over a crest, down under a blocking panel as its arrow says, on down a slope to a pad under a
 * hammer, and up off it onto a turning wall.
 */
const diveUnder: Run = (b, s) => {
  chainOf(b, s, [6, 8], [-8, -8]);
  b.go(30, 0);
  b.panel('down', 72, -2);
  b.go(60, -10, 0, false);
  b.go(24, 0, 0, false);
  b.go(72, 4, 0, false).ring(big(s, 1.3));
  b.go(SPACE.before + 8, -9);
  b.slope(56, -16);
  b.go(30, -4).hammer(24, { periodSec: 4.5, phase: 1.6 }).floor(52, 14);
  b.go(G, 8).ring(big(s, 1.2), 0.15);
  b.go(SPACE.before + 14, 4).curve(50, { radius: 44, height: 34 });
  b.go(64, 4).ring(big(s, 1.2));
  chainOf(b, s, [9, -4, -10], [12, 12, 12]);
};

/**
 * Off a ramp onto a leaning wall that stands across the flight, and off it into a chain that rises
 * and falls and swings from side to side: `rises` and `turns` shape that chain.
 */
const rampWall = (side: Side, rises: readonly number[], turns: readonly number[], block = false): Run => (b, s) => {
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  b.fly(20);
  meet(b, side);
  b.wall(side, 120, { lean: 10, height: 40, block }).go(120, 0, 0, false);
  b.go(SPACE.after).ring(big(s, 1.3));
  chainOf(b, s, rises, turns);
};

/** A climb onto a turning wall that swings the level well round to the right, and over a crest out of it. */
const swingOut: Run = looping((b, s) => {
  chainOf(b, s, [1, 6]);
  b.go(SPACE.before + 14, 2).curve(50, { radius: 48, height: 34 });
  b.go(64, 4).ring(big(s, 1.2), 0.1);
  b.go(G, 7).ring(s, 0.1);
  chainOf(b, s, [2, -4, -6, -4], [10, 10, 8, -6]);
}, 72, 1);

/** A long launch to a very large ring, down onto a slope that rolls to a pad under a hammer, and up and over. */
const catchHammer: Run = (b, s) => {
  b.ramp(32);
  b.fly(84).ringArc(big(s, 1.7));
  chainOf(b, s, [-8], [8]);
  b.go(SPACE.before + 8, -9);
  b.slope(56, -16);
  b.go(30, -4).hammer(24, { periodSec: 4.5, phase: 1.6 }).floor(52, 14);
  b.go(G, 8).ring(big(s, 1.2), 0.15);
  chainOf(b, s, [10, 8, -4, -8, -6], [-10, -10, 6, 8, 0]);
};

/** The answer to `swingOut`: the same crest off a wall, swinging well back to the left. */
const swingBack: Run = looping(wallCrest('right', [-14, -14, -13, -13, -10, -6]), -70, 1);

/**
 * A pipe that dives with a slow fan in it, and out of it the car pulls up and swings away, over the
 * top. As `RUN.pipe`, with a tail of its own.
 */
const divePipe: Run = (b, s) => {
  const slope = -Math.tan((9 * Math.PI) / 180);
  chainOf(b, s, [1 + slope * G * 0.3, slope * G * 0.7]);
  b.go(SPACE.before + 10, slope * (SPACE.before + 10), 0, false);
  b.pipe(150, { pitch: -9, fans: [75], rings: [30, 120], rate: 0.6 });
  b.go(SPACE.after * 0.7, slope * SPACE.after * 0.35).ring(big(s, 1.2), slope * 0.35);
  chainOf(b, s, [10, 8, -7], [12, 15, 14]);
};

/** A ramp up to a wall that curves over into a roof, a slope to come down on, and a pad under a hammer. */
const coveHammer = (side: Side): Run => (b, s) => {
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  // The cove stands a little under the top of the flight and well across it, so the car comes down onto its wall.
  meet(b, side, 20);
  b.shift(0, -6);
  b.cove(side, 100).go(100, 0, 0, false);
  b.go(SPACE.before + 24, -17);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  chainOf(b, s, [2, -2], [10, 10]);
  hammerPad(b).ring(big(s, 1.2), 0.15);
  chainOf(b, s, [9, 4, -6], [-12, -12, 0]);
};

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

/**
 * A pipe that bends and winds down with a slow fan in it, and out of it to a pad under a hammer: two
 * moving things to time, one after the other.
 */
const bentFan = (turn: number): Run => looping((b, s) => {
  chainOf(b, s, [1, 0]);
  b.go(SPACE.before + 10, 0, 0, false);
  b.bend(turn, { rise: -20, rate: 0.5, fans: [0.5] });
  b.go(SPACE.after * 0.7, -4).ring(big(s, 1.2));
  chainOf(b, s, [-7], [14]);
  hammerPad(b).ring(big(s, 1.2), 0.15);
  chainOf(b, s, [12, 9, -8], [-6, 14, 15]);
}, turn);

/**
 * Blocking panels, each across the straight way from one ring to the next: the first is passed
 * underneath with a dip, then down a slope, and the second round its left side, as their arrows say.
 */
const panels: Run = (b, s) => {
  chainOf(b, s, [5, 7]);
  b.go(30, 0);
  b.panel('down', 72, -2);
  b.go(60, -10, 0, false);
  b.go(24, 0, 0, false);
  b.go(72, 4, 0, false).ring(big(s, 1.3), 0.05);
  chainOf(b, s, [2]);
  b.go(SPACE.before + 8, -9);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  b.go(30, 0);
  b.panel('left', 66, -3);
  b.go(67, 0, -10, false);
  b.go(67, 0, 20, false);
  b.h -= 10;
  b.ring(big(s, 1.3));
  chainOf(b, s, [4, 8]);
};

/**
 * Turning walls: a long one that brings the car most of the way round, climbing out of it, and then
 * one the other way that it comes down onto.
 */
const horseshoe: Run = looping((b, s) => {
  chainOf(b, s, [1, 1]);
  b.go(SPACE.before + 14, 0, 0, false).curve(130, { radius: 52, height: 34, block: true });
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
  { en: 'First Contact', es: 'Primer Contacto', runs: [RUN.bank(-1), rampTurn(-45), wallLand('right'), hammerSlopes(1), wallCrest('left')], bars: [[3, 'v']] },
  { en: 'Rise and Fall', es: 'Sube y Baja', runs: [climbTurns, slopeTurn, pipeLand, diveUnder, rampWall('right', [6, 10, -4, -10, -8, -4], [-10, -10, 0, 12, 12, 0])], bars: [[5, 'h'], [37, 'v']] },
  { en: 'Launch and Catch', es: 'Salto y Atrapa', runs: [swingOut, catchHammer, divePipe, swingBack, rampWall('left', [8, 10, -6, -12, -6, 2], [10, 10, -4, -12, -12, 0], true)], bars: [[5, 'h'], [37, 'v']] },
  { en: 'Horseshoe', es: 'Herradura', runs: [panels, curveCrest(-45), coveHammer('left'), horseshoe, RUN.plunge()], bars: [[1, 'v'], [13, 'v'], [38, 'h']] },
  { en: 'Left and Right', es: 'Izquierda y Derecha', runs: [curveCrest(-60, [10, 10, -10, -13], [14, 15, 14, -6]), wallSwap('left'), bentFan(80), firstRoof, RUN.sChain()], bars: [[6, 'h'], [13, 'v'], [29, 'h']] },
];
