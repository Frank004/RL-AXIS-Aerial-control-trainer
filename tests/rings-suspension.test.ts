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

  it('separates the wheels on takeoff and retracts them back to rest in mid-air', () => {
    const s = makeSuspension();
    // Start resting on the deck so each wheel is in contact.
    stepSuspension(s, REST, 1 / 60);
    expect(s.droop).toEqual([0, 0, 0, 0]);
    // Lifting off: wheels stay on the deck while within travel ("se despegan").
    stepSuspension(s, { ...AIR, gaps: [0.22, 0.22, 0.22, 0.22] }, 1 / 60);
    for (const d of s.droop) expect(d).toBeCloseTo(0.22, 6);
    // Past travel: wheels separate completely and start springing back up in the air.
    stepSuspension(s, AIR, 1 / 60);
    for (const d of s.droop) {
      expect(d).toBeGreaterThan(0.5 * SUSPENSION.droop);
      expect(d).toBeLessThanOrEqual(LANDING.maxTravel);
    }
    // After ~0.4 s in the air they have returned to rest instead of hanging stretched out.
    run(s, AIR, 0.45);
    for (const d of s.droop) expect(Math.abs(d)).toBeLessThan(0.02);
  });

  it('tracks the ground smoothly while leaving it and compresses independently on touchdown', () => {
    const at = (g: number) => ({ ...AIR, gaps: [g, g, g, g] });
    const s = makeSuspension();
    stepSuspension(s, REST, 1 / 60);
    stepSuspension(s, at(0.2), 1 / 60);
    expect(s.droop).toEqual([0.2, 0.2, 0.2, 0.2]);
    // Clear the ground and let wheels retract in the air.
    run(s, AIR, 0.5);
    for (const d of s.droop) expect(Math.abs(d)).toBeLessThan(0.02);
    // Approaching from the air: wheels do not snap down before reaching the deck,
    // and compress upward once the deck pushes into them.
    stepSuspension(s, at(0.15), 1 / 60);
    for (const d of s.droop) expect(Math.abs(d)).toBeLessThan(0.02);
    stepSuspension(s, at(-0.12), 1 / 60);
    expect(s.droop).toEqual([-0.12, -0.12, -0.12, -0.12]);
    stepSuspension(s, REST, 1 / 60);
    expect(s.droop).toEqual([0, 0, 0, 0]);
  });

  it('reacts independently per wheel on an angled landing: only the touching side compresses', () => {
    const s = makeSuspension();
    stepSuspension(s, REST, 1 / 60);
    run(s, AIR, 0.5);
    // Tilted onto the right side (indices 1, 3): right wheels compress into their arches while left wheels (0, 2) stay at rest.
    stepSuspension(s, { ...AIR, gaps: [0.8, -0.2, 0.85, -0.18] }, 1 / 60);
    expect(Math.abs(s.droop[0])).toBeLessThan(0.02);
    expect(s.droop[1]).toBeCloseTo(-0.2, 6);
    expect(Math.abs(s.droop[2])).toBeLessThan(0.02);
    expect(s.droop[3]).toBeCloseTo(-0.18, 6);
    // If only a single front-left wheel hits a corner, only wheel 0 compresses.
    run(s, AIR, 0.5);
    stepSuspension(s, { ...AIR, gaps: [-0.25, 0.4, 0.6, 0.9] }, 1 / 60);
    expect(s.droop[0]).toBeCloseTo(-0.25, 6);
    expect(Math.abs(s.droop[1])).toBeLessThan(0.02);
    expect(Math.abs(s.droop[2])).toBeLessThan(0.02);
    expect(Math.abs(s.droop[3])).toBeLessThan(0.02);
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
