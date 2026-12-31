import { RING_GEOM } from './constants.ts';
import { G, PIECE, RUN, SPACE, big, chainOf, gentle, looping, meet, type LevelBuilder, type LevelSpec, type PanelWay, type Run, type Side } from './gauntlet-builder.ts';

/**
 * Levels 11 to 15 of the Gauntlet, the third world: platforms one feeding the next, and hammers
 * where the line comes down off them.
 *
 * A level is its name and the runs it is made of, forty rings in all. A run used by this world alone
 * is written here, with the builder's pieces; one that more worlds share is in gauntlet-builder.ts.
 */

/** The slow swing of this world's hammers, seconds: there is time to read it on the way down. */
const SWING = 3.6;

/**
 * A pad with hammers swinging over it, `drop` under the line: come down onto it, time the swing and
 * drive off the far end. Two hammers swing against each other.
 */
function hammerPad(b: LevelBuilder, drop: number, hammers: 1 | 2, run: number = SPACE.before + 24): void {
  b.go(run, -drop);
  if (hammers === 1) b.hammer(30, { periodSec: SWING });
  else b.hammer(18, { periodSec: SWING }).hammer(48, { periodSec: SWING, phase: Math.PI });
  b.floor(64, 14);
}

/** From a ring to a panel and on to the next ring; how far the line goes round the panel, and how long it stays out there either side of it. */
const DODGE = { before: 58, after: 82, off: 11, flat: 10 } as const;

/** A panel square across the straight way to the next ring: the line goes round it the way its arrow says. */
function dodge(b: LevelBuilder, way: PanelWay): void {
  const [right, up] = { left: [-DODGE.off, 0], right: [DODGE.off, 0], down: [0, -DODGE.off], up: [0, DODGE.off] }[way];
  const near = b.at(DODGE.before - DODGE.flat, right, up), far = b.at(DODGE.before + DODGE.flat, right, up);
  const end = b.at(DODGE.before + DODGE.after);
  b.panel(way, DODGE.before, -2);
  b.line.push(near, far, end);
  b.p = end;
}

/** A chain with two blocking panels in it: round each to the ring behind it, and turn for the next. */
const shutters = (first: PanelWay, second: PanelWay): Run => gentle((b, s) => {
  chainOf(b, s, [3, 3], [0, 14]);
  for (const way of [first, second]) {
    dodge(b, way);
    b.ring(big(s, 1.2));
    b.go(G, 2, -18).ring(s);
  }
  chainOf(b, s, [-4, -6], [14, 14]);
}, 0.6);

/** A ramp that throws the car up through the slot under a tipped roof, and a slope to come down onto. */
const rampRoof = (roll: number): Run => (b, s) => {
  b.ramp(34, { runIn: 30 });
  b.fly(50).ringArc(big(s));
  b.ceiling(56, { start: 18, height: 17, roll, block: true }).go(92, 9, 0, false);
  // Off the roof still high, through a ring that points down the long fall to the slope.
  b.ring(big(s), -0.1);
  b.go(SPACE.before + 30, -26);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(big(s, 1.4), -0.15);
  // Off the slope the car is still sinking: the line goes on down through one more large ring, and only then levels and weaves.
  b.go(SPACE.after, -20).ring(big(s, 1.3), -0.2);
  chainOf(b, s, [-6, 2, 3, 2], [12, -14, -14, -12]);
};

/**
 * A corkscrew of pipe: a whole turn that climbs as it winds, a fan in three of its quarters and a
 * ring at each joint, so it comes out over its own mouth and down onto a slope.
 */
const screwPipe = (hand: 1 | -1): Run => looping((b, s) => {
  const radius = PIECE.pipeRadius + 1, rise = 18;
  const inside = (radius - 4) / RING_GEOM.baseRadius;
  const quarter = (fans: readonly number[]) => b.bend(90 * hand, { bend: 80, rise, fans });
  chainOf(b, s, [1, 0]);
  b.go(SPACE.before + 10, 0, 0, false);
  quarter([0.5]);
  b.ring(inside, 0.14);
  quarter([0.5]);
  b.ring(inside, 0.14);
  quarter([]);
  b.ring(inside, 0.14);
  quarter([0.5]);
  b.go(SPACE.after * 0.7, 6).ring(big(s, 1.3), 0.1);
  b.go(SPACE.before + 24, -12);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(big(s, 1.2), -0.15);
  chainOf(b, s, [4]);
}, 360 * hand);

/** A circle of two turning walls, a half turn each, climbing between them so that the second half passes a storey over the first. */
const highCircle = (hand: 1 | -1): Run => looping((b, s) => {
  b.go(G).ring(s);
  b.go(SPACE.before + 14, 0, 0, false).curve(180 * hand, { radius: 56, height: 34 });
  b.go(70, 22, 0, false).ring(big(s, 1.2), 0.2);
  b.go(G, 22, 0, false).ring(s, 0.2);
  b.go(SPACE.before + 14, 0, 0, false).curve(180 * hand, { radius: 56, height: 34 });
  b.go(70, 14, 0, false).ring(big(s, 1.2), 0.1);
  // Out over the first wall, well above it, before the level's own sweep takes the line again.
  b.go(G, 4, 0, false).ring(s);
  chainOf(b, s, [0, -1, -1]);
}, 360 * hand);

/**
 * Off a ramp onto a wall that curves over into a roof, out through a ring and across onto its twin
 * on the other side: one curve throws the car onto the other, set the opposite way.
 */
const coveSwap = (first: Side, len = 90): Run => (b, s) => {
  const other: Side = first === 'right' ? 'left' : 'right';
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  meet(b, first, 14);
  b.shift(0, -6);
  b.cove(first, len).go(len, 0, 0, false);
  meet(b, other, 26);
  b.go(76, -8, 0, false).ring(big(s, 1.3), -0.1);
  b.go(48, -6, 0, false);
  b.cove(other, len).go(len, 0, 0, false);
  meet(b, first, 12);
  b.go(SPACE.after, -4).ring(big(s, 1.3));
  chainOf(b, s, [1, 1, 0, -1, -1]);
};

/** A ramp, a cove across the flight, a slope to come down on and straight on to a pad under a hammer; then away in a turn each way. */
const coveHammer = (side: Side, len = 120): Run => (b, s) => {
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  meet(b, side, 20);
  b.shift(0, -6);
  b.cove(side, len).go(len, 0, 0, false);
  b.go(SPACE.before + 24, -17);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  hammerPad(b, 8, 1);
  b.go(G, 8).ring(big(s, 1.2), 0.1);
  chainOf(b, s, [8, 6, -4, -8, -4], [12, 14, -14, -14, -8]);
};

/** A ramp up to an arched roof with its panel, a slope to come down on, and a pad under two hammers that swing against each other. */
const roofHammers = (angle: number, len: number): Run => (b, s) => {
  b.ramp(angle, { runIn: 30 });
  b.fly(44).ringArc(big(s));
  b.arch(len, { clear: 16, radius: 150, block: true }).go(len, 0, 0, false);
  b.go(SPACE.before + 24, -17);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  hammerPad(b, 8, 2);
  b.go(G, 8).ring(big(s, 1.2), 0.1);
  chainOf(b, s, [8, 4, -2, -6, -4], [10, 14, -14, -14, -10]);
};

/** A ramp onto a leaning wall across the flight, off it into a dive onto a pad under two hammers, and up again. */
const wallHammers = (side: Side, lean = 30): Run => (b, s) => {
  const away = side === 'right' ? -1 : 1;
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  b.fly(20);
  meet(b, side);
  b.wall(side, 120, { lean, height: 40 }).go(120, 0, 0, false);
  b.go(SPACE.after).ring(big(s, 1.3));
  b.go(G, -6, 12 * away).ring(s, -0.1);
  hammerPad(b, 14, 2, SPACE.before + 40);
  b.go(G, 8).ring(big(s, 1.2), 0.1);
  chainOf(b, s, [10, 6, -4, -6], [14 * away, 14 * away, -14 * away, -14 * away]);
};

/** A curved ramp and a straight one met in the air after it, and a long fall off that onto a pad under a hammer. */
const rampsHammer: Run = (b, s) => {
  b.ramp(28);
  b.fly(56).ringArc(big(s));
  b.fly(30);
  b.go(SPACE.before, -6);
  b.slope(44, 16);
  b.fly(56).ringArc(big(s));
  b.go(G, -10).ring(s, -0.15);
  hammerPad(b, 14, 1, SPACE.before + 40);
  b.go(G, 10).ring(big(s, 1.2), 0.1);
  chainOf(b, s, [10, 4, -6, -6], [14, 14, -14, -14]);
};

/** Dives from pad to pad, a turn between them: one hammer on the first, two on the second. */
const hammerHops = (hand: 1 | -1): Run => (b, s) => {
  b.go(G, 4).ring(s);
  b.go(G, -10, 10 * hand).ring(s, -0.1);
  hammerPad(b, 10, 1, SPACE.before + 34);
  b.go(G, 12).ring(big(s, 1.2), 0.15);
  b.go(G, 12, -16 * hand).ring(s, 0.1);
  b.go(G, -8, -16 * hand).ring(s, -0.1);
  hammerPad(b, 12, 2, SPACE.before + 34);
  b.go(G, 12).ring(big(s, 1.2), 0.15);
  chainOf(b, s, [8, -6], [16 * hand, 16 * hand]);
};

/**
 * The last stretch: off a ramp onto a leaning wall, under a panel to its twin on the other side,
 * down a slope to a pad under two hammers, and out through small rings far apart.
 */
const lastWalls = (first: Side): Run => (b, s) => {
  const other: Side = first === 'right' ? 'left' : 'right';
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  b.fly(20);
  meet(b, first);
  b.wall(first, 100, { lean: 25, height: 40 }).go(100, 0, 0, false);
  b.go(70).ring(big(s, 1.3));
  dodge(b, 'down');
  b.ring(big(s, 1.2));
  meet(b, other);
  b.go(SPACE.before);
  b.wall(other, 100, { lean: 25, height: 40 }).go(100, 0, 0, false);
  b.go(SPACE.before + 30, -19);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  hammerPad(b, 8, 2);
  b.go(G, 8).ring(big(s, 1.2), 0.1);
  b.go(110, -4).ring(s * 0.9);
  b.go(110, -4).ring(s * 0.9);
  b.go(110).ring(big(s, 1.7));
};

export const LEVELS_3: readonly LevelSpec[] = [
  { en: 'Corkscrew', es: 'Sacacorchos', runs: [RUN.corkscrew(), rampRoof(14), screwPipe(1), RUN.quarter(), coveHammer('left')], bars: [[13, 'v'], [28, 'h'], [38, 'v']] },
  { en: 'Wall to Roof', es: 'Del Muro al Techo', runs: [shutters('right', 'left'), coveSwap('right'), highCircle(-1), roofHammers(44, 110), wallHammers('right')], bars: [[7, 'h'], [13, 'v'], [28, 'v'], [38, 'h']] },
  { en: 'Double Ramp', es: 'Doble Rampa', runs: [RUN.pipe({ pitch: 14, fans: 2 }), rampsHammer, RUN.sChain(), RUN.pipe({ pitch: -16, fans: 2 }), RUN.wallRun('left', 25, 100)], bars: [[3, 'v'], [21, 'h'], [37, 'v']] },
  { en: 'Chains', es: 'Cadenas', runs: [hammerHops(-1), RUN.wallRun('right', 15, 130), looping(RUN.pipeBend(-90, { rise: -28, fans: 2 }), -90), RUN.steps([14, 10, 16]), RUN.rampCove('left', 100)], bars: [[13, 'v'], [23, 'h'], [30, 'v'], [36, 'h']] },
  { en: 'Column', es: 'Columna', runs: [RUN.sChain(), RUN.column(), RUN.pipe({ pitch: -16, fans: 2 }), roofHammers(38, 150), lastWalls('left')], bars: [[6, 'h'], [13, 'v'], [22, 'h'], [38, 'v']] },
];
