/** The car that turns by itself behind the menu and the summary, flown by the guide from pose to pose. */
import { S } from '../state.ts';
import { recommend, actionToRaw, NEUTRAL_ACTION } from '../../core/guide.ts';
import { processInput } from '../../core/input.ts';
import { qFromPYR } from '../../core/math.ts';
import { DT, TICK_RATE, stepRotation } from '../../core/physics.ts';

export function updateShowcase(dt: number) {
  const sc = S.showcase;
  const steps = Math.min(4, Math.round(dt * TICK_RATE));
  for (let k = 0; k < steps; k++) {
    if (sc.tick % 12 === 0) {
      const r = recommend(sc.state, sc.target, { tuning: { sensitivity: 1, deadzone: 0.05, invertPitch: false }, rolls: { left: true, right: true, mod: false }, remainingTicks: null, prev: sc.act, fast: true });
      // Hold the action only as long as it was planned for: close to the pose the guide plans short taps, and a tap held for the whole 12 ticks spins the car past it and keeps it twitching.
      sc.act = r.action; sc.until = sc.tick + Math.min(12, r.segTicks);
      sc.settled = r.phase === 'hold' ? sc.settled + 1 : 0;
      if (sc.settled > 14) { // rest on the pose, then pick another one
        sc.seed = (sc.seed * 1664525 + 1013904223) >>> 0;
        const u = (n: number) => (((sc.seed >>> n) & 0xff) / 255) * 2 - 1;
        sc.target = qFromPYR(u(0) * 50, u(8) * 120, u(16) * 150);
        sc.settled = 0;
      }
    }
    const e = processInput(actionToRaw(sc.tick < sc.until ? sc.act : NEUTRAL_ACTION), { sensitivity: 1, deadzone: 0.05, invertPitch: false });
    stepRotation(sc.state, e.pitch * 0.55, e.yaw * 0.55, e.roll * 0.3, DT);
    sc.tick++;
  }
}
