import { describe, expect, it } from 'vitest';
import { DT, TICK_RATE } from '../src/core/physics.ts';
import { DEG, RAD, angleBetweenDeg, qFromPYR, qMul, qNormalize, qRotate, type Quat, type Vec3 } from '../src/core/math.ts';
import {
  FLIGHT,
  LANDING,
  RocketFlightModel,
  lowestPoint,
  makeFlightState,
  makeSettle,
  presentedPose,
  startSettle,
  stepSettle,
  type FlightInput,
  type RingPlatform,
} from '../src/core/rings/index.ts';

const NEUTRAL: FlightInput = { pitch: 0, yaw: 0, roll: 0, steer: 0, stickY: 0, gas: 0, brake: 0, jump: false, boost: 0 };

const PAD: RingPlatform = { kind: 'checkpoint', center: [0, 20, 0], surfaceY: 20, halfWidth: 22, halfLength: 48, yawDeg: 0 };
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
  it('snaps the wheels flat on the tick and records the pose, spin and fall the deck was hit with', () => {
    const q = qFromPYR(22, 35, -14);
    const { s, hit } = dropOntoPad(q, -12, [0.4, 0, -0.3]);
    expect(s.grounded).toBe(true);
    expect(s.pos[1]).toBeCloseTo(REST_Y, 9);
    expect(s.landSeq).toBe(1);
    const flat: Quat = [s.rot[0], s.rot[1], s.rot[2], s.rot[3]];
    expect(Math.abs(qRotate(flat, [0, 1, 0])[1] - 1)).toBeLessThan(1e-9);
    // landTilt over the flat pose is the pose the car came in with, one tick of its spin on.
    const rebuilt = qNormalize(qMul(s.landTilt, flat));
    expect(angleBetweenDeg(rebuilt, hit.q)).toBeLessThan(0.5);
    expect(angleBetweenDeg(rebuilt, flat)).toBeGreaterThan(20);
    // The spin it arrived with, after the air damping of that tick.
    expect(s.landAngVel[0]).toBeGreaterThan(0.1);
    expect(s.landAngVel[2]).toBeLessThan(-0.05);
    expect(Math.hypot(...s.landAngVel)).toBeLessThan(0.5);
    expect(s.landImpactSpeed).toBeCloseTo(-hit.vy + FLIGHT.gravity * DT, 6);
    expect(s.landImpactSpeed).toBeGreaterThan(12);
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
  it('takes its numbers from RocketSim: ~22.4 rad/s, damping 0.56 in and 0.89 out, 12 UU of travel, 8° of spring, tipping at ~8.8 rad/s²', () => {
    expect(LANDING.springRate).toBeCloseTo(22.36, 1);
    expect(LANDING.dampingIn).toBeCloseTo(0.559, 2);
    expect(LANDING.dampingOut).toBeCloseTo(0.894, 2);
    expect(LANDING.maxTravel).toBeCloseTo(12 * (4.26 / 120.507), 9);
    expect(LANDING.springAngle * DEG).toBeCloseTo(8.04, 1);
    expect(LANDING.tipAccel).toBeCloseTo(8.79, 1);
  });

  it('tips over under gravity from a steep landing: about 0.3 s from 24° and 0.6 s from 80°, both ending flat', () => {
    const timeToFlat = (pitchDeg: number) => {
      const { s } = dropOntoPad(qFromPYR(pitchDeg, 0, 0));
      const settle = makeSettle();
      startSettle(settle, s);
      settle.angRate = 0;
      let t = 0;
      while (Math.abs(settle.angle) > 2 * RAD && t < 3) { stepSettle(settle, 1 / 120); t += 1 / 120; }
      return t;
    };
    const t24 = timeToFlat(24), t45 = timeToFlat(45), t80 = timeToFlat(80);
    expect(t24).toBeGreaterThan(0.2);
    expect(t24).toBeLessThan(0.4);
    expect(t45).toBeGreaterThan(t24);
    expect(t80).toBeGreaterThan(0.5);
    expect(t80).toBeLessThan(0.8);
  });

  it('starts in the pose the deck was hit in and brings it flat within half a second, then goes idle', () => {
    const q = qFromPYR(22, 35, -14);
    const { s, hit } = dropOntoPad(q);
    const flat: Quat = [s.rot[0], s.rot[1], s.rot[2], s.rot[3]];
    const settle = makeSettle();
    startSettle(settle, s);
    expect(settle.active).toBe(true);
    const at0 = presentedPose(settle, flat, s.pos, null).quat;
    expect(angleBetweenDeg(at0, hit.q)).toBeLessThan(0.5);

    let t = 0;
    let maxStepDeg = 0;
    let prev = at0;
    while (t < 0.5) {
      stepSettle(settle, 1 / 60);
      t += 1 / 60;
      const now = presentedPose(settle, flat, s.pos, null).quat;
      maxStepDeg = Math.max(maxStepDeg, angleBetweenDeg(prev, now));
      prev = now;
    }
    expect(angleBetweenDeg(prev, flat)).toBeLessThan(2);
    // No frame moves the car more than a few degrees: the snap is gone.
    expect(maxStepDeg).toBeLessThan(8);
    for (let i = 0; i < 120; i++) stepSettle(settle, 1 / 60);
    expect(settle.active).toBe(false);
    expect(presentedPose(settle, flat, s.pos, null).quat).toBe(flat);
  });

  it('plays the same whatever the frame length', () => {
    const { s } = dropOntoPad(qFromPYR(18, 0, 9));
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

  it('holds the car up on the wheels that touch first, so nothing goes under the deck while it tips', () => {
    const { s } = dropOntoPad(qFromPYR(25, 0, 0));
    const flat: Quat = [s.rot[0], s.rot[1], s.rot[2], s.rot[3]];
    const settle = makeSettle();
    startSettle(settle, s);
    settle.dipRate = 0; // the tilt alone
    const first = presentedPose(settle, flat, s.pos, PAD.surfaceY);
    expect(first.pos[1]).toBeGreaterThan(REST_Y + 0.3);
    expect(first.pos[1] + lowestPoint(first.quat)).toBeCloseTo(PAD.surfaceY, 9);
    for (let i = 0; i < 60; i++) {
      stepSettle(settle, 1 / 60);
      const pose = presentedPose(settle, flat, s.pos, PAD.surfaceY);
      expect(pose.pos[1] + lowestPoint(pose.quat)).toBeGreaterThanOrEqual(PAD.surfaceY - 1e-9);
    }
    expect(presentedPose(settle, flat, s.pos, PAD.surfaceY).pos[1]).toBeCloseTo(REST_Y, 3);
    // Off any deck nothing holds the car up, nor under a pad: a car falling past one is not drawn on it.
    expect(presentedPose(makeSettle(), flat, s.pos, null).pos).toEqual(s.pos);
    const under: Vec3 = [0, PAD.surfaceY - 3, 0];
    expect(presentedPose(makeSettle(), qFromPYR(30, 0, 0), under, PAD.surfaceY).pos).toEqual(under);
  });

  it('rolls a car that lands on its roof back onto its wheels at the auto-flip rate, in about 0.4 s', () => {
    const { s } = dropOntoPad(qFromPYR(0, 0, 179));
    const flat: Quat = [s.rot[0], s.rot[1], s.rot[2], s.rot[3]];
    const settle = makeSettle();
    startSettle(settle, s);
    expect(Math.abs(settle.angle)).toBeGreaterThan(Math.PI * 0.95);
    let t = 0;
    while (Math.abs(settle.angle) > Math.PI / 2 && t < 2) { stepSettle(settle, 1 / 120); t += 1 / 120; }
    expect(t).toBeGreaterThan(0.15);
    expect(t).toBeLessThan(0.25);
    for (let i = 0; i < 120; i++) stepSettle(settle, 1 / 60);
    const pose = presentedPose(settle, flat, s.pos, PAD.surfaceY);
    expect(angleBetweenDeg(pose.quat, flat)).toBeLessThan(1);
    expect(Number.isFinite(pose.pos[1])).toBe(true);
  });
});
