import { describe, expect, it } from 'vitest';
import { FREE_LOOK, blendCamera, freeLookAxis, ringCamOn, stepCamBlend, stepFreeLook, CEILING_CAM, ceilingDrop, FACE_CAM, facePivotUp, facePitchWanted, RING_NUDGE, ringNudgeWanted, turnSight } from '../src/core/rings/camera.ts';
import { DEFAULT_TUNING, NEUTRAL_RAW, processInput, steerValue } from '../src/core/input.ts';
import { decodePrefs, decodeProfile, defaultCamPrefs, defaultPrefs, defaultProfile, isDefaultCam } from '../src/app/store-decode.ts';

describe('camera settings in storage', () => {
  it('keeps a valid value and gives a bad one its default, field by field', () => {
    const d = defaultPrefs();
    expect(decodePrefs({ camSwivel: 10, camTransition: 2, camInvertSwivel: true, ringCamMode: 'hold' })).toMatchObject({ camSwivel: 10, camTransition: 2, camInvertSwivel: true, ringCamMode: 'hold' });
    for (const bad of [{ camSwivel: 0.9 }, { camSwivel: 11 }, { camTransition: 0.5 }, { camTransition: 2.1 }, { camInvertSwivel: 1 }, { ringCamMode: 'press' }]) {
      expect(decodePrefs(bad)).toEqual(d);
    }
    expect(d).toMatchObject({ camSwivel: 2.5, camTransition: 1, camInvertSwivel: false, ringCamMode: 'toggle' });
  });

  it('decodes steering sensitivity and free look deadzone, and fills them into an older profile', () => {
    expect(decodeProfile({ version: defaultProfile().version, steeringSensitivity: 1.5, freeLookDeadzone: 0 })).toMatchObject({ steeringSensitivity: 1.5, freeLookDeadzone: 0 });
    for (const v of [0.4, 5.1, '2', NaN, null]) expect(decodeProfile({ steeringSensitivity: v }).steeringSensitivity).toBe(1);
    for (const v of [-0.1, 0.6, '0.2', NaN, null]) expect(decodeProfile({ freeLookDeadzone: v }).freeLookDeadzone).toBe(0.1);
    expect(decodeProfile({ version: defaultProfile().version, dodgeDeadzone: 0.3 })).toMatchObject({ dodgeDeadzone: 0.3, steeringSensitivity: 1, freeLookDeadzone: 0.1 });
  });

  it('reads as the Default preset only with every camera setting at its factory value', () => {
    expect(isDefaultCam(defaultPrefs())).toBe(true);
    for (const change of [{ camFov: 110 }, { camTransition: 1.2 }, { camInvertSwivel: true }, { ringCamMode: 'hold' as const }]) {
      const p = { ...defaultPrefs(), ...change };
      expect(isDefaultCam(p)).toBe(false);
      expect(isDefaultCam(Object.assign(p, defaultCamPrefs()))).toBe(true);
    }
  });
});

describe('steering and aerial sensitivity', () => {
  it('shape their own values only', () => {
    const raw = { ...NEUTRAL_RAW, sx: 0.4 };
    expect(steerValue(raw.sx, 0, 2)).toBeCloseTo(0.8);
    expect(processInput(raw, { ...DEFAULT_TUNING, deadzone: 0 }).yaw).toBeCloseTo(0.4);
    expect(steerValue(raw.sx, 0, 1)).toBeCloseTo(0.4);
    expect(steerValue(-0.9, 0, 5)).toBe(-1);
    expect(steerValue(0.04, 0.05, 5)).toBe(0);
  });
});

describe('ring camera mode', () => {
  it('toggle follows the stored choice, hold follows the button (or the latched on-screen one)', () => {
    expect(ringCamOn('toggle', true, false, false)).toBe(true);
    expect(ringCamOn('toggle', false, true, true)).toBe(false);
    expect(ringCamOn('hold', true, false, false)).toBe(false);
    expect(ringCamOn('hold', false, true, false)).toBe(true);
    expect(ringCamOn('hold', false, false, true)).toBe(true);
  });
});

describe('free look', () => {
  const rest = { yaw: 0, pitch: 0 };
  it('swings at the swivel speed to the angle the stick picks, and back when let go', () => {
    const one = stepFreeLook(rest, 1, 0, 2.5, false, 0.1);
    expect(one.yaw).toBeCloseTo(2.5 * FREE_LOOK.degPerSwivel * 0.1);
    expect(stepFreeLook(rest, 1, 0, 10, false, 0.1).yaw).toBeCloseTo(one.yaw * 4);
    let look = rest;
    for (let i = 0; i < 100; i++) look = stepFreeLook(look, 1, 0, 2.5, false, 0.1);
    expect(look.yaw).toBe(FREE_LOOK.yawMax);
    expect(stepFreeLook(look, 0, 0, 2.5, false, 0.1).yaw).toBeCloseTo(180 - one.yaw);
    for (let i = 0; i < 100; i++) look = stepFreeLook(look, 0, 0, 2.5, false, 0.1);
    expect(look).toEqual(rest);
  });
  it('limits the pitch both ways, and invert flips the vertical only', () => {
    expect(stepFreeLook(rest, 0, 1, 10, false, 1).pitch).toBe(FREE_LOOK.pitchMin);
    expect(stepFreeLook(rest, 0, -1, 10, false, 1).pitch).toBe(FREE_LOOK.pitchMax);
    expect(stepFreeLook(rest, 1, 1, 10, true, 1)).toEqual({ yaw: 180, pitch: FREE_LOOK.pitchMax });
  });
});

describe('the free look stick', () => {
  it('is the one that does not fly the car', () => {
    expect(freeLookAxis(0, 1)).toBe(2);
    expect(freeLookAxis(2, 3)).toBe(0);
    expect(freeLookAxis(0, 3)).toBeNull();
    expect(freeLookAxis(4, 5)).toBe(2);
  });
});

describe('the move between the two cameras', () => {
  it('takes the base time divided by the transition speed', () => {
    expect(stepCamBlend(0, true, 0.6, 1, 0.3)).toBeCloseTo(0.5);
    expect(stepCamBlend(0, true, 0.6, 2, 0.3)).toBe(1);
    expect(stepCamBlend(1, false, 0.6, 1, 0.15)).toBeCloseTo(0.75);
  });

  const car = [0, 0, 0] as const;
  const behind = { pos: [0, 3, -10], look: [0, 3, 0] } as const;
  const front = { pos: [0, 3, 10], look: [0, 3, 0] } as const;
  it('ends on each camera', () => {
    for (const [t, cam] of [[0, behind], [1, front]] as const) {
      const m = blendCamera(car, behind, front, t, { orbit: 0, look: 0 });
      m.pos.forEach((v, i) => expect(v).toBeCloseTo(cam.pos[i]));
      expect(m.dir[2]).toBeCloseTo(t ? -1 : 1);
    }
  });
  it('swings round the car between opposite cameras, never through it', () => {
    let turn = { orbit: 0, look: 0 };
    for (let t = 0.05; t < 1; t += 0.05) {
      const m = blendCamera(car, behind, front, t, turn);
      turn = m.turn;
      expect(Math.hypot(m.pos[0], m.pos[2])).toBeCloseTo(10);
      expect(Math.hypot(...m.dir)).toBeCloseTo(1);
    }
  });
  it('keeps turning the same way when the target crosses straight behind', () => {
    const side = (x: number) => ({ pos: [x, 3, 10], look: [0, 3, 0] }) as const;
    const first = blendCamera(car, behind, side(0.1), 0.5, { orbit: 0, look: 0 });
    const next = blendCamera(car, behind, side(-0.1), 0.5, first.turn);
    next.pos.forEach((v, i) => expect(v).toBeCloseTo(first.pos[i], 0));
  });
});

describe('ring camera pull', () => {
  it('turns only a little toward a ring off to the side, and never past its cap', () => {
    const near = ringNudgeWanted([0, 0, 1], [Math.sin(0.2), 0, Math.cos(0.2)]);
    expect(near.yaw).toBeGreaterThan(0);
    expect(near.yaw).toBeLessThan(0.2 * (180 / Math.PI) * 0.5);
    const far = ringNudgeWanted([0, 0, 1], [1, 0, 0.6]);
    expect(far.yaw).toBeLessThanOrEqual(RING_NUDGE.maxYaw);
    const up = ringNudgeWanted([0, 0, 1], [0, 5, 1]);
    expect(up.pitch).toBeGreaterThan(0);
    expect(up.pitch).toBeLessThanOrEqual(RING_NUDGE.maxPitch);
  });
  it('is not pulled by a ring behind the view', () => {
    const back = ringNudgeWanted([0, 0, 1], [0.3, 0, -1]);
    expect(back.yaw).toBeCloseTo(0, 6);
    expect(back.pitch).toBeCloseTo(0, 6);
  });
  it('turns a line of sight toward the side it is asked to', () => {
    const s = turnSight([0, 0, 1], 10, 5);
    expect(s[0]).toBeGreaterThan(0);
    expect(s[1]).toBeGreaterThan(0);
    expect(Math.hypot(s[0], s[1], s[2])).toBeCloseTo(1, 6);
  });
});

describe('camera on a wall or ceiling', () => {
  it('hangs straight over the car on a pad and in the air', () => {
    expect(facePivotUp(null)).toEqual([0, 1, 0]);
    expect(facePivotUp([0, 1, 0])).toEqual([0, 1, 0]);
    expect(facePitchWanted(null, [0, 1, 0])).toBe(0);
  });
  it('leans off a wall toward open space and keeps some height', () => {
    const up = facePivotUp([-1, 0, 0]);
    expect(up[0]).toBeLessThan(-0.5);
    expect(up[1]).toBeGreaterThan(0.3);
  });
  it('hangs below the car under a ceiling', () => {
    expect(facePivotUp([0, -1, 0])[1]).toBeLessThan(0);
  });
  it('tilts with the nose up a wall, no further than its limit', () => {
    expect(facePitchWanted([-1, 0, 0], [0, 1, 0])).toBe(FACE_CAM.maxPitch);
    expect(facePitchWanted([-1, 0, 0], [0, -1, 0])).toBe(-FACE_CAM.maxPitch);
    expect(facePitchWanted([-1, 0, 0], [0, 0, 1])).toBeCloseTo(0, 6);
  });
});

describe('camera under a ceiling', () => {
  it('stays where it is with nothing overhead, or with a slab well above it', () => {
    expect(ceilingDrop(20, [])).toBe(0);
    expect(ceilingDrop(20, [40])).toBe(0);
  });
  it('comes down to sit under the lowest slab, by no more than its limit', () => {
    expect(ceilingDrop(20, [21, 30])).toBeCloseTo(20 - (21 - CEILING_CAM.clearance), 6);
    expect(ceilingDrop(40, [10])).toBe(CEILING_CAM.maxDrop);
  });
});
