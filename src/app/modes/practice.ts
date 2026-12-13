/** Free practice: the car turns with no clock, against a target the player edits; plus the demonstration and the diagnostics recording. */
import { controller } from '../controller.ts';
import { resetGuide, guideRolls, practicePct, updateGuide } from '../hints.ts';
import { setScreen } from '../nav/screens.ts';
import { S } from '../state.ts';
import { store } from '../store.ts';
import { drawPad } from '../ui/hud.ts';
import { estimate, drawPractice } from '../ui/practice-panel.ts';
import { makeBoost, stepBoost } from '../../core/boost.ts';
import { simulateGuided, estimateTicksToReach } from '../../core/guide.ts';
import { processInput } from '../../core/input.ts';
import { angleBetweenDeg, qFromPYR } from '../../core/math.ts';
import { DT, SIM_VERSION, TICK_RATE, makeState, stepRotation, stateQuat } from '../../core/physics.ts';
import { hintLimits } from '../../core/scoring.ts';

export function startPractice() {
  S.round = null; S.match = null;
  S.prac.state = makeState(); S.prac.prev = makeState(); S.prac.acc = 0; S.prac.tick = 0; S.prac.demo = null; S.prac.boost = makeBoost(); S.prac.boosting = false;
  resetGuide();
  setScreen('practice');
  estimate();
}

export function setTarget(pyr: [number, number, number]) {
  S.prac.pyr = pyr; S.prac.target = qFromPYR(...pyr);
  resetGuide(); S.prac.demo = null;
  estimate();
}

export function startDemo() {
  const snap = makeState(stateQuat(S.prac.state), [S.prac.state[4], S.prac.state[5], S.prac.state[6]]);
  const o = { tuning: store.profile.tuning, rolls: guideRolls() };
  const ticks = Math.min(720, estimateTicksToReach(snap, S.prac.target, 3, o) + 90);
  S.prac.demo = { run: simulateGuided(snap, S.prac.target, ticks, { ...o, clocked: false, ...hintLimits(practicePct()) }), t: 0 };
}

export function updatePractice(dt: number) {
  S.prac.acc += dt;
  const tuning = store.profile.tuning;
  S.eff = processInput(S.raw, tuning);
  while (S.prac.acc >= DT) {
    S.prac.prev.set(S.prac.state);
    S.prac.boosting = stepBoost(S.prac.boost, S.raw.boost, DT); // shown as a flame; as in Rocket League it does not turn the car
    stepRotation(S.prac.state, S.eff.pitch, S.eff.yaw, S.eff.roll, DT);
    S.prac.tick++; S.prac.acc -= DT;
    if (S.prac.cal && S.prac.cal.samples.length < TICK_RATE * 120) {
      S.prac.cal.samples.push({
        t: +(S.prac.tick * DT).toFixed(5), rawStick: [controller.diag.rawX, controller.diag.rawY], effStick: [S.eff.ex, S.eff.ey],
        rollLeft: S.raw.rollLeft, rollRight: S.raw.rollRight, airRoll: S.raw.airRoll, boost: S.prac.boosting, controls: [S.eff.pitch, S.eff.yaw, S.eff.roll],
        angVel: [S.prac.state[4], S.prac.state[5], S.prac.state[6]], quat: Array.from(S.prac.state.slice(0, 4)), errorDeg: angleBetweenDeg(stateQuat(S.prac.state), S.prac.target),
      });
    }
  }
  updateGuide(S.prac.tick, S.prac.state, S.prac.target, null, S.prac.guideOn ? 'learn' : 'off', practicePct());
  const d = S.prac.demo;
  let ended = false;
  if (d) {
    d.t += dt * TICK_RATE * S.prac.demoSpeed;
    if (d.t >= d.run.ticks + TICK_RATE * S.prac.demoSpeed) { S.prac.demo = null; ended = true; }
  }
  drawPractice(d, ended);
  drawPad(false);
}

export function exportCalibration() {
  const c = S.prac.cal!;
  S.prac.cal = null;
  const data = { kind: 'axis-calibration', started: c.started, simVersion: SIM_VERSION, tickRate: TICK_RATE, device: controller.deviceName() || 'keyboard', profile: store.profile, samples: c.samples };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `axis-calibration-${c.started.replace(/[:.]/g, '-')}.json`;
  a.click();
  // The download has started by then; if the app stops first, the address is released at once.
  let live = true;
  const revoke = () => { if (live) { live = false; URL.revokeObjectURL(a.href); } };
  S.scope.timeout(revoke, 2000);
  S.scope.onDispose(revoke);
}
