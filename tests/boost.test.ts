import { describe, it, expect } from 'vitest';
import { makeState, stepRotation, DT, MAX_ANG_SPEED, BOOST_ROTATION_GAIN, angSpeed } from '../src/core/physics.ts';
import { BOOST_MIN_TIME, makeBoost, stepBoost } from '../src/core/boost.ts';
import { RoundSim } from '../src/core/roundsim.ts';
import { generateSession } from '../src/core/rounds.ts';
import { DEFAULT_TUNING, NEUTRAL_RAW, isNeutral, type RawInput } from '../src/core/input.ts';
import { simulateGuided } from '../src/core/guide.ts';
import { qFromPYR } from '../src/core/math.ts';

const run = (p: number, y: number, r: number, ticks: number, boost: number) => {
  const s = makeState();
  for (let i = 0; i < ticks; i++) stepRotation(s, p, y, r, DT, boost);
  return s;
};

describe('boost: rotation gain (experiment, not RocketSim)', () => {
  it('boost 0 is bit-identical to the plain step', () => {
    const a = makeState(qFromPYR(20, -40, 70), [0.4, -0.2, 1.1]), b = makeState(qFromPYR(20, -40, 70), [0.4, -0.2, 1.1]);
    for (let i = 0; i < 240; i++) { stepRotation(a, 0.7, -0.3, 0.5, DT); stepRotation(b, 0.7, -0.3, 0.5, DT, 0); }
    expect(Array.from(b)).toEqual(Array.from(a));
  });
  it('boost speeds up every axis and lifts the cap by the gain', () => {
    for (const [p, y, r] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) {
      const plain = angSpeed(run(p, y, r, 20, 0)), boosted = angSpeed(run(p, y, r, 20, 1));
      expect(boosted).toBeGreaterThan(plain * 1.2);
      expect(boosted).toBeLessThanOrEqual(plain * BOOST_ROTATION_GAIN + 1e-9);
    }
    const capped = angSpeed(run(0, 0, 1, 600, 1));
    expect(capped).toBeGreaterThan(MAX_ANG_SPEED + 0.5);
    expect(capped).toBeLessThanOrEqual(MAX_ANG_SPEED * BOOST_ROTATION_GAIN + 1e-9);
    expect(angSpeed(run(0, 0, 1, 600, 0))).toBeLessThanOrEqual(MAX_ANG_SPEED + 1e-9);
  });
  it('half boost gives half the extra', () => {
    const half = angSpeed(run(0, 1, 0, 20, 0.5)), plain = angSpeed(run(0, 1, 0, 20, 0)), full = angSpeed(run(0, 1, 0, 20, 1));
    expect(half).toBeCloseTo((plain + full) / 2, 3);
  });
});

describe('boost: infinite, with the RocketSim minimum burn', () => {
  it('fires for as long as the button is held and never runs out', () => {
    const b = makeBoost();
    for (let i = 0; i < 60 * 120; i++) expect(stepBoost(b, true, DT)).toBe(true); // a full minute
    expect(b.boostingTime).toBeCloseTo(60, 3);
  });
  it('a tap burns for the minimum time, then stops', () => {
    const b = makeBoost();
    expect(stepBoost(b, true, DT)).toBe(true);
    let ticks = 1;
    while (stepBoost(b, false, DT)) ticks++;
    expect(ticks * DT).toBeGreaterThanOrEqual(BOOST_MIN_TIME - 1e-9);
    expect(ticks * DT).toBeLessThanOrEqual(BOOST_MIN_TIME + DT + 1e-9); // the tick that crosses the minimum still burns
    expect(stepBoost(b, false, DT)).toBe(false);
  });
});

describe('boost: round and guide', () => {
  const held: RawInput = { sx: 0, sy: 0.8, rollLeft: 0, rollRight: 0, airRoll: false, boost: true };
  it('a round with the option off ignores the button and records no boost', () => {
    const spec = generateSession(7, 'hard').rounds[0];
    const off = new RoundSim(spec, DEFAULT_TUNING), plain = new RoundSim(spec, DEFAULT_TUNING);
    while (!off.done) { off.stepTick(held); plain.stepTick({ ...held, boost: false }); }
    expect(Array.from(off.state)).toEqual(Array.from(plain.state));
    expect(off.rec.boostAt(10)).toBe(false);
    expect(off.boosting).toBe(false);
  });
  it('a round with the option on turns faster for the whole round and replays the boost', () => {
    const spec = generateSession(7, 'hard').rounds[0];
    const on = new RoundSim(spec, DEFAULT_TUNING, true), plain = new RoundSim(spec, DEFAULT_TUNING);
    for (let i = 0; i < 60; i++) { on.stepTick(held); plain.stepTick(held); }
    expect(angSpeed(on.state)).toBeGreaterThan(angSpeed(plain.state) * 1.2);
    expect(on.rec.boostAt(0)).toBe(true);
    expect(on.rec.rawAt(30).boost).toBe(true);
    // let go: the burn ends after the minimum time
    for (let i = 0; i < 30; i++) on.stepTick({ ...held, boost: false });
    expect(on.rec.boostAt(89)).toBe(false);
    expect(on.boosting).toBe(false);
    // hold it to the end: it still fires on the last tick
    while (!on.done) on.stepTick(held);
    expect(on.rec.boostAt(on.rec.length - 1)).toBe(true);
  });
  it('the guide reaches a pose sooner when it plans with boost', () => {
    const target = qFromPYR(0, 150, 0);
    const o = { tuning: DEFAULT_TUNING, rolls: { left: true, right: true, mod: true }, clocked: false, fast: true };
    const settle = (boost: number) => {
      const run = simulateGuided(makeState(), target, 360, { ...o, boost });
      for (let t = 0; t <= run.ticks; t++) {
        const b = t * 7;
        const d = Math.min(1, Math.abs(run.states[b] * target[0] + run.states[b + 1] * target[1] + run.states[b + 2] * target[2] + run.states[b + 3] * target[3]));
        if (2 * Math.acos(d) * (180 / Math.PI) < 3 && Math.hypot(run.states[b + 4], run.states[b + 5], run.states[b + 6]) < 1) return t;
      }
      return Infinity;
    };
    expect(settle(1)).toBeLessThan(settle(0));
  });
  it('a held boost button is not neutral', () => {
    expect(isNeutral(NEUTRAL_RAW)).toBe(true);
    expect(isNeutral({ ...NEUTRAL_RAW, boost: true })).toBe(false);
  });
});
