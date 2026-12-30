import { describe, expect, it } from 'vitest';
import {
  FLIGHT,
  LANDING,
  SUSPENSION,
  makeSuspension,
  stepSuspension,
  type Suspension,
  type SuspensionInput,
} from '../src/core/rings/index.ts';

const REST: SuspensionInput = { forwardAccel: 0, rightAccel: 0, grounded: true, gaps: [0, 0, 0, 0] };
const AIR: SuspensionInput = { forwardAccel: 0, rightAccel: 0, grounded: false, gaps: [Infinity, Infinity, Infinity, Infinity] };

function run(s: Suspension, input: SuspensionInput, sec: number, fps = 60): Suspension {
  for (let i = 0; i < Math.round(sec * fps); i++) stepSuspension(s, input, 1 / fps);
  return s;
}

describe('rings suspension', () => {
  it('sits level with its wheels on the ground at rest', () => {
    const s = run(makeSuspension(), REST, 1);
    expect(s.pitch).toBe(0);
    expect(s.roll).toBe(0);
    expect(s.droop).toEqual([0, 0, 0, 0]);
  });

  it('hangs its wheels by the whole travel in the air, within 0.2 s and without bouncing', () => {
    const s = makeSuspension();
    run(s, AIR, 0.2);
    for (const d of s.droop) expect(d).toBeGreaterThan(0.9 * SUSPENSION.droop);
    for (let i = 0; i < 60; i++) {
      stepSuspension(s, AIR, 1 / 60);
      for (const d of s.droop) expect(d).toBeLessThanOrEqual(LANDING.maxTravel);
    }
    for (const d of s.droop) expect(d).toBeCloseTo(LANDING.maxTravel, 4);
  });

  it('leaves the wheels on the ground while it is within their travel', () => {
    const at = (g: number) => ({ ...AIR, gaps: [g, g, g, g] });
    const s = makeSuspension();
    stepSuspension(s, at(0.2), 1 / 60);
    expect(s.droop).toEqual([0.2, 0.2, 0.2, 0.2]);
    run(s, AIR, 1);
    stepSuspension(s, at(0.1), 1 / 60); // coming down: the tyres touch first
    expect(s.droop).toEqual([0.1, 0.1, 0.1, 0.1]);
    stepSuspension(s, REST, 1 / 60);
    expect(s.droop).toEqual([0, 0, 0, 0]);
  });

  it('gives each wheel its own gap on a tilted landing', () => {
    const s = run(makeSuspension(), AIR, 1);
    // Nose down with the front tyres touching: they take none of the travel, the rear ones reach.
    stepSuspension(s, { ...AIR, gaps: [0, -0.01, 0.3, 2] }, 1 / 60);
    expect(s.droop.slice(0, 3)).toEqual([0, -0.01, 0.3]); // a tyre under the face is pushed up
    expect(s.droop[3]).toBeCloseTo(SUSPENSION.droop, 4);
  });

  it('squats under acceleration, dives under braking and comes back level', () => {
    const s = run(makeSuspension(), { ...REST, forwardAccel: FLIGHT.throttleAccel }, 1);
    expect(s.pitch).toBeCloseTo(-FLIGHT.throttleAccel * SUSPENSION.pitchPerAccel, 4);
    expect(Math.abs(s.pitch)).toBeLessThan(SUSPENSION.maxPitch);
    run(s, REST, 1);
    expect(Math.abs(s.pitch)).toBeLessThan(1e-4);
    run(s, { ...REST, forwardAccel: -FLIGHT.brakeAccel }, 1);
    expect(s.pitch).toBeGreaterThan(0.01);
  });

  it('rolls to the outside of a turn, no further than the travel allows', () => {
    const right = run(makeSuspension(), { ...REST, rightAccel: 30 }, 1);
    expect(right.roll).toBeGreaterThan(0); // turning right, the top goes left
    const hard = makeSuspension();
    for (let i = 0; i < 60; i++) {
      stepSuspension(hard, { ...REST, rightAccel: -10000 }, 1 / 60);
      expect(Math.abs(hard.roll)).toBeLessThanOrEqual(SUSPENSION.maxRoll);
    }
    expect(hard.roll).toBeCloseTo(-SUSPENSION.maxRoll, 6);
  });

  it('does not lean in the air', () => {
    const s = run(makeSuspension(), { ...AIR, forwardAccel: 50, rightAccel: 50 }, 1);
    expect(s.pitch).toBe(0);
    expect(s.roll).toBe(0);
  });

  it('plays the same at 60 and 144 frames a second', () => {
    const input = { ...REST, forwardAccel: FLIGHT.throttleAccel, rightAccel: 40 };
    for (const sec of [1 / 12, 0.25, 0.5]) {
      const a = run(makeSuspension(), input, sec, 60), b = run(makeSuspension(), input, sec, 144);
      expect(a.pitch).toBeCloseTo(b.pitch, 3);
      expect(a.roll).toBeCloseTo(b.roll, 3);
      const c = run(makeSuspension(), AIR, sec, 60), d = run(makeSuspension(), AIR, sec, 144);
      expect(Math.abs(c.droop[0] - d.droop[0])).toBeLessThan(0.01);
    }
  });
});
