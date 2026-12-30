import { describe, expect, it } from 'vitest';
import { DT, MAX_ANG_SPEED, TICK_RATE } from '../src/core/physics.ts';
import { DEG, RAD, angleBetweenDeg, qFromPYR, qMul, qNormalize, qRotate, type Quat, type Vec3 } from '../src/core/math.ts';
import {
  FLIGHT,
  LANDING,
  RL_SCALE,
  RocketFlightModel,
  lowestPoint,
  makeFlightState,
  makeSettle,
  presentedPose,
  releaseSettle,
  startSettle,
  stepSettle,
  type FlightInput,
  type RingPlatform,
} from '../src/core/rings/index.ts';

const NEUTRAL: FlightInput = { pitch: 0, yaw: 0, roll: 0, steer: 0, stickY: 0, gas: 0, brake: 0, jump: false, boost: 0 };

const PAD: RingPlatform = { kind: 'checkpoint', center: [0, 20, 0], surfaceY: 20, halfWidth: 22, halfLength: 48, yawDeg: 0 };
const WIDE: RingPlatform = { ...PAD, halfWidth: 500, halfLength: 500 };
const REST_Y = PAD.surfaceY + FLIGHT.carRestHeight;

/** Drops a car in pose `q` onto the pad and returns the state it hit the deck in and after. */
function dropOntoPad(q: Quat, vy = -12, w: [number, number, number] = [0, 0, 0]) {
  const model = new RocketFlightModel();
  const s = makeFlightState([0, REST_Y + 2, 0], [0, vy, 3], q, false);
  s.rot[4] = w[0]; s.rot[5] = w[1]; s.rot[6] = w[2];
  let hit: { q: Quat; vy: number } | null = null;
  for (let i = 0; i < TICK_RATE; i++) {
    const before: Quat = [s.rot[0], s.rot[1], s.rot[2], s.rot[3]];
    const vyBefore = s.vel[1];
    model.step(s, NEUTRAL, [PAD], DT);
    if (s.lastAction === 'land') { hit = { q: before, vy: vyBefore }; break; }
  }
  if (!hit) throw new Error('never landed');
  return { s, hit };
}

describe('Landing record in the flight model', () => {
  it('takes a pad flat on the tick the wheels are down and records what lean, spin and fall were left', () => {
    // Within the springs' travel the pad takes the car the tick its pivot is down, as it always has.
    const q = qFromPYR(5, 35, -4);
    const { s, hit } = dropOntoPad(q, -12, [0.4, 0, -0.3]);
    expect(s.grounded).toBe(true);
    expect(s.pos[1]).toBeCloseTo(REST_Y, 9);
    expect(s.landSeq).toBe(1);
    const flat: Quat = [s.rot[0], s.rot[1], s.rot[2], s.rot[3]];
    expect(Math.abs(qRotate(flat, [0, 1, 0])[1] - 1)).toBeLessThan(1e-9);
    // landTilt over the flat pose is the pose the car came in with, one tick of its spin on.
    const rebuilt = qNormalize(qMul(s.landTilt, flat));
    expect(angleBetweenDeg(rebuilt, hit.q)).toBeLessThan(0.5);
    expect(angleBetweenDeg(rebuilt, flat)).toBeGreaterThan(3);
    // The spin it arrived with, after the air damping of that tick.
    expect(s.landAngVel[0]).toBeGreaterThan(0.1);
    expect(s.landAngVel[2]).toBeLessThan(-0.05);
    expect(Math.hypot(...s.landAngVel)).toBeLessThan(0.5);
    expect(s.landImpactSpeed).toBeCloseTo(-hit.vy + FLIGHT.gravity * DT, 6);
    expect(s.landImpactSpeed).toBeGreaterThan(12);
    expect(s.landRise).toBe(0);
  });

  it('lands a flat car exactly as before: same tick, same place, same speed', () => {
    const { s } = dropOntoPad(qFromPYR(0, 0, 0), -12);
    // Two units up at 12 u/s: the first tick on which the summed fall passes them.
    let y = 2, vy = -12, ticks = 0;
    while (y > 0) { vy -= FLIGHT.gravity * DT; y += vy * DT; ticks++; }
    const again = makeFlightState([0, REST_Y + 2, 0], [0, -12, 3], [0, 0, 0, 1], false);
    const model = new RocketFlightModel();
    for (let i = 0; i < ticks - 1; i++) model.step(again, NEUTRAL, [PAD], DT);
    expect(again.grounded).toBe(false);
    model.step(again, NEUTRAL, [PAD], DT);
    expect(again.grounded).toBe(true);
    expect(again.vel).toEqual([0, 0, 3]);
    expect(s.landImpactSpeed).toBeCloseTo(-vy, 9);
  });

  it('keeps the record out of the sim: a flat landing records no tilt, and the count starts at zero on a spawn', () => {
    const fresh = makeFlightState([0, REST_Y, 0], [0, 0, 0], [0, 0, 0, 1], true);
    expect(fresh.landSeq).toBe(0);
    const { s } = dropOntoPad(qFromPYR(0, 90, 0));
    expect(angleBetweenDeg(s.landTilt, [0, 0, 0, 1])).toBeLessThan(1e-6);
    expect(s.landSeq).toBe(1);
  });
});

describe('Landing settle (RocketSim suspension, one spring under the body and one about the tilt)', () => {
  it('takes its numbers from RocketSim: ~22.4 rad/s, damping 0.56 in and 0.89 out, 12 UU of travel, 8° of spring', () => {
    expect(LANDING.springRate).toBeCloseTo(22.36, 1);
    expect(LANDING.dampingIn).toBeCloseTo(0.559, 2);
    expect(LANDING.dampingOut).toBeCloseTo(0.894, 2);
    expect(LANDING.maxTravel).toBeCloseTo(12 * (4.26 / 120.507), 9);
    expect(LANDING.springAngle * DEG).toBeCloseTo(8.04, 1);
  });

  it('brings the lean the pad took the car with down in a tenth of a second, without a bounce anyone sees, then goes idle', () => {
    const { s } = dropOntoPad(qFromPYR(25, 35, -14));
    const flat: Quat = [s.rot[0], s.rot[1], s.rot[2], s.rot[3]];
    const settle = makeSettle();
    startSettle(settle, s);
    expect(settle.active).toBe(true);
    // At most what the springs can take: the rest was tipped out before the wheels were down.
    expect(Math.abs(settle.angle)).toBeLessThan(10 * RAD);
    let prev = presentedPose(settle, flat, s.pos, null).quat;
    let maxStepDeg = 0, overshoot = 0;
    for (let i = 0; i < 30; i++) {
      stepSettle(settle, 1 / 60);
      const now = presentedPose(settle, flat, s.pos, null).quat;
      maxStepDeg = Math.max(maxStepDeg, angleBetweenDeg(prev, now));
      if (i > 5) overshoot = Math.max(overshoot, angleBetweenDeg(now, flat));
      prev = now;
    }
    expect(maxStepDeg).toBeLessThan(8);
    expect(overshoot).toBeLessThan(3);
    for (let i = 0; i < 120; i++) stepSettle(settle, 1 / 60);
    expect(settle.active).toBe(false);
    expect(presentedPose(settle, flat, s.pos, null).quat).toBe(flat);
  });

  it('does not play on in the air: a jump right after a landing lets go of it within a few frames', () => {
    const { s } = dropOntoPad(qFromPYR(25, 0, 0), -14);
    const settle = makeSettle();
    startSettle(settle, s);
    releaseSettle(settle, 0.05);
    expect(Math.abs(settle.angle)).toBeLessThan(1.5 * RAD);
    expect(Math.abs(settle.dip)).toBeLessThan(0.06);
    releaseSettle(settle, 0.15);
    expect(settle.active).toBe(false);
  });

  it('plays the same whatever the frame length', () => {
    const { s } = dropOntoPad(qFromPYR(6, 0, 4));
    const a = makeSettle(); startSettle(a, s);
    const b = makeSettle(); startSettle(b, s);
    for (let i = 0; i < 18; i++) stepSettle(a, 1 / 60);
    for (let i = 0; i < 9; i++) stepSettle(b, 1 / 30);
    expect(a.angle).toBeCloseTo(b.angle, 12);
    expect(a.dip).toBeCloseTo(b.dip, 12);
  });

  it('bottoms out the springs on a hard landing and comes back up to rest without sinking the tyres through the deck', () => {
    const { s } = dropOntoPad([0, 0, 0, 1], -30);
    const flat: Quat = [s.rot[0], s.rot[1], s.rot[2], s.rot[3]];
    const settle = makeSettle();
    startSettle(settle, s);
    expect(settle.dipRate).toBeGreaterThan(25);
    let maxDip = 0;
    let lowest = Infinity;
    for (let i = 0; i < 90; i++) {
      stepSettle(settle, 1 / 60);
      maxDip = Math.max(maxDip, settle.dip);
      const pose = presentedPose(settle, flat, s.pos, PAD.surfaceY);
      lowest = Math.min(lowest, pose.pos[1] + lowestPoint(pose.quat) - PAD.surfaceY);
    }
    // The stop is reached inside a frame; by the frame's end the springs are already on the way back.
    expect(maxDip).toBeGreaterThan(LANDING.maxTravel * 0.9);
    expect(maxDip).toBeLessThanOrEqual(LANDING.maxTravel);
    expect(lowest).toBeGreaterThanOrEqual(-LANDING.maxTravel - 1e-9);
    expect(Math.abs(settle.dip)).toBeLessThan(0.01);
    expect(presentedPose(settle, flat, s.pos, PAD.surfaceY).pos[1]).toBeCloseTo(REST_Y, 2);
  });

  it('keeps the tyres on top of the deck while the lean plays out', () => {
    const { s } = dropOntoPad(qFromPYR(7, 0, 0));
    const flat: Quat = [s.rot[0], s.rot[1], s.rot[2], s.rot[3]];
    const settle = makeSettle();
    startSettle(settle, s);
    settle.dipRate = 0; settle.dip = 0; // the tilt alone
    const first = presentedPose(settle, flat, s.pos, PAD.surfaceY);
    expect(first.pos[1]).toBeGreaterThan(REST_Y + 0.05);
    expect(first.pos[1] + lowestPoint(first.quat)).toBeCloseTo(PAD.surfaceY, 9);
    for (let i = 0; i < 60; i++) {
      stepSettle(settle, 1 / 60);
      const pose = presentedPose(settle, flat, s.pos, PAD.surfaceY);
      expect(pose.pos[1] + lowestPoint(pose.quat)).toBeGreaterThanOrEqual(PAD.surfaceY - 1e-9);
    }
    // Off any deck nothing holds the car up, nor under a pad: a car falling past one is not drawn on it.
    expect(presentedPose(makeSettle(), flat, s.pos, null).pos).toEqual(s.pos);
    const under: Vec3 = [0, PAD.surfaceY - 3, 0];
    expect(presentedPose(makeSettle(), qFromPYR(30, 0, 0), under, PAD.surfaceY).pos).toEqual(under);
  });
});

/**
 * RocketSim (commit c2baacb8, compiled and run on a flat plane): seconds from the first point of the
 * car touching to three wheels on the ground, dropped level-headed at the lean and fall given, no input.
 */
describe('Coming down tilted: the car tips onto its wheels before it is on the ground', () => {
  /** A car whose lowest point is just over the pad, falling at `fall` UU/s. */
  const above = (q: Quat, fall: number, hasFlip = true) => {
    const s = makeFlightState([0, PAD.surfaceY - lowestPoint(q) + 0.02, 0], [0, -fall * RL_SCALE, 14], q, false);
    s.hasFlip = hasFlip;
    if (!hasFlip) { s.jumped = true; s.flipTimer = 0; }
    return s;
  };
  const timeToGround = (q: Quat, fall: number, input: FlightInput = NEUTRAL) => {
    const model = new RocketFlightModel();
    const s = above(q, fall);
    let t = 0;
    while (!s.grounded && t < 600) { model.step(s, input, [WIDE], DT); t++; }
    return t * DT;
  };

  it.each([
    // nose up, roll, fall (UU/s), RocketSim (s)
    [20, 0, 100, 0.125], [20, 0, 300, 0.067], [20, 0, 600, 0.042],
    [30, 0, 300, 0.108], [40, 0, 600, 0.117], [56, 0, 300, 0.208], [56, 0, 600, 0.167],
    [-20, 0, 300, 0.067], [-40, 0, 300, 0.133], [-60, 0, 600, 0.192],
    [0, 30, 300, 0.075], [0, 50, 300, 0.15], [0, 70, 300, 0.217],
  ])('pitch %i, roll %i, falling at %i UU/s: on the ground after %f s, within 0.05', (pitch, roll, fall, rocketSim) => {
    expect(Math.abs(timeToGround(qFromPYR(pitch, 0, roll), fall) - rocketSim)).toBeLessThan(0.05);
  });

  it('on two wheels a jump is the 2nd jump, and nothing at all when that is spent; on three it is a jump', () => {
    // Thirty degrees nose up at 300 UU/s: RocketSim has it on the ground 0.108 s after the tail touches.
    const press = (after: number, hasFlip: boolean) => {
      const model = new RocketFlightModel();
      const s = above(qFromPYR(30, 0, 0), 300, hasFlip);
      for (let i = 0; i < after; i++) model.step(s, NEUTRAL, [WIDE], DT);
      const wheels = s.wheels, grounded = s.grounded;
      model.step(s, { ...NEUTRAL, jump: true }, [WIDE], DT);
      return { s, action: s.lastAction, wheels, grounded };
    };
    const early = press(5, true);
    expect(early.grounded).toBe(false);
    expect(early.wheels).toBe(2);
    expect(early.action).toBe('double_jump');
    // Along the car's own up, off a fall: under half of a jump's height (RocketSim: 29 to 40 UU over rest, not 77).
    const model = new RocketFlightModel();
    let top = 0;
    for (let i = 0; i < 120 && !early.s.grounded; i++) { model.step(early.s, NEUTRAL, [WIDE], DT); top = Math.max(top, early.s.pos[1] - REST_Y); }
    expect(top / RL_SCALE).toBeLessThan(45);

    const spent = press(5, false);
    expect(spent.action).toBeNull();
    expect(spent.s.vel[1]).toBeLessThanOrEqual(0);

    const down = press(16, false);
    expect(down.grounded).toBe(true);
    expect(down.action).toBe('jump');
  });

  it('a front flip started too close to the ground hits its nose and throws the car up; closer still it is a wavedash', () => {
    const flip = (gap: number, pitch: number) => {
      const model = new RocketFlightModel();
      const s = makeFlightState([0, REST_Y + gap * RL_SCALE, 0], [0, -300 * RL_SCALE, 500 * RL_SCALE], qFromPYR(pitch, 0, 0), false);
      s.jumped = true; s.flipTimer = 1;
      let t = 0, top = 0;
      while (!s.grounded && t < 400) {
        model.step(s, { ...NEUTRAL, pitch: -1, jump: t === 0 }, [WIDE], DT);
        t++;
        if (t > 12) top = Math.max(top, (s.pos[1] - REST_Y) / RL_SCALE);
      }
      return { sec: t * DT, top };
    };
    // RocketSim, 50 UU up and level: thrown 110 UU over rest and down after 1.39 s. The reference
    // footage does it twice (at 6.7 and 33.4 s). Before, the car landed flat after 0.15 s.
    const tumble = flip(50, 0);
    expect(tumble.top).toBeGreaterThan(70);
    expect(Math.abs(tumble.sec - 1.39)).toBeLessThan(0.25);
    expect(flip(22, 20).sec).toBeLessThan(0.2);
  });

  it.each([
    // ticks from the jump to the flip, RocketSim: height over rest (UU), seconds from the jump to the ground
    [6, 89, 1.23], [12, 85, 1.26], [24, 78, 1.32],
  ])('a front flip %i ticks after the jump: as high and as long as in RocketSim', (after, top, sec) => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, REST_Y, 0], [0, 0, 500 * RL_SCALE], qFromPYR(0, 0, 0), true);
    let t = 0, high = 0;
    while ((t < 3 || !s.grounded) && t < 300) {
      const flip = t >= after;
      model.step(s, { ...NEUTRAL, gas: 1, pitch: flip ? -1 : 0, jump: t === 0 || (flip && t < after + 2) }, [WIDE], DT);
      t++;
      high = Math.max(high, (s.pos[1] - REST_Y) / RL_SCALE);
    }
    expect(Math.abs(high - top)).toBeLessThan(8);
    expect(Math.abs(t * DT - sec)).toBeLessThan(0.06);
  });

  it('a wheel on the deck takes the air control away, as `_UpdateAirTorque` does', () => {
    const roll = (input: FlightInput) => {
      const model = new RocketFlightModel();
      const s = above(qFromPYR(40, 0, 0), 300);
      for (let i = 0; i < 6; i++) model.step(s, NEUTRAL, [WIDE], DT);
      expect(s.wheels).toBeGreaterThan(0);
      model.step(s, input, [WIDE], DT);
      return [...s.rot];
    };
    expect(roll({ ...NEUTRAL, roll: 1 })).toEqual(roll(NEUTRAL));
  });

  it('never drops the car through the deck nor leaves it lying on it, whatever way up it comes', () => {
    let slowest = 0;
    for (let pitch = -90; pitch <= 90; pitch += 15) {
      for (let roll = -180; roll < 180; roll += 15) {
        const model = new RocketFlightModel();
        const s = above(qFromPYR(pitch, 20, roll), 400);
        let t = 0;
        while (!s.grounded && t < 480) {
          model.step(s, NEUTRAL, [WIDE], DT);
          t++;
          expect(s.pos[1]).toBeGreaterThan(PAD.surfaceY);
        }
        expect(s.grounded, `pitch ${pitch} roll ${roll}`).toBe(true);
        slowest = Math.max(slowest, t * DT);
      }
    }
    expect(slowest).toBeLessThan(1.4);
  });

  it('rolls over from its roof by itself, under the car\'s top spin', () => {
    const model = new RocketFlightModel();
    const s = above(qFromPYR(0, 0, 175), 200);
    let t = 0, spin = 0;
    while (!s.grounded && t < 480) { model.step(s, NEUTRAL, [WIDE], DT); spin = Math.max(spin, Math.hypot(s.rot[4], s.rot[5], s.rot[6])); t++; }
    // A half turn at 5.5 rad/s takes 0.57 s; RocketSim's auto-flip is on its wheels 0.67 to 0.70 s after the press.
    expect(t * DT).toBeGreaterThan(0.55);
    expect(t * DT).toBeLessThan(1.3);
    expect(spin).toBeLessThanOrEqual(MAX_ANG_SPEED + 1e-9);
  });
});
