import { RAD } from '../math.ts';
import { cross3, dot3 } from './surfaces.ts';
import { big, chainOf, G, lift, looping, meet, PIECE, RUN, SPACE, times, type LevelBuilder, type LevelSpec, type Run, type Side } from './gauntlet-builder.ts';

/**
 * Levels 6 to 10 of the Gauntlet, the second world: pieces start to follow one another.
 *
 * A level is its name and the runs it is made of, forty rings in all. A run used by this world alone
 * is written here, with the builder's pieces; one that more worlds share is in gauntlet-builder.ts.
 */

/**
 * The builder's pipe hangs its fans' bars on mirrored frames (u x v = -n), which cannot be drawn as a
 * turn of the bar: the fan seen would not be the fan hit. This turns them the usual way. A bar is the
 * same either way round, so nothing about where it is changes.
 */
const rightFans = (b: LevelBuilder): void => {
  b.hazards.forEach((h, i) => {
    if (h.role === 'rotor' && dot3(cross3(h.u, h.v), h.n) < 0) b.hazards[i] = { ...h, v: [-h.v[0], -h.v[1], -h.v[2]] };
  });
};

/**
 * A hammer swinging over a pad the line comes down onto. The pad is long and the hammer stands well
 * along it, so the swing is read on the way in and timed, not met the moment the wheels touch.
 */
const hammerPad = (b: LevelBuilder): void => {
  b.go(G, -5).hammer(44, { periodSec: 4 }).floor(72, 14);
};

/** A climbing S broken by a pad with a hammer over it: up, down to the pad, under the swing and up again. */
const hop = (hand: 1 | -1 = 1): Run => (b, s) => {
  chainOf(b, s, times([7, 11, 9], lift(s)), times([10, 12, -8], hand));
  hammerPad(b);
  b.go(G, 8).ring(s);
  chainOf(b, s, times([10, 9, 2, -2], lift(s)), times([-10, -12, -8, 8], hand));
};

/**
 * Off a ramp to an arched ceiling with its panel, down onto a slope, and away along a chain that weaves.
 * The roof's own panel ends above the straight way to the ring beyond, so a second one stands flush
 * under it: the way on is over both, along the arch.
 */
const archWeave = (angle: number, len: number, hand: 1 | -1 = 1): Run => (b, s) => {
  b.ramp(angle, { runIn: 30 });
  b.fly(44).ringArc(big(s));
  // Where the roof's panel ends, over the cursor: the arch's top, less the slot and the panel under it.
  const under = 16 + 150 * (1 - Math.cos(len / 300)) - PIECE.roofSlot - PIECE.roofPanel;
  b.arch(len, { clear: 16, radius: 150, block: true }).panel('up', len / 2, -under).go(len, 0, 0, false);
  b.go(SPACE.before + 24, -17);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  chainOf(b, s, [0, 2, 2, 0, -1, -1], times([8, 12, -10, -12, -8, 10], hand));
};

/**
 * A ramp up to a wall that curves over into a roof and stands across the flight, a slope to land on,
 * and a weave away: with `hammer`, the weave drops onto a pad under a swinging one.
 */
const coveWeave = (side: Side, len: number, hammer = false): Run => (b, s) => {
  const hand = side === 'right' ? 1 : -1;
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  meet(b, side, 20);
  b.shift(0, -6);
  b.cove(side, len).go(len, 0, 0, false);
  b.go(SPACE.before + 24, -17);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  if (hammer) {
    chainOf(b, s, [3], [-10 * hand]);
    hammerPad(b);
    b.go(G, 8).ring(s);
    chainOf(b, s, [6, -2, -8, -6], times([8, 12, 10, -8], hand));
  } else chainOf(b, s, [2, 6, 6, -2, -8, -6], times([-10, -12, 8, 12, 10, -8], hand));
};

/** A slope met in the air, driven up and flown off onto a leaning wall that stands across the flight. */
const slopeToWall = (side: Side): Run => (b, s) => {
  const hand = side === 'right' ? 1 : -1;
  chainOf(b, s, [1, -2], [0, 8 * hand]);
  b.go(SPACE.before + 10, -4);
  b.slope(44, 16);
  b.fly(56).ringArc(big(s));
  b.fly(20);
  meet(b, side);
  b.wall(side, 100, { lean: 30, height: 40 }).go(100, 0, 0, false);
  b.go(SPACE.after, -4).ring(big(s, 1.3));
  chainOf(b, s, [-6, -6, -4, -2], times([10, 12, -10, -12], hand));
};

/** Three straight ramps, each landed on from the one before, and off the top one down onto a pad with a hammer. */
const stairs = (rises: readonly [number, number, number], hand: 1 | -1 = 1): Run => (b, s) => {
  b.go(G, 1).ring(s);
  b.go(SPACE.before + 10, -4);
  b.slope(40, rises[0]);
  for (let i = 1; i < 3; i++) {
    b.fly(50).ringArc(big(s, 1.3));
    b.fly(26);
    b.go(SPACE.before, -3);
    b.slope(40, rises[i]);
  }
  b.fly(56).ringArc(big(s));
  chainOf(b, s, [-8, -6], times([12, 12], hand));
  hammerPad(b);
  b.go(G, 6).ring(s);
  chainOf(b, s, [2], [-12 * hand]);
};

/** A ramp onto a wall that curves over into a roof, down across the line onto its twin set the other way, and a weave off it. */
const coveSwap = (first: Side, len: number): Run => (b, s) => {
  const other: Side = first === 'right' ? 'left' : 'right';
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  meet(b, first, 20);
  b.shift(0, -6);
  b.cove(first, len).go(len, 0, 0, false);
  meet(b, other, 40);
  b.go(SPACE.before + 34, -12, 0, false).ring(big(s, 1.3), -0.2);
  b.go(SPACE.before + 6, -6, 0, false);
  b.cove(other, len).go(len, 0, 0, false);
  meet(b, first, 20);
  b.go(SPACE.after, -4).ring(big(s, 1.3));
  chainOf(b, s, [2, 5, 4, -5, -6], times([12, 12, -10, -12, -8], first === 'right' ? 1 : -1));
};

/** A climbing or diving pipe with two fans, and a weave off its mouth. */
const pipeTwo = (pitch: number, hand: 1 | -1 = 1): Run => (b, s) => {
  const slope = Math.tan(pitch * RAD);
  chainOf(b, s, [1 + slope * G * 0.3, slope * G * 0.7]);
  b.go(SPACE.before + 10, slope * (SPACE.before + 10), 0, false);
  b.pipe(150, { pitch, fans: [50, 100], rings: [75] });
  rightFans(b);
  b.go(SPACE.after * 0.7, slope * SPACE.after * 0.35).ring(big(s, 1.2), slope * 0.35);
  chainOf(b, s, [3, 4, -4, -5], times([11, 12, -10, -12], hand));
};

/** A pipe that bends as it climbs (or sinks) `rise`, with a fan half way round, and a weave off its mouth. */
const bentPipe = (turn: number, rise: number, hand: 1 | -1 = 1): Run => (b, s) => {
  chainOf(b, s, [1, 0]);
  b.go(SPACE.before + 10, 0, 0, false);
  b.bend(turn, { rise, fans: [0.5] });
  rightFans(b);
  b.go(SPACE.after * 0.7, rise * 0.2).ring(big(s, 1.2));
  chainOf(b, s, [3, 5, 0, -5, -5], times([10, 12, -8, -12, -10], hand));
};

/**
 * Two turning walls, one each way, with a climb off the first and a dive off the second: one feeds
 * the other, and what comes off the second is carried down onto a pad under a hammer.
 */
const swings = (first: 1 | -1): Run => (b, s) => {
  b.go(G, 2).ring(s);
  b.go(SPACE.before + 14).curve(-60 * first, { radius: 46, height: 36 });
  b.go(64, 8).ring(big(s, 1.2), 0.1);
  b.go(G, 10).ring(s, 0.1);
  b.go(SPACE.before + 14).curve(60 * first, { radius: 46, height: 36 });
  b.go(64, -8).ring(big(s, 1.2), -0.1);
  chainOf(b, s, [-10], [10 * first]);
  hammerPad(b);
  b.go(G, 6).ring(s);
  chainOf(b, s, [-4, -4], times([-12, -10], first));
};

/** Off a ramp onto a leaning wall that stands across the flight, and off its end down onto a pad with a hammer. */
const wallToHammer = (side: Side, lean: number): Run => (b, s) => {
  const hand = side === 'right' ? 1 : -1;
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  b.fly(20);
  meet(b, side);
  b.wall(side, 120, { lean, height: 40 }).go(120, 0, 0, false);
  b.go(SPACE.after).ring(big(s, 1.3));
  chainOf(b, s, [2, 1], times([10, 12], hand));
  hammerPad(b);
  b.go(G, 8).ring(s);
  chainOf(b, s, [4, -2, -6], times([-10, -12, 8], hand));
};

/** Big rings that shrink, and two hammers over two pads, one after the other with room between. */
const underHammers: Run = (b, s) => {
  for (let i = 0; i < 3; i++) b.go(G, 3, i % 2 ? 10 : -10).ring(Math.min(0.86, s * (1.35 - i * 0.12)));
  hammerPad(b);
  b.go(G, 8).ring(s);
  chainOf(b, s, [6], [10]);
  hammerPad(b);
  b.go(G, 8).ring(s);
  chainOf(b, s, [2, -4], [-12, -10]);
};

/** Off a ramp, over a panel that shuts the straight way, down onto a slope and on into a wall that turns the car. */
const vault = (turn: number): Run => (b, s) => {
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  // The next ring lies straight behind the panel: the way to it is over the top, as the arrow says.
  b.go(64, 8).panel('up', 0, 5);
  b.go(64, -16).ring(big(s, 1.2));
  b.go(SPACE.before + 8, -9);
  b.slope(56, -16);
  b.go(SPACE.before + 24, -5).ring(s, -0.1);
  b.go(SPACE.before + 14).curve(turn, { radius: 48, height: 38 });
  b.go(64).ring(big(s, 1.2));
  chainOf(b, s, [2, 1, 0, -1], [10, 12, -10, -12]);
};

/**
 * A diving pipe with a fan in it, and straight out of its mouth a leaning wall that stands across
 * the way: what comes out of the pipe is caught and ridden.
 */
const pipeLean = (side: Side, pitch = -12): Run => (b, s) => {
  const slope = Math.tan(pitch * RAD);
  chainOf(b, s, [1 + slope * G * 0.3, slope * G * 0.7]);
  b.go(SPACE.before + 10, slope * (SPACE.before + 10), 0, false);
  b.pipe(150, { pitch, fans: [75], rings: [30, 120] });
  rightFans(b);
  b.go(SPACE.before + 30, slope * 30, 0, false);
  meet(b, side);
  b.wall(side, 100, { lean: 30, height: 40 }).go(100, 0, 0, false);
  b.go(SPACE.after, -3).ring(big(s, 1.3));
  chainOf(b, s, [1, 0, -1]);
};

/** Two roofs tipped opposite ways, one after the other, each with its panel under it. */
const twoRoofs = (roll: number): Run => (b, s) => {
  chainOf(b, s, [1, 2]);
  b.go(SPACE.before, 2);
  b.ceiling(50, { height: 11, roll, block: true }).go(50, 0, 0, false);
  b.go(SPACE.after, -5).ring(big(s, 1.3));
  b.go(G, -2, 10).ring(s);
  b.go(SPACE.before, 2);
  b.ceiling(50, { height: 11, roll: -roll, block: true }).go(50, 0, 0, false);
  b.go(SPACE.after, -5).ring(big(s, 1.3));
  chainOf(b, s, [-4, -6, -4], [-12, -12, 8]);
};

/**
 * Off a ramp over the summit, and down under a panel: the car is let fall beneath it, onto a slope
 * and into a wall that turns it.
 */
const summit = (turn: number): Run => (b, s) => {
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  // The next ring lies straight behind the panel: the way to it is under, as the arrow says.
  b.go(80, -34).panel('down', 0, 5);
  b.go(70, -14).ring(big(s, 1.2), -0.25);
  b.go(SPACE.before + 8, -9);
  b.slope(56, -16);
  b.go(SPACE.before + 24, -5).ring(s, -0.1);
  b.go(SPACE.before + 14).curve(turn, { radius: 48, height: 38 });
  b.go(64).ring(big(s, 1.2));
  chainOf(b, s, [1, 0, -1, -1], [10, 12, -10, -12]);
};

/** A climbing or diving pipe with a fan, and off its mouth onto a wall that turns the car. */
const pipeWall = (pitch: number, turn: number): Run => (b, s) => {
  const slope = Math.tan(pitch * RAD);
  chainOf(b, s, [1 + slope * G * 0.3, slope * G * 0.7]);
  b.go(SPACE.before + 10, slope * (SPACE.before + 10), 0, false);
  b.pipe(150, { pitch, fans: [75], rings: [30, 120] });
  rightFans(b);
  b.go(SPACE.before + 30, slope * 30, 0, false).curve(turn, { radius: 48, height: 40 });
  b.go(G).ring(big(s, 1.35));
  chainOf(b, s, [3, -2, -5], [8, 12, -10]);
};

export const LEVELS_2: readonly LevelSpec[] = [
  { en: 'Over the Top', es: 'Por Encima', runs: [hop(), RUN.quarter(), vault(-80), archWeave(36, 100), swings(1)], bars: [[13, 'v'], [29, 'h']] },
  { en: 'Leaning Walls', es: 'Muros Inclinados', runs: [RUN.wall('right', 30), wallToHammer('left', 30), pipeLean('left'), RUN.wallRun('right', 30, 90), coveSwap('left', 100)], bars: [[4, 'v'], [29, 'h'], [37, 'v']] },
  { en: 'Under the Arch', es: 'Bajo el Arco', runs: [underHammers, archWeave(40, 140, -1), looping(RUN.circle(-1), -360, 1), twoRoofs(22), coveWeave('left', 100, true)], bars: [[1, 'h'], [12, 'v'], [29, 'h']] },
  { en: 'Long Climb', es: 'Subida Larga', runs: [slopeToWall('right'), pipeTwo(15), bentPipe(90, 28, -1), stairs([12, 14, 16], -1), summit(-70)], bars: [[5, 'v'], [13, 'h'], [22, 'v']] },
  { en: 'Tunnel', es: 'Túnel', runs: [pipeWall(12, -70), bentPipe(90, -24), swings(-1), coveWeave('right', 90), pipeTwo(-12, -1)], bars: [[13, 'h'], [30, 'v']] },
];
