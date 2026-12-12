import { describe, it, expect } from 'vitest';
import { makeState, DT } from '../src/core/physics.ts';
import { BOOST_MIN_TIME, makeBoost, stepBoost } from '../src/core/boost.ts';
import { RoundSim } from '../src/core/roundsim.ts';
import { generateSession } from '../src/core/rounds.ts';
import { DEFAULT_TUNING, NEUTRAL_RAW, isNeutral, type RawInput } from '../src/core/input.ts';

describe('boost: as in Rocket League, it does not turn the car', () => {
  it('the step has no boost parameter and a boosted round matches an unboosted one exactly', () => {
    const spec = generateSession(11, 'hard').rounds[0];
    const held: RawInput = { sx: 0.6, sy: -0.5, rollLeft: 0, rollRight: 1, airRoll: false, boost: true };
    const on = new RoundSim(spec, DEFAULT_TUNING, true), off = new RoundSim(spec, DEFAULT_TUNING);
    while (!on.done) { on.stepTick(held); off.stepTick({ ...held, boost: false }); }
    expect(Array.from(on.state)).toEqual(Array.from(off.state));
    expect(on.finalErrorDeg).toBe(off.finalErrorDeg);
    expect(on.rec.boostAt(0)).toBe(true);
    expect(off.rec.boostAt(0)).toBe(false);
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

describe('boost: round, recording and input', () => {
  const held: RawInput = { sx: 0, sy: 0.8, rollLeft: 0, rollRight: 0, airRoll: false, boost: true };
  it('a round with the option off ignores the button and records no boost', () => {
    const spec = generateSession(7, 'hard').rounds[0];
    const off = new RoundSim(spec, DEFAULT_TUNING);
    while (!off.done) off.stepTick(held);
    expect(off.rec.boostAt(10)).toBe(false);
    expect(off.boosting).toBe(false);
  });
  it('a round with the option on records the boost and replays it, with the minimum burn after release', () => {
    const spec = generateSession(7, 'hard').rounds[0];
    const on = new RoundSim(spec, DEFAULT_TUNING, true);
    for (let i = 0; i < 60; i++) on.stepTick(held);
    expect(on.rec.boostAt(0)).toBe(true);
    expect(on.rec.rawAt(30).boost).toBe(true);
    for (let i = 0; i < 30; i++) on.stepTick({ ...held, boost: false });
    expect(on.rec.boostAt(60)).toBe(false); // held past the minimum, so release stops it at once
    expect(on.boosting).toBe(false);
    on.stepTick(held); // a one-tick tap at tick 90
    for (let i = 0; i < 30; i++) on.stepTick({ ...held, boost: false });
    expect(on.rec.boostAt(95)).toBe(true); // inside the 0.1 s minimum burn
    expect(on.rec.boostAt(110)).toBe(false);
    while (!on.done) on.stepTick(held);
    expect(on.rec.boostAt(on.rec.length - 1)).toBe(true);
  });
  it('a held boost button is not neutral', () => {
    expect(isNeutral(NEUTRAL_RAW)).toBe(true);
    expect(isNeutral({ ...NEUTRAL_RAW, boost: true })).toBe(false);
  });
});
