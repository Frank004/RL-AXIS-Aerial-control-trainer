import { describe, it, expect } from 'vitest';
import { qFromPYR, qRotate, angleBetweenDeg, qMul, type Quat, pyrFromQ } from '../src/core/math.ts';
import { makeState, stepRotation, DT, MAX_ANG_SPEED, stateQuat, angSpeed, STATE_SIZE } from '../src/core/physics.ts';
import { processInput, DEFAULT_TUNING, applyDeadzone, NEUTRAL_RAW, type RawInput } from '../src/core/input.ts';
import { Scorer, matchPercent, thresholdDeg, LEVEL_CONFIG, hintLimits } from '../src/core/scoring.ts';
import { generateSession, nextWave } from '../src/core/rounds.ts';
import { Rng } from '../src/core/rng.ts';
import { RoundSim } from '../src/core/roundsim.ts';
import { recommend, simulateGuided, actionToRaw, NEUTRAL_ACTION } from '../src/core/guide.ts';

const run = (q: Quat, p: number, y: number, r: number, ticks: number) => {
  const s = makeState(q);
  for (let i = 0; i < ticks; i++) stepRotation(s, p, y, r, DT);
  return s;
};
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const STARTS: Quat[] = [qFromPYR(0, 0, 0), qFromPYR(0, 0, 180), qFromPYR(0, 90, 90), qFromPYR(60, -120, -45)];

describe('milestone 1: simulation', () => {
  it('axes turn the expected way from four starting orientations', () => {
    for (const q of STARTS) {
      const nose = qRotate(q, [0, 0, 1]), roof = qRotate(q, [0, 1, 0]), right = qRotate(q, [-1, 0, 0]);
      const sp = stateQuat(run(q, 1, 0, 0, 20));
      expect(dot(qRotate(sp, [0, 0, 1]), roof)).toBeGreaterThan(0.01); // pitch+ : nose moves toward old roof
      const sy = stateQuat(run(q, 0, 1, 0, 20));
      expect(dot(qRotate(sy, [0, 0, 1]), right)).toBeGreaterThan(0.01); // yaw+ : nose moves right
      const sr = stateQuat(run(q, 0, 0, 1, 20));
      expect(dot(qRotate(sr, [0, 1, 0]), right)).toBeGreaterThan(0.01); // roll+ : roof tips right
      const sn = stateQuat(run(q, -1, 0, 0, 20));
      expect(dot(qRotate(sn, [0, 0, 1]), roof)).toBeLessThan(-0.01);
    }
  });
  it('directional roll combines with both stick axes', () => {
    const e = processInput({ sx: 0.8, sy: 0.6, rollLeft: 1, rollRight: 0, airRoll: false, boost: false }, DEFAULT_TUNING);
    expect(e.roll).toBe(-1); expect(e.yaw).toBeGreaterThan(0.7); expect(e.pitch).toBeLessThan(-0.5);
    const s = run([0, 0, 0, 1], e.pitch, e.yaw, e.roll, 30);
    expect(Math.abs(s[4])).toBeGreaterThan(0.1); expect(Math.abs(s[5])).toBeGreaterThan(0.1); expect(Math.abs(s[6])).toBeGreaterThan(0.1);
  });
  it('input precedence, modifier, deadzone, sensitivity, inversion', () => {
    const both = processInput({ sx: 0.5, sy: 0, rollLeft: 1, rollRight: 1, airRoll: true, boost: false }, DEFAULT_TUNING);
    expect(both.roll).toBe(0); expect(both.yaw).toBeGreaterThan(0.4); // directional wins, yaw kept
    const mod = processInput({ sx: 1, sy: 1, rollLeft: 0, rollRight: 0, airRoll: true, boost: false }, DEFAULT_TUNING);
    expect(mod.roll).toBe(1); expect(mod.yaw).toBe(0); expect(mod.pitch).toBe(-1);
    expect(applyDeadzone(0.04, 0.05)).toBe(0);
    expect(applyDeadzone(1, 0.05)).toBe(1);
    expect(applyDeadzone(0.525, 0.05)).toBeCloseTo(0.5, 6);
    expect(processInput({ ...NEUTRAL_RAW, sx: 0.5 }, { ...DEFAULT_TUNING, sensitivity: 3 }).yaw).toBe(1);
    expect(processInput({ ...NEUTRAL_RAW, sy: 1 }, { ...DEFAULT_TUNING, invertPitch: true }).pitch).toBe(1);
    // Trigger pressure scales directional roll; full travel gives full roll.
    const half = processInput({ ...NEUTRAL_RAW, rollRight: 0.525 }, DEFAULT_TUNING);
    expect(half.roll).toBeCloseTo(0.5, 6);
    expect(processInput({ ...NEUTRAL_RAW, rollLeft: 1 }, DEFAULT_TUNING).roll).toBe(-1);
    expect(processInput({ ...NEUTRAL_RAW, rollLeft: 0.03 }, DEFAULT_TUNING).roll).toBe(0); // resting trigger
    expect(processInput({ ...NEUTRAL_RAW, sx: 1, rollLeft: 1, rollRight: 0.525 }, DEFAULT_TUNING).roll).toBeCloseTo(-0.5, 6);
  });
  it('angular speed limit applies to the whole vector; release damps', () => {
    const s = run([0, 0, 0, 1], 1, 1, 1, 240);
    expect(angSpeed(s)).toBeLessThanOrEqual(MAX_ANG_SPEED + 1e-9);
    expect(angSpeed(s)).toBeGreaterThan(MAX_ANG_SPEED - 1e-6);
    for (let i = 0; i < 240; i++) stepRotation(s, 0, 0, 0, DT);
    expect(angSpeed(s)).toBeLessThan(0.2);
  });
  it('pitch reaches the cap in about 0.44 s (130 * torque scale = 12.46 rad/s^2)', () => {
    const s = makeState();
    let t = 0;
    while (angSpeed(s) < MAX_ANG_SPEED - 1e-6 && t < 500) { stepRotation(s, 1, 0, 0, DT); t++; }
    expect(t * DT).toBeGreaterThan(0.42); expect(t * DT).toBeLessThan(0.46);
  });
  it('pyr round trip', () => {
    const p = pyrFromQ(qFromPYR(30, -50, 120));
    expect(p.pitch).toBeCloseTo(30, 4); expect(p.yaw).toBeCloseTo(-50, 4); expect(p.roll).toBeCloseTo(120, 4);
  });
});

describe('milestone 2: rounds and scoring', () => {
  it('fixtures 0, 90, 180 degrees and q == -q', () => {
    const a = qFromPYR(20, 30, 40);
    expect(angleBetweenDeg(a, a)).toBeCloseTo(0, 5);
    expect(angleBetweenDeg(a, qMul(a, qFromPYR(0, 90, 0)))).toBeCloseTo(90, 5);
    expect(angleBetweenDeg(a, qMul(a, qFromPYR(0, 0, 180)))).toBeCloseTo(180, 5);
    const b = qMul(a, qFromPYR(10, 0, 33));
    const nb: Quat = [-b[0], -b[1], -b[2], -b[3]];
    expect(angleBetweenDeg(a, nb)).toBeCloseTo(angleBetweenDeg(a, b), 9);
    expect(matchPercent(0)).toBe(100); expect(matchPercent(90)).toBe(50); expect(matchPercent(180)).toBe(0);
  });
  it('threshold: pass exactly at, fail just below', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const pct = LEVEL_CONFIG[level].thresholdPct;
      const deg = thresholdDeg(pct);
      // exact threshold percentage counts as a hit
      const sc = new Scorer(level);
      const exactErr = 180 * (1 - pct / 100);
      expect(matchPercent(exactErr)).toBeGreaterThanOrEqual(pct - 1e-12);
      expect(sc.apply(0, deg - 1e-9).hit).toBe(true);
      expect(sc.apply(1, deg + 1e-6).hit).toBe(false);
    }
    expect(thresholdDeg(90)).toBeCloseTo(18); expect(thresholdDeg(94)).toBeCloseTo(10.8); expect(thresholdDeg(96)).toBeCloseTo(7.2);
  });
  it('points, multiplier, streak bonus, miss resets, applied once', () => {
    const sc = new Scorer('medium');
    const r1 = sc.apply(0, 1.8); // 99%
    expect(r1.points).toBe(Math.round(99 * 1.25)); expect(r1.bonus).toBe(0);
    sc.apply(1, 1.8);
    const r3 = sc.apply(2, 1.8);
    expect(r3.bonus).toBe(50); expect(r3.streak).toBe(3);
    const before = sc.score;
    const again = sc.apply(2, 100); // duplicate: ignored
    expect(again).toBe(r3); expect(sc.score).toBe(before); expect(sc.results.length).toBe(3);
    const miss = sc.apply(3, 60);
    expect(miss.points).toBe(0); expect(miss.streak).toBe(0); expect(sc.score).toBe(before);
    sc.apply(4, 0); sc.apply(5, 0);
    expect(sc.apply(6, 0).bonus).toBe(50);
    expect(sc.bestStreak).toBe(3);
    const sum = sc.summary();
    expect(sum.hits).toBe(6); expect(sum.rounds).toBe(7);
  });
  it('undo removes only the latest round so it can be scored again', () => {
    const sc = new Scorer('medium');
    sc.apply(0, 1.8);
    sc.apply(1, 1.8);
    const before = sc.score;
    const third = sc.apply(2, 1.8);
    expect(third.bonus).toBe(50); expect(third.streak).toBe(3);
    expect(sc.undo(2)).toBe(true);
    expect(sc.score).toBe(before); expect(sc.streak).toBe(2); expect(sc.results.length).toBe(2); expect(sc.bestStreak).toBe(2);
    expect(sc.undo(2)).toBe(false); // already gone; an earlier round is not undone out of order
    const miss = sc.apply(1, 60);
    expect(miss).toBe(sc.results[1]); expect(sc.score).toBe(before); // round 1 was already scored
    const again = sc.apply(2, 60);
    expect(again.hit).toBe(false); expect(again.streak).toBe(0); expect(sc.score).toBe(before);
    expect(sc.undo(2)).toBe(true);
    expect(sc.streak).toBe(2); expect(sc.bestStreak).toBe(2);
  });
  it('same seed, level and version give the same session', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const a = generateSession(12345, level), b = generateSession(12345, level), c = generateSession(999, level);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
      expect(a.rounds.length).toBe(10);
      const thr = thresholdDeg(LEVEL_CONFIG[level].thresholdPct);
      for (let i = 0; i < a.rounds.length; i++) {
        expect(a.rounds[i].separationDeg).toBeGreaterThan(thr); // doing nothing never passes
        if (i) expect(angleBetweenDeg(a.rounds[i].target, a.rounds[i - 1].target)).toBeGreaterThanOrEqual(20);
      }
    }
  });
  it('same replay gives the same result at 30, 60 and 120 FPS', () => {
    const spec = generateSession(42, 'hard').rounds[0];
    const input = (tick: number): RawInput => ({
      sx: Math.sin(tick * 0.05), sy: Math.cos(tick * 0.031), rollLeft: tick % 90 < 30 ? 1 : 0, rollRight: 0, airRoll: tick % 200 > 150, boost: false,
    });
    const results = [30, 60, 120, 144].map((fps) => {
      const sim = new RoundSim(spec, DEFAULT_TUNING);
      let guard = 0;
      while (!sim.done && guard++ < 100000) sim.advance(1 / fps, input);
      return { err: sim.finalErrorDeg, ticks: sim.tick, q: Array.from(sim.state) };
    });
    for (const r of results) {
      expect(r.ticks).toBe(spec.durationTicks);
      expect(r.err).toBe(results[0].err);
      expect(r.q).toEqual(results[0].q);
    }
  });
  it('recording restores the exact state at any tick and matches the scored result', () => {
    const spec = generateSession(7, 'medium').rounds[2];
    const sim = new RoundSim(spec, DEFAULT_TUNING);
    while (!sim.done) sim.stepTick({ sx: 0.7, sy: -0.4, rollLeft: 0, rollRight: sim.tick > 100 ? 1 : 0, airRoll: false, boost: false });
    expect(sim.rec.errorAt(sim.rec.length)).toBe(sim.finalErrorDeg);
    // re-simulate from a stored tick with the stored effective controls
    const from = 77;
    const s = sim.rec.stateAt(from);
    for (let t = from; t < sim.rec.length; t++) { const e = sim.rec.effAt(t); stepRotation(s, e.pitch, e.yaw, e.roll, DT); }
    const end = sim.rec.stateAt(sim.rec.length);
    for (let i = 0; i < STATE_SIZE; i++) expect(s[i]).toBeCloseTo(end[i], 5);
  });
});

describe('milestone 3: guide', () => {
  const ROLLS = { left: true, right: true, mod: true };
  const neutralErr = (start: Quat, target: Quat) => angleBetweenDeg(start, target);
  const cases: [string, Quat, Quat][] = [
    ['single axis pitch', qFromPYR(0, 0, 0), qFromPYR(60, 0, 0)],
    ['single axis yaw', qFromPYR(0, 0, 0), qFromPYR(0, -70, 0)],
    ['single axis roll', qFromPYR(0, 0, 0), qFromPYR(0, 0, 100)],
    ['diagonal', qFromPYR(0, 0, 0), qFromPYR(40, 40, 0)],
    ['tilted: pitch + roll', qFromPYR(0, 0, 90), qFromPYR(45, 0, 30)],
    ['inverted start', qFromPYR(0, 0, 180), qMul(qFromPYR(0, 0, 180), qFromPYR(45, 0, -60))],
    ['mirrored', qFromPYR(0, 0, -90), qFromPYR(45, 0, -30)],
    ['far, three axes', qFromPYR(20, 100, -150), qFromPYR(-30, -40, 60)],
  ];
  for (const [name, start, target] of cases) {
    for (const invert of [false, true]) {
      it(`${name}${invert ? ' (inverted pitch)' : ''}: following the guide beats neutral and converges`, () => {
        const tuning = { ...DEFAULT_TUNING, invertPitch: invert };
        const run = simulateGuided(makeState(start), target, 360, { tuning, rolls: ROLLS, clocked: false });
        expect(run.finalErrDeg).toBeLessThan(neutralErr(start, target));
        expect(run.finalErrDeg).toBeLessThan(4);
      });
    }
  }
  it('works with no roll buttons bound (stick only)', () => {
    const run = simulateGuided(makeState(), qFromPYR(40, 60, 0), 480, { tuning: DEFAULT_TUNING, rolls: { left: false, right: false, mod: false }, clocked: false });
    expect(run.finalErrDeg).toBeLessThan(6);
  });
  it('settles at the target instead of tapping roll back and forth', () => {
    // A 4-tick full-roll tap flips a small residual spin instead of killing it; the correction used to chatter until contact.
    for (const rolls of [ROLLS, { left: true, right: true, mod: false }, { left: false, right: false, mod: true }]) {
      for (const seed of [4, 5, 9]) {
        for (const rd of generateSession(seed, 'easy', 10, rolls).rounds) {
          const run = simulateGuided(makeState(rd.start), rd.target, rd.durationTicks, { tuning: DEFAULT_TUNING, rolls, clocked: true, ...hintLimits(rd.thresholdPct) });
          let settled = -1;
          for (let t = 0; t <= run.ticks && settled < 0; t++) if (angleBetweenDeg(stateQuat(run.states.subarray(t * STATE_SIZE, t * STATE_SIZE + 7)), rd.target) < 3) settled = t;
          let tail = 0;
          for (let t = Math.max(1, settled); t < run.ticks; t++) if (run.actions[t].roll !== run.actions[t - 1].roll) tail++;
          expect(tail, `seed ${seed} round ${rd.index} ${JSON.stringify(rolls)}`).toBeLessThanOrEqual(12);
        }
      }
    }
  });
  it('limited roll inputs: goes round through intermediate poses instead of stalling', () => {
    const NONE = { left: false, right: false, mod: false }, LEFT = { left: true, right: false, mod: false }, RIGHT = { left: false, right: true, mod: false };
    // Poses whose remaining error is roll: with the stick alone the error cannot drop until the car turns away first.
    for (const pyr of [[0, 0, 180], [0, 0, -90], [0, 0, 90], [40, 0, 60], [30, -50, 120], [0, 180, 0]] as [number, number, number][]) {
      for (const rolls of [NONE, LEFT, RIGHT]) {
        const run = simulateGuided(makeState(), qFromPYR(...pyr), 720, { tuning: DEFAULT_TUNING, rolls, clocked: true });
        expect(run.finalErrDeg, `${pyr} ${JSON.stringify(rolls)}`).toBeLessThan(9);
      }
    }
    // The first instruction is a real move, not "centre the stick".
    const r = recommend(makeState(), qFromPYR(0, 0, 180), { tuning: DEFAULT_TUNING, rolls: NONE, remainingTicks: null });
    expect(r.plan).not.toBeNull(); expect(r.action).not.toEqual(NEUTRAL_ACTION);
    // No manoeuvre is started when it cannot finish before contact.
    const late = recommend(makeState(), qFromPYR(0, 0, 180), { tuning: DEFAULT_TUNING, rolls: NONE, remainingTicks: 120 });
    expect(late.plan).toBeNull();
    // With roll both ways nothing changes: the direct search is used.
    expect(recommend(makeState(), qFromPYR(0, 0, 180), { tuning: DEFAULT_TUNING, rolls: ROLLS, remainingTicks: null }).plan).toBeNull();
  }, 60000);
  it('brakes when the car is already spinning through the target', () => {
    const target = qFromPYR(0, 0, 0);
    const s = makeState(qFromPYR(-10, 0, 0), [-5, 0, 0]); // pitching up fast through target (pitch+ is about -X)
    const r = recommend(s, target, { tuning: DEFAULT_TUNING, rolls: ROLLS, remainingTicks: null });
    expect(r.phase).toBe('brake');
    const e = processInput(actionToRaw(r.action), DEFAULT_TUNING);
    expect(e.pitch).toBeLessThan(0);
  });
  it('asks for centre + release when aligned and still', () => {
    const r = recommend(makeState(qFromPYR(1, 0, 0)), qFromPYR(0, 0, 0), { tuning: DEFAULT_TUNING, rolls: ROLLS, remainingTicks: null });
    expect(r.phase).toBe('hold'); expect(r.action).toEqual(NEUTRAL_ACTION);
  });
  it('re-plans after the user goes the wrong way', () => {
    const target = qFromPYR(0, 60, 0);
    const s = makeState();
    for (let i = 0; i < 40; i++) stepRotation(s, 0, -1, 0, DT); // wrong direction
    const before = angleBetweenDeg(stateQuat(s), target);
    const run = simulateGuided(s, target, 360, { tuning: DEFAULT_TUNING, rolls: ROLLS, clocked: false });
    expect(run.finalErrDeg).toBeLessThan(4); expect(before).toBeGreaterThan(60);
  });
  it('never suggests an air roll the player does not use', () => {
    const rng = new Rng(7);
    const ang = () => (rng.u32() / 0xffffffff) * 360 - 180;
    for (let m = 0; m < 8; m++) {
      const rolls = { left: !!(m & 1), right: !!(m & 2), mod: !!(m & 4) };
      for (let i = 0; i < 6; i++) {
        const run = simulateGuided(makeState(), qFromPYR(ang() / 2, ang(), ang()), 240, { tuning: DEFAULT_TUNING, rolls, clocked: i % 2 === 0, fast: true });
        const used = new Set(run.actions.map((a) => a.roll));
        for (const k of ['left', 'right', 'mod'] as const) if (!rolls[k]) expect(used.has(k), `${k} with ${JSON.stringify(rolls)}`).toBe(false);
      }
    }
  }, 60000);
  it('every air roll combination gets rounds its own hints can solve', () => {
    for (let m = 0; m < 8; m++) {
      const rolls = { left: !!(m & 1), right: !!(m & 2), mod: !!(m & 4) };
      for (const level of ['easy', 'medium', 'hard'] as const) {
        const sess = generateSession(4242, level, 6, rolls);
        const thr = thresholdDeg(LEVEL_CONFIG[level].thresholdPct);
        for (const rd of sess.rounds) {
          expect(rd.separationDeg).toBeGreaterThan(thr);
          const run = simulateGuided(makeState(rd.start), rd.target, rd.durationTicks, { tuning: DEFAULT_TUNING, rolls, clocked: true });
          expect(run.finalErrDeg, `${level} ${JSON.stringify(rolls)} round ${rd.index}`).toBeLessThan(thr);
        }
      }
    }
  }, 60000);
  it('endless run: each wave starts from the live state and stays solvable', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (const rolls of [{ left: true, right: true, mod: true }, { left: false, right: true, mod: false }]) {
        const rng = new Rng(99);
        let state = makeState();
        const thr = thresholdDeg(LEVEL_CONFIG[level].thresholdPct);
        let worstMs = 0;
        for (let i = 0; i < 8; i++) {
          const t0 = performance.now();
          const w = nextWave(rng, level, state, i, rolls);
          worstMs = Math.max(worstMs, performance.now() - t0);
          expect(w.separationDeg).toBeGreaterThan(thr);
          expect(Array.from(w.start)).toEqual([state[0], state[1], state[2], state[3]].map((v) => expect.closeTo(v, 9)));
          // spin from the previous wave carries over
          const sim = new RoundSim(w, DEFAULT_TUNING);
          expect(Array.from(sim.state.slice(4))).toEqual([state[4], state[5], state[6]]);
          const run = simulateGuided(sim.state, w.target, w.durationTicks, { tuning: DEFAULT_TUNING, rolls, clocked: true });
          expect(run.finalErrDeg, `${level} wave ${i}`).toBeLessThan(thr);
          state = run.states.slice(run.ticks * STATE_SIZE, (run.ticks + 1) * STATE_SIZE);
        }
        expect(worstMs).toBeLessThan(250); // generated on the fly at contact
        console.log(`endless ${level} worst wave generation ${worstMs.toFixed(1)} ms`);
      }
    }
  }, 60000);
  it('clocked: generated rounds are solvable inside the level time', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const sess = generateSession(2024, level);
      for (const rd of sess.rounds) {
        const run = simulateGuided(makeState(rd.start), rd.target, rd.durationTicks, { tuning: DEFAULT_TUNING, rolls: ROLLS, clocked: true });
        expect(run.finalErrDeg).toBeLessThan(thresholdDeg(rd.thresholdPct));
      }
    }
  });
  it('guide cost stays inside budget', () => {
    const s = makeState(qFromPYR(20, 100, -150));
    const target = qFromPYR(-30, -40, 60);
    recommend(s, target, { tuning: DEFAULT_TUNING, rolls: ROLLS, remainingTicks: null });
    const t0 = performance.now();
    const N = 50;
    for (let i = 0; i < N; i++) recommend(s, target, { tuning: DEFAULT_TUNING, rolls: ROLLS, remainingTicks: null });
    const ms = (performance.now() - t0) / N;
    console.log(`guide: ${ms.toFixed(2)} ms per call`);
    expect(ms).toBeLessThan(8);
  });
});

import { identify, bindingLabel } from '../src/app/controller.ts';
describe('controller identification', () => {
  it('recognises Xbox, PS4 and PS5 pads across browsers', () => {
    const cases: [string, string][] = [
      ['Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'xbox'],
      ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'xbox'],
      ['Xbox Wireless Controller Extended Gamepad', 'xbox'],
      ['Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)', 'ps4'],
      ['054c-05c4-Wireless Controller', 'ps4'],
      ['DUALSHOCK 4 Wireless Controller Extended Gamepad', 'ps4'],
      ['DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'ps5'],
      ['Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'ps5'],
      ['DualSense Wireless Controller Extended Gamepad', 'ps5'],
      ['Generic USB Joystick (Vendor: 0079 Product: 0006)', 'generic'],
    ];
    for (const [id, kind] of cases) expect(identify(id)).toBe(kind);
    expect(bindingLabel({ kind: 'button', index: 2 }, 'xbox')).toBe('X');
    expect(bindingLabel({ kind: 'button', index: 2 }, 'ps5')).toBe('□');
    expect(bindingLabel({ kind: 'button', index: 8 }, 'ps4')).toBe('Share');
    expect(bindingLabel({ kind: 'button', index: 8 }, 'ps5')).toBe('Create');
  });
});
