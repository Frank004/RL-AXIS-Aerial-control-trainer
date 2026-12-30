/**
 * Development only: a readout of what the car is doing, and a recording of the run sent to a
 * local listener, switched on with `?telemetry` in the address. Loaded only by the dev server.
 */
import { forwardSpeed, sideSpeed, type RingsSim } from '../../core/rings/index.ts';
import { RL_SCALE } from '../../core/rings/index.ts';

export interface TelemetryInput { gas: number; brake: number; steer: number; jump: boolean; boost: number; handbrake: number }

const SINK = 'http://127.0.0.1:5197/';
const r1 = (v: number): number => Math.round(v * 10) / 10;

export function makeTelemetry(): (sim: RingsSim, input: TelemetryInput) => void {
  const box = document.createElement('pre');
  Object.assign(box.style, {
    position: 'fixed', left: '8px', bottom: '8px', zIndex: '9999', margin: '0', padding: '6px 8px',
    font: '12px/1.35 ui-monospace,monospace', color: '#d8ffe0', background: 'rgba(0,0,0,.6)',
    borderRadius: '6px', pointerEvents: 'none', whiteSpace: 'pre',
  });
  document.body.appendChild(box);
  let rows: string[] = [];
  let frame = 0;
  let lastSend = performance.now();
  return (sim, input) => {
    const s = sim.state;
    const uu = (v: number): number => Math.round(v / RL_SCALE);
    const on = s.contact ? s.contact.role : s.grounded ? 'pad' : 'air';
    const row = {
      t: Math.round(performance.now()), lvl: sim.level, ring: sim.ringIndex, phase: sim.phase,
      on, wheels: s.grounded ? 4 : s.wheels, grounded: s.grounded,
      pos: s.pos.map(r1), vel: s.vel.map(r1),
      fwd: uu(forwardSpeed(s)), side: uu(sideSpeed(s)),
      hbIn: r1(input.handbrake), hbVal: Math.round(s.handbrakeVal * 100) / 100,
      gas: r1(input.gas), brake: r1(input.brake), steer: r1(input.steer), jump: input.jump, boost: r1(input.boost),
      act: s.lastAction ?? '',
    };
    rows.push(JSON.stringify(row));
    if (frame++ % 6 === 0) {
      box.textContent =
        `on      ${on}  wheels ${row.wheels}\n` +
        `forward ${row.fwd} uu/s\n` +
        `side    ${row.side} uu/s\n` +
        `drift   in ${row.hbIn}  val ${row.hbVal}\n` +
        `gas ${row.gas}  steer ${row.steer}  ${row.act}`;
    }
    const now = performance.now();
    if (now - lastSend > 1000 && rows.length) {
      const body = rows.join('\n') + '\n';
      rows = [];
      lastSend = now;
      void fetch(SINK, { method: 'POST', body, keepalive: true }).catch(() => undefined);
    }
  };
}
