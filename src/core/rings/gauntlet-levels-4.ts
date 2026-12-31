import { RING_GEOM } from './constants.ts';
import { big, chainOf, G, gentle, looping, meet, PIECE, RUN, SPACE, type LevelBuilder, type LevelSpec, type PanelWay, type Run, type Side } from './gauntlet-builder.ts';

/**
 * Levels 16 to 20 of the Gauntlet, the last world: every piece and every hazard.
 *
 * A level is its name and the runs it is made of, forty rings in all. A run used by this world alone
 * is written here, with the builder's pieces; one that more worlds share is in gauntlet-builder.ts.
 * Every run here has eight rings.
 */

/** The radius of a bent pipe, and the ring scale that stands clear inside it. */
const BENT = PIECE.pipeRadius + 1;
const INSIDE = (BENT - 4) / RING_GEOM.baseRadius;

/** The climbs of a chain, ring by ring, and how far the line turns into each. */
type Chain = readonly [dy: readonly number[], turns?: readonly number[]];
const sum = (v: readonly number[] = []): number => v.reduce((n, x) => n + x, 0);

/**
 * A pipe that winds: `turn` degrees in all, `rise` higher (or lower) at its far end, made of `parts`
 * equal bends end to end with a ring between each two. `fans` says which of the bends has a fan
 * turning half way round it. `lead` and `tail` shape the chains into and out of it: the climbs, then
 * the turns, which are kept on top of the pipe's own.
 */
const windPipe = (turn: number, rise: number, parts: 2 | 3 | 4, fans: readonly number[], shape: { lead?: Chain; tail?: Chain } = {}): Run => looping((b, s) => {
  const [leadDy, leadTurn] = shape.lead ?? [[1, 0]];
  const [tailDy, tailTurn] = shape.tail ?? [([[1, 1, -1, -1], [1, 0, -1], [0, -1]] as const)[parts - 2]];
  chainOf(b, s, leadDy, leadTurn);
  b.go(SPACE.before + 10, 0, 0, false);
  for (let i = 0; i < parts; i++) {
    b.bend(turn / parts, { radius: BENT, bend: 100, rise: rise / parts, fans: fans.includes(i) ? [0.5] : [] });
    if (i < parts - 1) b.ring(INSIDE);
  }
  b.go(SPACE.after * 0.7, rise * 0.1).ring(big(s, 1.2));
  chainOf(b, s, tailDy, tailTurn);
}, turn + sum(shape.lead?.[1]) + sum(shape.tail?.[1]));

/**
 * A quarter pipe straight off the pad, a column of rings over it flown on boost, and at the top the
 * mouth of a pipe that winds `turn` degrees and ends `rise` higher (or lower), a fan in its first and
 * last bends. The level wins its height here, at its start: what follows is the way down from it, so
 * a level that dives far stays clear of the floor with its start pad no higher than any other's.
 */
const towerPipe = (turn: number, rise: number, tail: Chain): Run => looping((b, s) => {
  b.ramp(80, { radius: 28, runIn: 40 });
  for (const up of TOWER.rises) b.boostUp(up).ringArc(s);
  b.go(70, TOWER.over).ring(0.86, 0.4);
  b.go(SPACE.before + 10, 0, 0, false);
  for (let i = 0; i < 3; i++) {
    b.bend(turn / 3, { radius: BENT, bend: 100, rise: rise / 3, fans: i === 1 ? [] : [0.5] });
    if (i < 2) b.ring(INSIDE);
  }
  b.go(SPACE.after * 0.7, rise * 0.1).ring(big(s, 1.2));
  chainOf(b, s, tail[0], tail[1]);
}, turn + sum(tail[1]));
/** The tower's column: how far over the ramp's lip each of its rings stands above the last, and the climb out over its top. */
const TOWER = { rises: [18, 46], over: 34 } as const;

/**
 * A full circle on two walls, each a half turn, with a climb between them, so the line comes round
 * a storey over its own way in. The climb is gentle enough to be made from the wheels' speed.
 */
const roundabout = (hand: 1 | -1): Run => looping((b, s) => {
  chainOf(b, s, [1]);
  b.go(SPACE.before + 14, 0, 0, false).curve(180 * hand, { radius: 60, height: 34, block: true });
  b.go(90, 15, 0, false).ring(big(s, 1.5), 0.12);
  b.go(G, 17, 0, false).ring(big(s), 0.14);
  b.go(SPACE.before + 14, 2, 0, false).curve(180 * hand, { radius: 60, height: 34, block: true });
  b.go(90, 12, 0, false).ring(big(s, 1.5), 0.1);
  chainOf(b, s, [10, 8, -12, -14], [14 * hand, 16 * hand, -16 * hand, -16 * hand]);
}, 358 * hand);

/**
 * A ramp that throws the car up at a flat roof tipped to one side, with a panel under it: the way on
 * is along the roof. A larger ring out of the slot, on to a second launch and a weave that dives away.
 */
const roofThrow = (roll: number): Run => (b, s) => {
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  b.go(SPACE.before + 30, 3);
  b.ceiling(50, { height: 11, roll, block: true }).go(50, 0, 0, false);
  b.go(SPACE.after, -3).ring(big(s, 1.3));
  chainOf(b, s, [-4], [9]);
  stair(b, s);
  chainOf(b, s, [-7, -9, -6, -2], [11, -10, -12, -6]);
};

/**
 * Four small rings far apart on one heading, over a rise and down the other side, then a very large
 * one and a chain that turns out of it and climbs.
 */
const threader = (hand: 1 | -1): Run => looping((b, s) => {
  for (const dy of [8, 12, -12, -14]) b.go(110, dy).ring(s * 0.9, dy / 160);
  b.go(110, -2).ring(big(s, 1.7));
  chainOf(b, s, [10, 12, -4], [14 * hand, 16 * hand, 14 * hand]);
}, 44 * hand);

/** A pad with a hammer over it: the line comes down onto it and climbs off it to the next ring. */
function anvil(b: LevelBuilder, s: number, periodSec: number, phase = 0): void {
  b.go(G, -5).hammer(24, { periodSec, phase }).floor(52, 14);
  b.go(G, 6).ring(s);
}

/** A pad with two hammers over it, swinging against each other. */
function twin(b: LevelBuilder, s: number, periodSec: number): void {
  b.go(G, -5).hammer(14, { periodSec }).hammer(40, { periodSec, phase: Math.PI }).floor(56, 14);
  b.go(G, 6).ring(s);
}

/** A straight ramp up off the line, flown from its end through a large ring. */
function stair(b: LevelBuilder, s: number): void {
  b.go(SPACE.before + 44, -4);
  b.slope(40, 12);
  b.fly(56).ringArc(big(s, 1.5));
}

/** A panel across the flight with a ring past it: the way round is where its arrow says. */
function shutter(b: LevelBuilder, s: number, way: PanelWay, dy = 0): void {
  b.go(60, 0, 0, false).panel(way, 0, 6);
  b.go(60, dy).ring(s);
}

/** Two launches with a blocking panel to get round after each, and a third panel on the way down. */
const panelSteps = (ways: readonly [PanelWay, PanelWay, PanelWay]): Run => looping((b, s) => {
  chainOf(b, s, [1]);
  stair(b, s);
  shutter(b, s, ways[0]);
  stair(b, s);
  shutter(b, s, ways[1], -8);
  chainOf(b, s, [-12], [20]);
  shutter(b, s, ways[2]);
  chainOf(b, s, [12], [20]);
}, 40, 0.6);

/** Launches one after another, with a hammer pad where the first comes down and two hammers where the second does. */
const hammerSteps = (periodSec: number, stairs: 2 | 3 = 3): Run => gentle((b, s) => {
  chainOf(b, s, [2, 3]);
  stair(b, s);
  anvil(b, s, periodSec);
  stair(b, s);
  twin(b, s, periodSec);
  if (stairs === 3) {
    stair(b, s);
    chainOf(b, s, [-6]);
  } else chainOf(b, s, [-3, -6]);
}, 0.3);

/**
 * Launches and hammer pads on a line that swings: it dives into the first launch, turns at each pad
 * it leaves, and dives out of the last.
 */
const hammerWeave = (periodSec: number, hand: 1 | -1): Run => looping((b, s) => {
  chainOf(b, s, [-10, -12], [-14 * hand, -16 * hand]);
  stair(b, s);
  anvil(b, s, periodSec);
  b.h += 16 * hand;
  stair(b, s);
  twin(b, s, periodSec);
  b.h += 16 * hand;
  stair(b, s);
  chainOf(b, s, [-14], [16 * hand]);
}, 18 * hand, 0.3);

/** Two walls that turn the car one way and back, with a panel to get round as each lets go. */
const panelCurves = (hand: 1 | -1, ways: readonly [PanelWay, PanelWay]): Run => gentle((b, s) => {
  chainOf(b, s, [3, 4]);
  [1, -1].forEach((way, i) => {
    b.go(SPACE.before + 14).curve(70 * way * hand, { radius: 90, height: 34 });
    b.go(76, -16).ring(big(s, 1.5), -0.15);
    shutter(b, s, ways[i]);
  });
  chainOf(b, s, [4, 0]);
}, 0.6);

/**
 * A wall that turns the car into the mouth of a bent pipe, `rise` higher or lower at its far end,
 * with fans in its first and last bends.
 */
const curvePipe = (curveTurn: number, pipeTurn: number, rise: number): Run => looping((b, s) => {
  chainOf(b, s, [1]);
  b.go(SPACE.before + 14).curve(curveTurn, { radius: 56, height: 34 });
  b.go(80).ring(big(s, 1.4));
  b.go(SPACE.before + 10, 0, 0, false);
  for (let i = 0; i < 3; i++) {
    b.bend(pipeTurn / 3, { radius: BENT, bend: 100, rise: rise / 3, fans: i === 1 ? [] : [0.5] });
    if (i < 2) b.ring(INSIDE);
  }
  b.go(SPACE.after * 0.7, rise * 0.1).ring(big(s, 1.2));
  chainOf(b, s, [1, 0, -1]);
}, curveTurn + pipeTurn);

/**
 * A wall that turns the car by `turn` degrees, a straight ramp to launch from as it lets go, a pad
 * under two hammers where the flight comes down, and a chain out.
 */
const clockTower = (turn: number, periodSec: number): Run => looping((b, s) => {
  chainOf(b, s, [3, 4]);
  b.go(SPACE.before + 14).curve(turn, { radius: 100, height: 34, block: true });
  b.go(76, -20).ring(big(s, 1.5), -0.2);
  b.go(SPACE.before + 10, -4);
  b.slope(44, 16);
  b.fly(56).ringArc(big(s));
  twin(b, s, periodSec);
  chainOf(b, s, [12, 6, -14], [16, 18, 14]);
}, turn + 48);

/**
 * A leaning wall that the flight off a ramp runs onto, a slope to land on, and three hammers over two
 * pads with a second launch between them.
 */
const wallForge = (side: Side, periodSec: number): Run => gentle((b, s) => {
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  b.fly(20);
  meet(b, side);
  b.wall(side, 110, { lean: 35, height: 40, block: true }).go(110, 0, 0, false);
  b.go(SPACE.before + 30, -19);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(big(s, 1.5), -0.15);
  anvil(b, s, periodSec);
  stair(b, s);
  twin(b, s, periodSec);
  chainOf(b, s, [1, 0, -2]);
}, 0.3);

/**
 * Four pieces in a row: a ramp, a leaning wall on each side that the flight runs onto, and a slope to
 * land on; then a way out that climbs one way and dives back the other.
 */
const wallSwing = (first: Side): Run => looping((b, s) => {
  const other: Side = first === 'right' ? 'left' : 'right';
  b.ramp(30);
  b.fly(56).ringArc(big(s));
  b.fly(20);
  meet(b, first);
  b.wall(first, 80, { lean: 35, height: 40, block: true }).go(80, 0, 0, false);
  b.go(60).ring(big(s, 1.3));
  meet(b, other);
  b.go(SPACE.before);
  b.wall(other, 80, { lean: 35, height: 40, block: true }).go(80, 0, 0, false);
  b.go(SPACE.before + 30, -19);
  b.slope(56, -16);
  b.go(SPACE.before + 20, -6).ring(s, -0.15);
  chainOf(b, s, [2, 12, 14, -8, -14], [14, 18, -12, -18, -16]);
}, -14);

export const LEVELS_4: readonly LevelSpec[] = [
  {
    en: 'Blockers', es: 'Bloqueos',
    runs: [panelSteps(['left', 'down', 'right']), windPipe(150, 30, 3, [1]), hammerSteps(4, 2), RUN.sChain(-1), wallSwing('right')],
    bars: [[13, 'v'], [22, 'h'], [29, 'v'], [30, 'h'], [37, 'h']],
  },
  {
    en: 'The Drop', es: 'La Caída',
    runs: [RUN.pipe({ pitch: -12, fans: 2 }), RUN.column(), RUN.drop(), hammerSteps(3.6), panelCurves(1, ['down', 'left'])],
    bars: [[3, 'h'], [5, 'v'], [6, 'h'], [13, 'v'], [38, 'v']],
  },
  {
    en: 'Needle', es: 'Aguja',
    runs: [threader(1), hammerSteps(3.2), roundabout(-1), roofThrow(-20), windPipe(-150, -34, 3, [0, 2])],
    bars: [[1, 'v'], [2, 'h'], [3, 'v'], [22, 'h'], [30, 'v'], [37, 'h']],
  },
  {
    en: 'Clockwork', es: 'Relojería',
    drivesOff: true,
    runs: [towerPipe(-84, -18, [[-9, -12], [-13, -14]]), hammerWeave(3, 1), clockTower(-80, 3.2), windPipe(360, 90, 4, [1, 3]), RUN.coveDrop('left')],
    bars: [[5, 'h'], [20, 'v'], [21, 'h'], [22, 'v'], [37, 'h']],
  },
  {
    en: 'Gauntlet', es: 'El Desafío',
    runs: [RUN.pipe({ pitch: 10, fans: 2 }), RUN.column(), RUN.drop(), wallForge('right', 2.8), curvePipe(90, -150, -30)],
    bars: [[3, 'v'], [5, 'h'], [12, 'h'], [13, 'v'], [14, 'h'], [30, 'v'], [37, 'h'], [38, 'v']],
  },
];
