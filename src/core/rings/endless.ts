import { RAD, type Vec3 } from '../math.ts';
import type { RingsMapId } from './constants.ts';
import { getRingsCourse, type RingPlatform, type RingsLevel } from './course.ts';
import { moveHazard } from './hazards.ts';
import type { Surface } from './surfaces.ts';

/**
 * The Endless course: a map's 20 levels joined into one run.
 *
 * Every level is generated from a start platform at the origin, facing +Z. Here each level after
 * the first is moved as a rigid body (a yaw rotation and a translation) so that its start platform
 * lands exactly on the pad that ends the level before it; the pad object is then shared by both
 * levels, so the car drives off the deck it landed on. The front edges coincide, which keeps the
 * takeoff distance to Ring 0 the same as in the original level.
 *
 * Nothing moves vertically except what has to: the joined level is lifted by the difference
 * between the pad's height and its own start height, so a run climbs as its levels do. Obstacles
 * and scenery keep their feet on the one kill floor (`RING_GEOM.waterY`) and grow taller instead
 * of floating, so the ocean, lava or forest floor stays the single floor of the whole run.
 *
 * The original course is never modified: every level here is a new object (the first one aside,
 * which needs no move), and shared pads are the originals' end pads by reference.
 */

/** A yaw rotation about +Y followed by a translation, in course coordinates. */
interface RigidMove {
  yawDeg: number;
  cos: number;
  sin: number;
  dx: number;
  dy: number;
  dz: number;
}

/** Heading unit vector for a platform yaw, matching course.ts (`yaw 0` faces +Z). */
function forwardOf(yawDeg: number): [number, number] {
  const r = yawDeg * RAD;
  return [-Math.sin(r), Math.cos(r)];
}

function movePoint(m: RigidMove, p: Vec3): Vec3 {
  return [p[0] * m.cos - p[2] * m.sin + m.dx, p[1] + m.dy, p[0] * m.sin + p[2] * m.cos + m.dz];
}

function rotateDir(m: RigidMove, v: Vec3): Vec3 {
  return [v[0] * m.cos - v[2] * m.sin, v[1], v[0] * m.sin + v[2] * m.cos];
}

/**
 * The move that puts `level`'s start platform onto `pad`: same yaw, front edge on front edge,
 * deck at the pad's height.
 */
function moveOnto(level: RingsLevel, pad: RingPlatform): RigidMove {
  const start = level.startPlatform;
  const yawDeg = pad.yawDeg - start.yawDeg;
  const r = yawDeg * RAD;
  const cos = Math.cos(r), sin = Math.sin(r);
  // Where the start platform's front edge ends up after the rotation alone, and where it must be.
  const [sfx, sfz] = forwardOf(start.yawDeg);
  const startFront: Vec3 = [start.center[0] + sfx * start.halfLength, 0, start.center[2] + sfz * start.halfLength];
  const rotated = [startFront[0] * cos - startFront[2] * sin, startFront[0] * sin + startFront[2] * cos];
  const [pfx, pfz] = forwardOf(pad.yawDeg);
  const padFront = [pad.center[0] + pfx * pad.halfLength, pad.center[2] + pfz * pad.halfLength];
  return {
    yawDeg,
    cos,
    sin,
    dx: padFront[0] - rotated[0],
    dy: pad.surfaceY - start.surfaceY,
    dz: padFront[1] - rotated[1],
  };
}

/** Horizontal distance from `(x, z)` to the deck rectangle of `plat` (0 inside it). */
function distToDeck(x: number, z: number, plat: RingPlatform): number {
  const dx = x - plat.center[0];
  const dz = z - plat.center[2];
  const r = -plat.yawDeg * RAD;
  const c = Math.cos(r), s = Math.sin(r);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const ex = Math.max(0, Math.abs(lx) - plat.halfWidth);
  const ez = Math.max(0, Math.abs(lz) - plat.halfLength);
  return Math.hypot(ex, ez);
}

/** Clearance kept between the shared pad and anything that stands on the floor around it. */
const PAD_CLEARANCE = 4;

/**
 * `level` moved by `m`, starting on `pad`. The level passed in is left untouched. The pad is longer
 * than the start platform the level was generated around, and reaches further back: an obstacle
 * or a landmark that would stand on its deck is left out, as the generator leaves them off decks.
 */
function moveLevel(level: RingsLevel, m: RigidMove, pad: RingPlatform): RingsLevel {
  const end = level.endPlatform;
  const endCenter = movePoint(m, end.center);
  const endPlatform: RingPlatform = {
    kind: 'checkpoint',
    center: endCenter,
    surfaceY: endCenter[1],
    halfWidth: end.halfWidth,
    halfLength: end.halfLength,
    yawDeg: end.yawDeg + m.yawDeg,
  };
  const breakPlatforms = level.platforms
    .filter((p) => p.kind === 'break')
    .map((p): RingPlatform => {
      const c = movePoint(m, p.center);
      return { ...p, center: c, surfaceY: c[1], yawDeg: p.yawDeg + m.yawDeg };
    });
  const props = level.props.flatMap((p) => {
    const moved = movePoint(m, p.pos);
    if (p.hanging) {
      // Overhead hanging props ride with the lifted corridor; only drop them if they intrude near the shared deck.
      const bottomY = moved[1] - p.height;
      if (bottomY <= pad.surfaceY + 20 && distToDeck(moved[0], moved[2], pad) < p.radius + PAD_CLEARANCE) return [];
      return [{ ...p, pos: moved, yaw: p.yaw - m.yawDeg * RAD }];
    }
    if (distToDeck(moved[0], moved[2], pad) < p.radius + PAD_CLEARANCE) return [];
    // Ground scenery stands on the floor of the whole run, not on the level's lifted frame.
    return [{ ...p, pos: [moved[0], p.pos[1], moved[2]] as Vec3, yaw: p.yaw - m.yawDeg * RAD }];
  });
  return {
    ...level,
    spawnPos: movePoint(m, level.spawnPos),
    spawnYawDeg: level.spawnYawDeg + m.yawDeg,
    startPlatform: pad,
    endPlatform,
    platforms: [pad, ...breakPlatforms, endPlatform],
    rings: level.rings.map((r) => ({ ...r, center: movePoint(m, r.center), normal: rotateDir(m, r.normal) })),
    beaconPos: movePoint(m, level.beaconPos),
    // Floor obstacles keep their base on waterY and grow to meet the lifted corridor; hanging ones move with the canopy.
    obstacles: level.obstacles.flatMap((o) => {
      const moved = movePoint(m, o.base);
      if (distToDeck(moved[0], moved[2], pad) < o.baseRadius + PAD_CLEARANCE) return [];
      if (o.hanging) {
        return [{ base: moved, height: o.height, baseRadius: o.baseRadius, hanging: true }];
      }
      return [{ base: [moved[0], o.base[1], moved[2]] as Vec3, height: Math.max(10, o.height + m.dy), baseRadius: o.baseRadius }];
    }),
    surfaces: level.surfaces.map((s): Surface => s.kind === 'quad'
      ? { ...s, center: movePoint(m, s.center), u: rotateDir(m, s.u), v: rotateDir(m, s.v), n: rotateDir(m, s.n), arrow: s.arrow && rotateDir(m, s.arrow) }
      : { ...s, origin: movePoint(m, s.origin), axis: rotateDir(m, s.axis), e0: rotateDir(m, s.e0) }),
    hazards: level.hazards.map((h) => moveHazard(h, (p) => movePoint(m, p), (v) => rotateDir(m, v))),
    props,
    icebergs: props,
  };
}

/**
 * Joins `course` into one run: level k+1 starts on the pad that ends level k. Returns new level
 * objects; `course` and its levels are not modified. The shared pads are, by reference, the end
 * pads of the joined levels, so `level.startPlatform === previous.endPlatform` holds for k > 0.
 */
export function connectCourse(course: readonly RingsLevel[]): RingsLevel[] {
  const out: RingsLevel[] = [];
  for (let i = 0; i < course.length; i++) {
    if (i === 0) { out.push(course[0]); continue; }
    const pad = out[i - 1].endPlatform;
    out.push(moveLevel(course[i], moveOnto(course[i], pad), pad));
  }
  return out;
}

const endlessCache: Partial<Record<RingsMapId, readonly RingsLevel[]>> = {};

/** The Endless version of a map's course (built once per map and cached). The originals are untouched. */
export function getEndlessCourse(mapId: RingsMapId = 'ice'): readonly RingsLevel[] {
  let cached = endlessCache[mapId];
  if (!cached) {
    cached = connectCourse(getRingsCourse(mapId));
    endlessCache[mapId] = cached;
  }
  return cached;
}
