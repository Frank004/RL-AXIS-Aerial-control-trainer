/**
 * A pilot for the Gauntlet's levels: it follows the line a level was written along (gauntlet.ts)
 * with the same controls a player has, so a level it finishes is one the physics lets be finished.
 * It is no measure of how hard a level is for a person: it reads the level's data and never tires.
 */
import { qConj, qMul, qRotate, type Quat, type Vec3 } from '../../src/core/math.ts';
import { stateQuat } from '../../src/core/physics.ts';
import { FLIGHT, RING_GEOM } from '../../src/core/rings/constants.ts';
import { hazardHits, hazardReach } from '../../src/core/rings/hazards.ts';
import type { RingsLevel } from '../../src/core/rings/course.ts';
import type { FlightInput } from '../../src/core/rings/flight.ts';
import type { RingsSim } from '../../src/core/rings/sim.ts';
import { addScaled3, cross3, dot3, norm3, qFromUpForward, sampleSurface, tangentOf, type Surface } from '../../src/core/rings/surfaces.ts';

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface PilotTuning {
  cruise: number;
  /** Seconds of travel the pilot aims ahead. */
  lookSec: number;
  lookMin: number;
  lookMax: number;
  /** Pull back onto the line (1/s²) and onto its direction (1/s). */
  spring: number;
  damper: number;
}

/** The longest the pilot is given for a level, seconds: the levels' stretches may be long. */
export const PILOT_MAX_SEC = 150;

export const PILOT_DEFAULT: PilotTuning = { cruise: 50, lookSec: 0.45, lookMin: 14, lookMax: 30, spring: 4.5, damper: 3.2 };

/** A polyline with distance along it. */
class Path {
  readonly cum: number[] = [0];
  readonly pts: readonly Vec3[];
  constructor(pts: readonly Vec3[]) {
    this.pts = pts;
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + len(sub(pts[i], pts[i - 1])));
  }
  get length(): number { return this.cum[this.cum.length - 1]; }
  at(s: number): Vec3 {
    const c = clamp(s, 0, this.length);
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < c) i++;
    const seg = this.cum[i] - this.cum[i - 1] || 1;
    return addScaled3(this.pts[i - 1], sub(this.pts[i], this.pts[i - 1]), (c - this.cum[i - 1]) / seg);
  }
  /** Distance along the path of the point nearest `p`, searched from `from` to `from + window`. */
  nearest(p: Vec3, from: number, window: number): number {
    let best = from, bestD = Infinity;
    for (let i = 1; i < this.pts.length; i++) {
      if (this.cum[i] < from || this.cum[i - 1] > from + window) continue;
      const a = this.pts[i - 1], ab = sub(this.pts[i], a);
      const l2 = dot3(ab, ab) || 1;
      const t = clamp(dot3(sub(p, a), ab) / l2, 0, 1);
      const s = clamp(this.cum[i - 1] + t * Math.sqrt(l2), from, from + window);
      const d = len(sub(p, this.at(s)));
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }
}

/** The drivable face the point `p` is on or just off, if any. */
function faceAt(level: RingsLevel, p: Vec3, reach: number): { surface: Surface; n: Vec3; d: number } | null {
  let best: { surface: Surface; n: Vec3; d: number } | null = null;
  for (const s of level.surfaces) {
    if (!s.drivable || s.role === 'tube') continue;
    const sm = sampleSurface(s, p);
    if (sm.edge > 0 || sm.d < -0.2 || sm.d > reach) continue;
    if (!best || sm.d < best.d) best = { surface: s, n: sm.n, d: sm.d };
  }
  return best;
}

export interface Pilot {
  /** Distance along the level's line the car has reached. */
  progress: number;
  readonly length: number;
  input(sim: RingsSim): FlightInput;
  reset(): void;
}

export function makePilot(level: RingsLevel, line: readonly Vec3[], tuning: PilotTuning = PILOT_DEFAULT): Pilot {
  const path = new Path(line);
  // Hazards in groups that stand at the same place on the line (a gate's two beams, a rotor's arms).
  const groups: { s: number; hazards: typeof level.hazards[number][] }[] = [];
  for (const h of level.hazards) {
    const at = path.nearest(hazardReach(h).center, 0, path.length);
    const g = groups.find((x) => Math.abs(x.s - at) < 6);
    if (g) g.hazards.push(h);
    else groups.push({ s: at, hazards: [h] });
  }
  let jumpTicks = 0;
  let offset: Vec3 = [0, 0, 0];

  /**
   * The way past the next hazard: the offset from the line, nearest the car's own, that is clear
   * of it when the car gets there. Null when no hazard is near.
   */
  function wayPast(sim: RingsSim, speed: number): { s: number; offset: Vec3 } | null {
    const reach = Math.max(30, speed * 1.4);
    const g = groups.find((x) => x.s > pilot.progress - 3 && x.s < pilot.progress + reach);
    if (!g) return null;
    const c = path.at(g.s);
    const t = norm3(sub(path.at(g.s + 2), path.at(g.s - 2)));
    const side = norm3(cross3(t, [0, 1, 0]));
    const upv = cross3(side, t);
    const arrive = sim.hazardSec + Math.max(0, g.s - pilot.progress) / Math.max(12, speed);
    const mine = sub(sim.state.pos, path.at(pilot.progress));
    const tube = level.surfaces.find((sf) => sf.role === 'tube' && sampleSurface(sf, c).edge === 0);
    let best: Vec3 | null = null, bestCost = Infinity;
    for (const r of [0, 3, 6, 9]) {
      for (let k = 0; k < (r === 0 ? 1 : 12); k++) {
        const a = (k / 12) * Math.PI * 2;
        const o = addScaled3([side[0] * Math.cos(a) * r, side[1] * Math.cos(a) * r, side[2] * Math.cos(a) * r], upv, Math.sin(a) * r);
        const p = addScaled3(c, o, 1);
        if (tube && sampleSurface(tube, p).d < 3) continue;
        // Not through a deck, and not off the side of one the line runs along.
        if (level.platforms.some((pl) => Math.abs(pl.surfaceY + FLIGHT.carRestHeight - c[1]) < 1 && (o[1] < -0.01 || Math.hypot(o[0], o[2]) > pl.halfWidth - 3))) continue;
        let clear = true;
        for (const h of g.hazards) {
          for (const dt of [-0.16, -0.08, 0, 0.08, 0.16]) {
            for (const dz of [-2.5, 0, 2.5]) {
              if (hazardHits(h, arrive + dt, addScaled3(p, t, dz), RING_GEOM.carRadius + 1.1)) clear = false;
            }
          }
        }
        if (!clear) continue;
        const cost = len(sub(o, mine)) + r * 0.15;
        if (cost < bestCost) { bestCost = cost; best = o; }
      }
    }
    return best ? { s: g.s, offset: best } : { s: g.s, offset: [0, 0, 0] };
  }

  let jumpRest = 0;
  const pilot: Pilot = {
    progress: 0,
    length: path.length,
    reset() { pilot.progress = 0; jumpTicks = 0; jumpRest = 0; offset = [0, 0, 0]; },
    input(sim) {
      const st = sim.state;
      const pos = st.pos;
      const q = stateQuat(st.rot) as Quat;
      const nose = qRotate(q, [0, 0, 1]);
      const up = qRotate(q, [0, 1, 0]);
      const speed = len(st.vel);
      pilot.progress = path.nearest(pos, pilot.progress, 30);
      // Off the line, aim further along it: the car comes back at a shallow angle, not across its own speed.
      const astray = len(sub(pos, path.at(pilot.progress)));
      const look = Math.max(clamp(speed * tuning.lookSec, tuning.lookMin, tuning.lookMax), astray * 3);
      let target = path.at(pilot.progress + look);
      const past = wayPast(sim, speed);
      // Ease toward the way past the hazard ahead, and back onto the line after it.
      const want: Vec3 = past ? past.offset : [0, 0, 0];
      offset = addScaled3(offset, sub(want, offset), 0.08);
      target = addScaled3(target, offset, 1);
      const out: FlightInput = { pitch: 0, yaw: 0, roll: 0, steer: 0, stickY: 0, gas: 1, brake: 0, jump: false, boost: 0, handbrake: 0 };

      if (jumpRest > 0) jumpRest--;
      if (jumpTicks > 0) { jumpTicks--; out.jump = true; }

      if (st.grounded) {
        const n: Vec3 = st.contact ? sampleSurface(st.contact, pos).n : [0, 1, 0];
        // On a wall, drive a little uphill: the car leaves it rising, with time to level its wheels.
        if (st.contact?.role === 'wall') target = addScaled3(target, [0, 1, 0], 4);
        const to = tangentOf(sub(target, pos), n, nose);
        const right = cross3(nose, n);
        out.steer = clamp(Math.atan2(dot3(to, right), dot3(to, nose)) * 3, -1, 1);
        out.boost = speed < tuning.cruise ? 1 : 0;
        // Leave the face when the line does: off a pad into a climb, off a wall toward the next piece.
        const lift = dot3(sub(target, pos), n);
        let leave = lift > 3 && speed > 24;
        if (st.contact) {
          // A wall is jumped off only to cross to another wall; otherwise the car runs off its end.
          leave = false;
          if (st.contact.role === 'wall' && lift > 5) {
            for (let k = 1; k <= 15 && !leave; k++) {
              const next = faceAt(level, path.at(pilot.progress + k * 4), 2.5);
              leave = !!next && next.surface !== st.contact && next.surface.role === 'wall';
            }
          }
        }
        if (leave && jumpTicks === 0 && jumpRest === 0) { jumpTicks = 24; jumpRest = 60; out.jump = true; }
        return out;
      }

      // In the air: thrust toward the speed the line asks for, wheels toward the face it leads onto.
      // The first face the line runs onto in the next stretch: head for it early, onto its plane.
      let ahead: Surface | null = null;
      for (let k = 0; k <= 12 && !ahead; k++) ahead = faceAt(level, path.at(pilot.progress + k * 4), 2.5)?.surface ?? null;
      let upWant: Vec3 = [0, 1, 0];
      let turning = false;
      // Track the line: a spring back onto it, a damper onto its direction a little way ahead.
      let ref = addScaled3(path.at(pilot.progress + 6), offset, 1);
      const tan = norm3(sub(path.at(pilot.progress + look), path.at(pilot.progress + look - 8)));
      if (ahead) {
        const there = sampleSurface(ahead, ref);
        const here = sampleSurface(ahead, pos);
        if (there.edge < 20 && here.d > -0.5) {
          ref = addScaled3(ref, there.n, 0.2 - there.d); // just inside the face, so the wheels meet it
          // Fly at the face nose first; turn the wheels to it for the last stretch.
          const closing = -dot3(st.vel, here.n);
          if (here.edge < 24 && here.d < Math.max(6, closing * 0.8)) { upWant = here.n; turning = true; }
        }
      }
      const gap = sub(ref, pos);
      const cross = addScaled3(gap, tan, -dot3(gap, tan));
      // Speed up when slow, but never turn round to brake.
      let vErr = sub([tan[0] * tuning.cruise, tan[1] * tuning.cruise, tan[2] * tuning.cruise], st.vel);
      const along = dot3(vErr, tan);
      if (along < 0) vErr = addScaled3(vErr, tan, -along);
      const accel: Vec3 = [
        cross[0] * tuning.spring + vErr[0] * tuning.damper,
        cross[1] * tuning.spring + vErr[1] * tuning.damper + FLIGHT.gravity,
        cross[2] * tuning.spring + vErr[2] * tuning.damper,
      ];
      // The boost cannot give all of that: height first, then what is left of it sideways.
      const thrust = FLIGHT.boostAccelAir;
      accel[1] = clamp(accel[1], -thrust, thrust * 0.95);
      const flat = Math.hypot(accel[0], accel[2]);
      const room = Math.sqrt(Math.max(0, thrust * thrust - accel[1] * accel[1]));
      if (accel[1] > 0 && flat > room) { accel[0] *= room / flat; accel[2] *= room / flat; }
      const aLen = len(accel);
      let noseWant = aLen > 1e-3 ? norm3(accel) : nose;
      if (turning) noseWant = tangentOf(dot3(noseWant, noseWant) ? addScaled3(noseWant, norm3(st.vel), 1.5) : nose, upWant, nose);
      const upOrtho = tangentOf(upWant, noseWant, up);
      const qWant = qFromUpForward(upOrtho, noseWant);
      // Rotation still to make, as a vector in the car's frame.
      let e = qMul(qWant, qConj(q));
      if (e[3] < 0) e = [-e[0], -e[1], -e[2], -e[3]];
      const sinHalf = Math.hypot(e[0], e[1], e[2]);
      const ang = 2 * Math.atan2(sinHalf, e[3]);
      const errW: Vec3 = sinHalf > 1e-9 ? [(e[0] / sinHalf) * ang, (e[1] / sinHalf) * ang, (e[2] / sinHalf) * ang] : [0, 0, 0];
      const errB = qRotate(qConj(q), errW);
      const wB = qRotate(qConj(q), [st.rot[4], st.rot[5], st.rot[6]]);
      out.pitch = clamp(-(errB[0] * 6 - wB[0] * 1.1), -1, 1);
      out.yaw = clamp(-(errB[1] * 6 - wB[1] * 1.1), -1, 1);
      out.roll = clamp(errB[2] * 5 - wB[2] * 0.7, -1, 1);
      // Boost when the nose is near the thrust wanted and there is thrust to give.
      out.boost = dot3(nose, accel) > Math.max(6, len(accel) * 0.3) ? 1 : 0;
      out.gas = 0;
      return out;
    },
  };
  return pilot;
}

export interface PilotRun {
  cleared: boolean;
  /** Share of the line covered when the run ended. */
  reached: number;
  seconds: number;
  ringsPassed: number;
  failure: string | null;
  failPos: Vec3 | null;
  /** Faces the wheels took, by role, in order. */
  contacts: string[];
}

/** Flies `sim`'s current level once with the pilot, until it clears, dies or `maxSec` runs out. */
export function runPilot(sim: RingsSim, level: RingsLevel, line: readonly Vec3[], maxSec = 60, tuning: PilotTuning = PILOT_DEFAULT): PilotRun {
  const pilot = makePilot(level, line, tuning);
  const contacts: string[] = [];
  let last: Surface | null = null;
  let rings = 0;
  for (let tick = 0; tick < maxSec * 120; tick++) {
    sim.stepTick(pilot.input(sim));
    const c = sim.state.contact;
    if (c && c !== last) contacts.push(c.role);
    last = c;
    for (const ev of sim.drainEvents()) {
      if (ev.type === 'ring_pass') rings++;
      if (ev.type === 'reset') {
        return { cleared: false, reached: pilot.progress / pilot.length, seconds: tick / 120, ringsPassed: rings, failure: ev.reason, failPos: [...sim.state.pos] as Vec3, contacts };
      }
      if (ev.type === 'level_clear' || ev.type === 'finish') {
        return { cleared: true, reached: 1, seconds: tick / 120, ringsPassed: rings, failure: null, failPos: null, contacts };
      }
    }
  }
  return { cleared: false, reached: pilot.progress / pilot.length, seconds: maxSec, ringsPassed: rings, failure: 'timeout', failPos: [...sim.state.pos] as Vec3, contacts };
}
