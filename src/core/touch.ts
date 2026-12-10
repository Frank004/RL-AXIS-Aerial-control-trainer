import { Rng } from './rng.ts';
import { qAxisAngle, qBetween, qFromPYR, qMul, qNormalize, qRotate, angleBetweenDeg, DEG, RAD, type Quat, type Vec3 } from './math.ts';
import { LEVEL_CONFIG, thresholdDeg, hintLimits, type Level } from './scoring.ts';
import { makeState, TICK_RATE, type RotState } from './physics.ts';
import { simulateGuided, ALL_ROLLS, type RollSet } from './guide.ts';
import { DEFAULT_TUNING } from './input.ts';
import { GHOST_DISTANCE, REACTION_SEC, TIMER_SECONDS, type BallSetup, type Round, type TouchPart } from './rounds.ts';

/**
 * Rocket League's own sizes, in its units (across, up, along), from RocketSim: the Octane hitbox
 * and where its middle sits from the point the car turns about (CarConfig.cpp), and the ball's
 * collision radius (RLConst.h). The hitbox sizes usually quoted (118 x 84 x 36) are not the ones
 * the game simulates with.
 */
const RL = { size: [86.6994, 38.6591, 120.507] as Vec3, offset: [0, 20.755, 13.8757] as Vec3, ball: 91.25 };
/** One of our units is about 28 of the game's: the hitbox comes out as long as these cars are. */
const SCALE = 4.26 / RL.size[2];
const corner = (side: 1 | -1) => RL.size.map((v, i) => (RL.offset[i] + (side * v) / 2) * SCALE) as Vec3;
/**
 * The car's hitbox, measured from the point the car turns about. It is the same for every car, so
 * a touch never depends on the model. As in the game, the car turns about a point low in the box
 * and behind its middle, and the tyres stick out below.
 */
export const HITBOX = { min: corner(-1), max: corner(1) };
export const BALL_RADIUS = RL.ball * SCALE;
/** Moves a car model, built around its own middle, so that it fills the hitbox. */
export const MODEL_SHIFT: Vec3 = [0, RL.offset[1] * SCALE - 0.13, RL.offset[2] * SCALE - 0.04];

const [HX, TOP, FRONT] = HITBOX.max, [, FLOOR, REAR] = HITBOX.min;
const MID_Y = (TOP + FLOOR) / 2, MID_Z = (FRONT + REAR) / 2, HY = (TOP - FLOOR) / 2, HZ = (FRONT - REAR) / 2;
/** Tyres: axle height, where the axles are along the car, radius, and inner edge across the car. */
const TYRE = { y: MODEL_SHIFT[1] - 0.38, front: MODEL_SHIFT[2] + 1.3, rear: MODEL_SHIFT[2] - 1.3, r: 0.45, x: 0.76 };
const unit = (y: number, z: number): Vec3 => { const l = Math.hypot(y, z); return [0, y / l, z / l]; };
/** A ball resting between a pair of tyres, 25 degrees round from straight under the axle so it clears the bumper. */
const onTyres = (axle: number, side: 1 | -1): Vec3 => {
  const reach = TYRE.r + Math.sqrt(BALL_RADIUS ** 2 - TYRE.x ** 2), a = 25 * RAD;
  return unit(TYRE.y - reach * Math.cos(a), axle + side * reach * Math.sin(a));
};
/** Body direction from the car's centre to the ball's for a touch square on each part (nose = +Z, roof = +Y). */
export const PART_AXIS: Record<TouchPart, Vec3> = {
  nose: unit(MID_Y, FRONT + BALL_RADIUS), back: unit(MID_Y, REAR - BALL_RADIUS),
  roof: unit(TOP + BALL_RADIUS, MID_Z), reset: unit(FLOOR - BALL_RADIUS, (TYRE.front + TYRE.rear) / 2),
  front: onTyres(TYRE.front, 1), rear: onTyres(TYRE.rear, -1),
};

/** Distance from the car's centre to the ball's when the ball, coming in along body direction `d`, meets the hitbox. */
export function contactDistance(d: Vec3): number {
  const gap = (t: number) => Math.hypot(...d.map((v, i) => v * t - Math.max(HITBOX.min[i], Math.min(HITBOX.max[i], v * t))));
  let near = 0, far = 8;
  for (let k = 0; k < 24; k++) { const mid = (near + far) / 2; if (gap(mid) < BALL_RADIUS) near = mid; else far = mid; }
  return far;
}

/** Angle to the edge of a hitbox face, `edge` off its middle and `depth` out from the car's centre, as the ball meets it. */
const faceAngle = (edge: number, depth: number) => Math.atan2(edge, Math.abs(depth) + BALL_RADIUS) * DEG;
/** The floor is what lies between the axles, short of the tyres: that is a reset. */
const floorAngle = (edge: number) => Math.atan2(edge, BALL_RADIUS - FLOOR) * DEG;
/**
 * How far off-centre a touch still counts as dead on, degrees: [along the car, across it]. It is
 * the whole hitbox face. A tyre touch runs from the outer edge of one tyre to the outer edge of
 * the other, so a crooked car still counts. The level's own tolerance comes on top.
 */
export const PART_ZONE: Record<TouchPart, [number, number]> = {
  nose: [faceAngle(HY, FRONT), faceAngle(HX, FRONT)], back: [faceAngle(HY, REAR), faceAngle(HX, REAR)],
  roof: [faceAngle(HZ, TOP), faceAngle(HX, TOP)], reset: [floorAngle((TYRE.front - TYRE.rear) / 2 - TYRE.r), floorAngle(HX)],
  front: [15, 45], rear: [15, 45],
};
/** Wheel touches: which way the car faces around the ball does not matter, ghost or not. */
const ANY_TURN: Partial<Record<TouchPart, true>> = { reset: true, front: true, rear: true };

/** Closest direction inside the part's zone to body direction `d`. Every part axis lies in the car's YZ plane. */
function nearestOnPart(part: TouchPart, d: Vec3): Vec3 {
  const [, ay, az] = PART_AXIS[part], [along, across] = PART_ZONE[part];
  const lim = (v: number, deg: number) => Math.max(-deg * RAD, Math.min(deg * RAD, v));
  const u = lim(Math.atan2(d[2] * ay - d[1] * az, d[1] * ay + d[2] * az), along);
  const v = lim(Math.asin(Math.max(-1, Math.min(1, d[0]))), across);
  const c = Math.cos(v), cu = Math.cos(u), su = Math.sin(u);
  return [Math.sin(v), c * (cu * ay - su * az), c * (cu * az + su * ay)];
}

/** A world direction as seen from a car in pose `q`. */
export const fromCar = (q: Quat, dir: Vec3): Vec3 => qRotate([-q[0], -q[1], -q[2], q[3]], dir);

/**
 * How far pose `q` is from a good touch. With a ghost car it is the turn to the nearest pose that
 * meets the ball anywhere in the part's zone, facing as the ghost does. Without one (`free`), and for
 * any wheel touch, only how far the zone is from the ball counts.
 */
export function touchErrorDeg(ball: BallSetup, target: Quat, q: Quat): number {
  const d = fromCar(q, ball.dir);
  const n = nearestOnPart(ball.part, d);
  if (ball.free || ANY_TURN[ball.part]) return Math.acos(Math.max(-1, Math.min(1, d[0] * n[0] + d[1] * n[1] + d[2] * n[2]))) * DEG;
  return angleBetweenDeg(q, qMul(target, qBetween(n, PART_AXIS[ball.part])));
}

/** Touches a level can ask for. */
export const TOUCH_PARTS: Record<Level, TouchPart[]> = { easy: ['nose'], medium: ['nose', 'roof'], hard: ['nose', 'roof', 'reset', 'front', 'rear', 'back'] };
/** Timer lengths the player can pick, seconds per touch. Without one, the difficulty's own time is used. */
export const TOUCH_SECONDS = TIMER_SECONDS;
/** Largest extra turn about the contact line, degrees: 0 keeps the shortest way to the touch. */
const TWIST: Record<Level, number> = { easy: 0, medium: 40, hard: 90 };
/** Turn needed per wave. The lower bound stays above the safe zone so holding still never scores. */
const SEP: Record<Level, [number, number]> = { easy: [32, 80], medium: [30, 100], hard: [45, 150] };

/** Where the ball sits at contact: above and beyond the car as the fixed camera sees it, so it never hides the ghost. */
function ballDir(r: Rng): Vec3 {
  const az = r.range(-60, 60) * RAD, el = r.range(6, 36) * RAD;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}
/** Where the pair starts: kept low enough that the ball clears the HUD while it is far away. */
function pairStart(r: Rng): Vec3 {
  const az = r.range(-30, 14) * RAD, el = r.range(3, 10) * RAD;
  return [Math.sin(az) * Math.cos(el) * GHOST_DISTANCE, Math.sin(el) * GHOST_DISTANCE, Math.cos(az) * Math.cos(el) * GHOST_DISTANCE];
}

/** Pose that puts `part` on a ball lying along `dir`, reached from `start` by the shortest turn plus `twistDeg` about the contact line. */
export function touchPose(start: Quat, part: TouchPart, dir: Vec3, twistDeg = 0): Quat {
  const aim = qMul(qBetween(qRotate(start, PART_AXIS[part]), dir), start); // world-frame turn, so it goes on the left
  return qNormalize(qMul(qAxisAngle(dir, twistDeg * RAD), aim));
}

/**
 * Ball touches: the next wave starts from wherever the car is right now, spin included.
 * A ball comes in with the ghost and the ghost's pose is the one that meets it with one of the
 * level's touch parts. Checked as reachable from that exact state with the player's roll inputs.
 * `free` is the run without a ghost car: only the contact counts, so no twist is asked for.
 * `seconds` sets the timer for every touch; left out (or 0), each difficulty keeps its own time.
 */
export function nextTouch(r: Rng, level: Level, state: RotState, index: number, rolls: RollSet = ALL_ROLLS, tuning = DEFAULT_TUNING, o: { free?: boolean; seconds?: number } = {}): Round {
  const cfg = LEVEL_CONFIG[level];
  const durationTicks = Math.round((o.seconds || cfg.arrivalSec) * TICK_RATE);
  const budget = durationTicks - Math.round(REACTION_SEC * TICK_RATE);
  const tol = thresholdDeg(cfg.thresholdPct) * 0.6;
  const start = qNormalize([state[0], state[1], state[2], state[3]]);
  const startW: Vec3 = [state[4], state[5], state[6]];
  const seed = r.u32();
  const base = { index, seed, start, startW, durationTicks, thresholdPct: cfg.thresholdPct };
  const parts = TOUCH_PARTS[level];
  for (let attempt = 0; attempt < 14; attempt++) {
    const part = parts[r.int(parts.length)];
    const ghostFrom = pairStart(r);
    // Look for a ball this part can meet before giving the part up, so the far ones come out as often as the near ones.
    let dir!: Vec3, target!: Quat, sep = 0, ok = false;
    for (let k = 0; k < 12; k++) {
      dir = ballDir(r);
      target = touchPose(start, part, dir, TWIST[level] && !o.free ? r.range(-TWIST[level], TWIST[level]) : 0);
      sep = angleBetweenDeg(start, target);
      // The lower bound is on the judged error, so a wide zone does not let holding still score.
      ok = sep <= SEP[level][1] && touchErrorDeg({ part, dir, free: o.free }, target, start) >= SEP[level][0];
      if (ok) break;
    }
    if (!ok) continue;
    const run = simulateGuided(makeState(start, startW), target, budget, { tuning, rolls, fast: true, clocked: true, ...hintLimits(cfg.thresholdPct) });
    if (run.finalErrDeg > tol) continue;
    return { ...base, target, ghostFrom, separationDeg: sep, ball: { part, dir, free: !!o.free } };
  }
  // Fallback: one stick-only turn that always fits, with the ball placed where the nose ends up.
  const side = (s: number) => { const q = qNormalize(qMul(start, qFromPYR(0, s * 50, 0))); return { q, dir: qRotate(q, PART_AXIS.nose) }; };
  const a = side(1), b = side(-1);
  const f = a.dir[2] >= b.dir[2] ? a : b; // the side that keeps the ball beyond the car
  return { ...base, target: f.q, ghostFrom: pairStart(r), separationDeg: 50, ball: { part: 'nose', dir: f.dir, free: !!o.free } };
}
