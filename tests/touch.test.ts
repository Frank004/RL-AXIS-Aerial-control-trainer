import { describe, expect, it } from 'vitest';
import { qBetween, qFromPYR, qRotate, angleBetweenDeg, type Quat, type Vec3 } from '../src/core/math.ts';
import { makeState, STATE_SIZE } from '../src/core/physics.ts';
import { DEFAULT_TUNING } from '../src/core/input.ts';
import { fmtPct } from '../src/app/i18n.ts';
import { thresholdDeg, LEVEL_CONFIG, Scorer } from '../src/core/scoring.ts';
import type { TouchPart } from '../src/core/rounds.ts';
import { Rng } from '../src/core/rng.ts';
import { simulateGuided } from '../src/core/guide.ts';
import { nextTouch, touchPose, PART_AXIS, TOUCH_PARTS, TOUCH_SECONDS, PART_ZONE, HITBOX, BALL_RADIUS, contactDistance } from '../src/core/touch.ts';
import { RoundSim, poseErrorDeg } from '../src/core/roundsim.ts';
import { qAxisAngle, qMul } from '../src/core/math.ts';

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vec3): Vec3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };

describe('pass mark', () => {
  it('90% is a pass and anything under it a miss, on every difficulty', () => {
    for (const l of ['easy', 'medium', 'hard'] as const) {
      const s = new Scorer(l);
      expect(s.apply(0, 18).hit).toBe(true); expect(s.apply(1, 18.01).hit).toBe(false);
    }
    expect(fmtPct(89.96, 0)).toBe('89'); expect(fmtPct(89.96, 1)).toBe('89.9'); expect(fmtPct(90, 0)).toBe('90');
  });
});

describe('ball touches', () => {
  it('qBetween carries one direction onto another, opposite ones included', () => {
    const pairs: [Vec3, Vec3][] = [[[0, 0, 1], [0, 1, 0]], [[1, 0, 0], unit([1, 2, -3])], [[0, 0, 1], [0, 0, -1]], [[1, 0, 0], [-1, 0, 0]], [[0, 1, 0], [0, 1, 0]]];
    for (const [a, b] of pairs) expect(dot(qRotate(qBetween(a, b), a), b)).toBeCloseTo(1, 9);
  });

  it('the pose puts the chosen part on the ball from any start, with or without twist', () => {
    const starts: Quat[] = [qFromPYR(0, 0, 0), qFromPYR(0, 0, 180), qFromPYR(60, -120, -45)];
    const dir = unit([0.4, 0.5, 0.7]);
    for (const s of starts) for (const part of ['nose', 'roof', 'reset', 'back', 'front', 'rear'] as const) for (const tw of [0, 70]) {
      expect(dot(qRotate(touchPose(s, part, dir, tw), PART_AXIS[part]), dir)).toBeCloseTo(1, 9);
    }
    // without twist it is the shortest way there
    const s = starts[2];
    expect(angleBetweenDeg(s, touchPose(s, 'nose', dir))).toBeCloseTo(Math.acos(dot(qRotate(s, PART_AXIS.nose), dir)) * 180 / Math.PI, 6);
  });

  it('the ball stops on the surface of the hitbox from any side', () => {
    for (const d of [...Object.values(PART_AXIS), unit([0.3, -0.5, 0.8]), unit([-1, 0.2, 0.1])]) {
      const t = contactDistance(d);
      const off = d.map((v, i) => v * t - Math.max(HITBOX.min[i], Math.min(HITBOX.max[i], v * t)));
      expect(Math.hypot(...off)).toBeCloseTo(BALL_RADIUS, 3);
    }
    // the game's own proportions: ball 182.5 across, hitbox 120.5 long, turning point low and behind the middle
    expect((2 * BALL_RADIUS) / (HITBOX.max[2] - HITBOX.min[2])).toBeCloseTo(182.5 / 120.507, 6);
    expect(HITBOX.max[2]).toBeGreaterThan(-HITBOX.min[2]); expect(HITBOX.min[1]).toBeGreaterThan(0);
  });

  it('a touch counts anywhere on that hitbox face, and tyres are the tyres', () => {
    const dir = unit([0.3, 0.4, 0.9]);
    const pitched = (target: Quat, deg: number) => qMul(target, qFromPYR(deg, 0, 0));
    for (const free of [true, false]) {
      const err = (part: TouchPart, deg: number) => { const target = touchPose(qFromPYR(0, 0, 0), part, dir); return poseErrorDeg({ target, ball: { part, dir, free } }, pitched(target, deg)); };
      for (const s of [1, -1]) {
        for (const part of ['nose', 'back', 'roof', 'reset'] as const) {
          const edge = PART_ZONE[part][0];
          expect(err(part, s * (edge - 0.5)), part).toBeLessThan(1e-3); expect(err(part, s * (edge + 15)), part).toBeCloseTo(15, 3);
        }
        expect(err('front', s * 24)).toBeCloseTo(9, 3);
      }
      // wheels count crooked: turned any way about the contact line, or leaning on one tyre
      for (const part of ['reset', 'front', 'rear'] as const) {
        const target = touchPose(qFromPYR(0, 0, 0), part, dir), ball = { part, dir, free };
        for (const tw of [-120, -50, 50, 180]) expect(poseErrorDeg({ target, ball }, qMul(qAxisAngle(dir, (tw * Math.PI) / 180), target)), part).toBeLessThan(1e-3);
        if (part !== 'reset') for (const s of [1, -1]) expect(poseErrorDeg({ target, ball }, qMul(target, qFromPYR(0, 0, s * 40))), part).toBeLessThan(12);
        expect(poseErrorDeg({ target, ball }, qMul(target, qFromPYR(0, 0, 180)))).toBeGreaterThan(30); // upside down is not on the wheels
      }
    }
    // each underside touch is a miss for the others, even at the hard tolerance
    const thr = thresholdDeg(LEVEL_CONFIG.hard.thresholdPct), parts = ['reset', 'front', 'rear'] as const;
    for (const a of parts) for (const b of parts) if (a !== b) {
      const q = touchPose(qFromPYR(0, 0, 0), a, dir);
      expect(poseErrorDeg({ target: q, ball: { part: b, dir, free: true } }, q), `${a} for ${b}`).toBeGreaterThan(thr);
    }
  });

  it('is the same sequence for the same seed', () => {
    const a = nextTouch(new Rng(7), 'medium', makeState(), 0), b = nextTouch(new Rng(7), 'medium', makeState(), 0);
    expect(a).toEqual(b);
  });

  it('without a ghost only the contact counts, at any timer length', () => {
    for (const speed of [0, ...TOUCH_SECONDS]) for (const level of ['easy', 'medium', 'hard'] as const) {
      const thr = thresholdDeg(LEVEL_CONFIG[level].thresholdPct);
      const rng = new Rng(31);
      let state = makeState();
      let fallbacks = 0;
      const N = 25;
      for (let i = 0; i < N; i++) {
        const w = nextTouch(rng, level, state, i, undefined, DEFAULT_TUNING, { free: true, seconds: speed });
        expect(w.ball!.free).toBe(true);
        expect(w.durationTicks).toBe(Math.round((speed || LEVEL_CONFIG[level].arrivalSec) * 120));
        // any turn about the contact line is still a perfect touch; the start pose is not one
        const twisted = qMul(qAxisAngle(w.ball!.dir, 1.3), w.target);
        expect(poseErrorDeg(w, twisted)).toBeLessThan(1e-4);
        expect(angleBetweenDeg(twisted, w.target)).toBeGreaterThan(60);
        expect(poseErrorDeg(w, w.start)).toBeGreaterThan(thr);
        const sim = new RoundSim(w, DEFAULT_TUNING);
        const run = simulateGuided(sim.state, w.target, w.durationTicks, { tuning: DEFAULT_TUNING, rolls: { left: true, right: true, mod: true }, clocked: true });
        if (w.separationDeg === 50) fallbacks++; else expect(run.finalErrDeg, `${level} x${speed} wave ${i}`).toBeLessThan(thr);
        state = run.states.slice(run.ticks * STATE_SIZE, (run.ticks + 1) * STATE_SIZE);
      }
      console.log(`touch free ${level} ${speed || 'auto'} s:${fallbacks}/${N} fallbacks`);
      expect(fallbacks).toBeLessThanOrEqual(N * 0.15);
    }
  }, 120000);

  it('a long chain stays reachable, touching, and in front of the camera', () => {
    const SETS = [{ left: true, right: true, mod: true }, { left: false, right: true, mod: false }, { left: false, right: false, mod: true }, { left: false, right: false, mod: false }];
    for (const level of ['easy', 'medium', 'hard'] as const) for (const rolls of SETS) {
      const thr = thresholdDeg(LEVEL_CONFIG[level].thresholdPct);
      const rng = new Rng(4242);
      let state = makeState();
      let fallbacks = 0, worstMs = 0;
      const N = 70;
      for (let i = 0; i < N; i++) {
        const t0 = performance.now();
        const w = nextTouch(rng, level, state, i, rolls);
        worstMs = Math.max(worstMs, performance.now() - t0);
        const ball = w.ball!;
        expect(TOUCH_PARTS[level]).toContain(ball.part);
        expect(dot(qRotate(w.target, PART_AXIS[ball.part]), ball.dir)).toBeCloseTo(1, 6);
        expect(w.separationDeg).toBeGreaterThan(thr); // holding still never scores
        if (w.separationDeg === 50) fallbacks++; else expect(ball.dir[2]).toBeGreaterThan(0);
        const run = simulateGuided(makeState(w.start, w.startW), w.target, w.durationTicks, { tuning: DEFAULT_TUNING, rolls, clocked: true });
        if (w.separationDeg !== 50) expect(run.finalErrDeg, `${level} ${JSON.stringify(rolls)} wave ${i}`).toBeLessThan(thr);
        state = run.states.slice(run.ticks * STATE_SIZE, (run.ticks + 1) * STATE_SIZE);
      }
      console.log(`touch ${level} ${Object.entries(rolls).filter(([, v]) => v).map(([k]) => k).join('+') || 'stick only'}: ${fallbacks}/${N} fallbacks, worst generation ${worstMs.toFixed(1)} ms`);
      expect(fallbacks).toBeLessThanOrEqual(N * 0.1);
      expect(worstMs).toBeLessThan(350);
    }
  }, 120000);
});
