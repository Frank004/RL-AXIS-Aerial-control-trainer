/** The Rings camera's sums, apart from Three.js: free look, the move between the two cameras and when the ring camera is on. */

export type RingCamMode = 'toggle' | 'hold';
export const RING_CAM_MODES: readonly RingCamMode[] = ['toggle', 'hold'];

/**
 * Whether the ring camera is on. Toggle: the stored choice. Hold: only while the button is held,
 * or latched by the on-screen button, which cannot be held.
 */
export function ringCamOn(mode: RingCamMode, stored: boolean, held: boolean, latched: boolean): boolean {
  return mode === 'hold' ? held || latched : stored;
}

/** How far the free look is turned from behind the car, degrees. `yaw`: the view turns right. `pitch`: the camera rises. */
export interface FreeLook { yaw: number; pitch: number }
export const FREE_LOOK = {
  /** All the way round: a full push to either side looks from the front. */
  yawMax: 180,
  /** A full push up drops the camera this far to look up (further and the car leaves the picture); a full push down raises it to look down. */
  pitchMin: -20,
  pitchMax: 60,
  /** Degrees per second for each point of Swivel Speed (this game's choice). */
  degPerSwivel: 72,
} as const;

const approach = (v: number, to: number, step: number): number => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

/**
 * One frame of free look. The stick (-1..1, up +, deadzone already applied) picks an angle and the
 * camera swings to it at the swivel speed; let go, it swings back behind the car at the same speed.
 */
export function stepFreeLook(look: FreeLook, x: number, y: number, swivelSpeed: number, invert: boolean, dt: number): FreeLook {
  const cx = Math.max(-1, Math.min(1, x));
  const cy = Math.max(-1, Math.min(1, invert ? -y : y));
  const yaw = cx * FREE_LOOK.yawMax;
  const pitch = (cy > 0 ? cy * FREE_LOOK.pitchMin : -cy * FREE_LOOK.pitchMax) || 0; // never -0
  const step = swivelSpeed * FREE_LOOK.degPerSwivel * dt;
  return { yaw: approach(look.yaw, yaw, step), pitch: approach(look.pitch, pitch, step) };
}

/**
 * The first axis of the stick free to look with: the right one (2), or the left (0) when the flight
 * stick is the right one. Null when pitch and yaw take an axis from each: neither stick is free.
 */
export function freeLookAxis(axisX: number, axisY: number): 0 | 2 | null {
  const left = [axisX, axisY].some((a) => a === 0 || a === 1);
  const right = [axisX, axisY].some((a) => a === 2 || a === 3);
  return right ? (left ? null : 0) : 2;
}

/** How far the view has moved from the car camera (0) to the ring camera (1), one frame on. */
export function stepCamBlend(blend: number, ring: boolean, baseSec: number, speed: number, dt: number): number {
  return approach(blend, ring ? 1 : 0, (dt * speed) / baseSec);
}

type V3 = readonly [number, number, number];
/** The angles the last frame of a move turned by, so it keeps going the same way round. */
export interface CamTurn { orbit: number; look: number }

/** `a` plus whole turns, as close to `ref` as it gets. */
function near(a: number, ref: number): number {
  return a - Math.PI * 2 * Math.round((a - ref) / (Math.PI * 2));
}

/**
 * A camera between two others, `t` of the way from `a` to `b` (eased). The camera swings round the
 * car and turns its view by angle, so two cameras facing opposite ways never pass through the car or
 * end up with no direction to look in.
 */
export function blendCamera(
  car: V3, a: { pos: V3; look: V3 }, b: { pos: V3; look: V3 }, t: number, turn: CamTurn,
): { pos: [number, number, number]; dir: [number, number, number]; turn: CamTurn } {
  const k = t * t * (3 - 2 * t);
  const mix = (x: number, y: number) => x + (y - x) * k;
  const azimuth = (x: number, z: number) => Math.atan2(x, z);
  const pa = [a.pos[0] - car[0], a.pos[1] - car[1], a.pos[2] - car[2]], pb = [b.pos[0] - car[0], b.pos[1] - car[1], b.pos[2] - car[2]];
  const orbitA = azimuth(pa[0], pa[2]);
  const orbit = near(azimuth(pb[0], pb[2]) - orbitA, turn.orbit);
  const r = mix(Math.hypot(pa[0], pa[2]), Math.hypot(pb[0], pb[2]));
  const o = orbitA + orbit * k;
  const da = [a.look[0] - a.pos[0], a.look[1] - a.pos[1], a.look[2] - a.pos[2]], db = [b.look[0] - b.pos[0], b.look[1] - b.pos[1], b.look[2] - b.pos[2]];
  const yawA = azimuth(da[0], da[2]);
  const look = near(azimuth(db[0], db[2]) - yawA, turn.look);
  const yaw = yawA + look * k;
  const pitch = mix(Math.atan2(da[1], Math.hypot(da[0], da[2])), Math.atan2(db[1], Math.hypot(db[0], db[2])));
  return {
    pos: [car[0] + Math.sin(o) * r, car[1] + mix(pa[1], pb[1]), car[2] + Math.cos(o) * r],
    dir: [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)],
    turn: { orbit, look },
  };
}

/**
 * The ring camera's pull toward the next ring: a share of the angle to it, capped, at a slow rate.
 * This game's choice, kept small so the view stays with the car's own direction.
 */
export const RING_NUDGE = { share: 0.3, maxYaw: 10, maxPitch: 6, rate: 3 } as const;

const DEG = 180 / Math.PI;
const clampTo = (v: number, m: number): number => Math.max(-m, Math.min(m, v));

/** How far (degrees) the view should turn from `sight` toward `toRing`. A ring behind the view pulls nothing. */
export function ringNudgeWanted(sight: readonly [number, number, number], toRing: readonly [number, number, number]): { yaw: number; pitch: number } {
  const len = Math.hypot(toRing[0], toRing[1], toRing[2]);
  if (len < 0.5) return { yaw: 0, pitch: 0 };
  let yawErr = Math.atan2(toRing[0], toRing[2]) - Math.atan2(sight[0], sight[2]);
  yawErr = Math.atan2(Math.sin(yawErr), Math.cos(yawErr));
  const ahead = Math.max(0, Math.cos(yawErr));
  const pitchErr = Math.asin(clampTo(toRing[1] / len, 1)) - Math.asin(clampTo(sight[1], 1));
  return {
    yaw: clampTo(yawErr * DEG * RING_NUDGE.share, RING_NUDGE.maxYaw) * ahead,
    pitch: clampTo(pitchErr * DEG * RING_NUDGE.share, RING_NUDGE.maxPitch) * ahead,
  };
}

/** A unit line of sight turned by `yawDeg` (toward +X from +Z) and raised by `pitchDeg`. */
export function turnSight(sight: readonly [number, number, number], yawDeg: number, pitchDeg: number): [number, number, number] {
  const yaw = Math.atan2(sight[0], sight[2]) + yawDeg / DEG;
  const pitch = clampTo(Math.asin(clampTo(sight[1], 1)) + pitchDeg / DEG, Math.PI / 2 - 0.01);
  return [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
}

/**
 * The camera on a wall or ceiling (this game's choices). The picture stays upright; the point the camera
 * hangs from leans off the face toward open space, and the view tilts with the nose up to a limit.
 */
export const FACE_CAM = { worldUpShare: 0.6, maxPitch: 55, rate: 5, flatCos: 0.9, minHeading: 0.25 } as const;

type FaceVec = readonly [number, number, number];

/** Which way the camera's hanging point stands off the car: straight up on a pad, off the face on a wall, below the car on a ceiling. */
export function facePivotUp(n: FaceVec | null): [number, number, number] {
  if (!n || n[1] >= FACE_CAM.flatCos) return [0, 1, 0];
  const v: [number, number, number] = [n[0], n[1] + FACE_CAM.worldUpShare, n[2]];
  const len = Math.hypot(v[0], v[1], v[2]);
  return len < 0.2 ? [n[0], n[1], n[2]] : [v[0] / len, v[1] / len, v[2] / len];
}

/** How far (degrees) the view tilts with the nose on a wall or ceiling; nothing on a pad or in the air. */
export function facePitchWanted(n: FaceVec | null, nose: FaceVec): number {
  if (!n || n[1] >= FACE_CAM.flatCos) return 0;
  return clampTo(Math.asin(clampTo(nose[1], 1)) * DEG, FACE_CAM.maxPitch);
}

/**
 * The camera under a ceiling (this game's choices): it starts to come down while the slab is still
 * `aheadSec` of travel away, and settles `clearance` under it, so the view is already below the
 * slab when the car gets there.
 */
export const CEILING_CAM = { aheadSec: 0.9, clearance: 2.2, rate: 4, maxDrop: 9 } as const;

/** How far to lower a camera at height `camY` so it sits `clearance` under the lowest of `undersides` (their heights); 0 with none in the way. */
export function ceilingDrop(camY: number, undersides: readonly number[]): number {
  let drop = 0;
  for (const y of undersides) drop = Math.max(drop, camY - (y - CEILING_CAM.clearance));
  return Math.max(0, Math.min(CEILING_CAM.maxDrop, drop));
}
