import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getEndlessCourse, getRingsCourse, type RingsLevel, type RingsMapId } from '../src/core/rings/index.ts';
import { HANGER, HEAD, HEADS, ROPES, TRIM, buildWorldObstacles, buildWorldScenery, ropeWays } from '../src/app/rings/rings-themes.ts';
import { TRUNK_CROWN, TRUNK_HEAD, worldKit, type WorldKit } from '../src/app/rings/rings-props.ts';
import { fineKit } from '../src/app/rings/fine-kit.ts';
import { COUNTRY_GROWTH, COUNTRY_LAND } from '../src/app/rings/rings-country.ts';
import { SCENERY_DETAILS, sceneryDetail, setSceneryDetail } from '../src/app/rings/scenery-detail.ts';
import { buildBackdrop, placeBackdrop } from '../src/app/rings/rings-backdrop.ts';

const MAPS: Exclude<RingsMapId, 'gauntlet'>[] = ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle'];

/** The models a map draws. */
const kitOf = (map: RingsMapId): WorldKit => fineKit(map) ?? worldKit(map);

/** How near the land and what grows on it may come to the way from ring to ring, seen from above (u). */
const CLEAR = 90;

function distPlan(x: number, z: number, a: readonly number[], b: readonly number[]): number {
  const ux = b[0] - a[0], uz = b[2] - a[2];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * ux + (z - a[2]) * uz) / (ux * ux + uz * uz || 1)));
  return Math.hypot(x - a[0] - ux * t, z - a[2] - uz * t);
}

/** Builds a level's scenery and checks its country: clear of every ring of `levels`, and cheap. */
function check(level: RingsLevel, levels: RingsLevel[], beside: { before?: RingsLevel; after?: RingsLevel } | null): void {
  const group = new THREE.Group();
  buildWorldScenery(level, group, beside);
  buildWorldObstacles(level, group, [], beside);
  const kit = kitOf(level.mapId), hanger = kit.hanger;
  // The map's own models may be drawn with the land's material: they are told from the land by their shape.
  const own = new Set<THREE.BufferGeometry>([...kit.props, ...(kit.ceilingProps ?? [])].map((x) => x.geometry).concat(kit.obstacles, kit.hangingObstacles ?? [], kit.heads ?? [], [kit.scatter], hanger ? [hanger] : []));
  const s = new THREE.Vector3(), q = new THREE.Quaternion();
  const rings = levels.flatMap((l) => l.rings);
  const p = new THREE.Vector3(), m = new THREE.Matrix4();
  let tris = 0, ground = 0, ropes = 0;
  for (const o of group.children as THREE.Mesh[]) {
    const geo = o.geometry, pos = geo.getAttribute('position');
    const count = o instanceof THREE.InstancedMesh ? o.count : 1;
    tris += ((geo.index ? geo.index.count : pos.count) / 3) * count;
    if (hanger && o.geometry === hanger && o instanceof THREE.InstancedMesh) {
      // What a hanging thing hangs by goes straight up from it: never through a way that passes higher up.
      for (let k = 0; k < o.count; k++) {
        o.getMatrixAt(k, m);
        m.decompose(p, q, s);
        for (let j = 0; j + 1 < rings.length; j++) {
          const hole = Math.max(rings[j].radius, rings[j + 1].radius);
          if (Math.max(rings[j].center[1], rings[j + 1].center[1]) + hole < p.y) continue;
          expect(distPlan(p.x, p.z, rings[j].center, rings[j + 1].center), `${level.mapId} L${level.number} hanger`).toBeGreaterThan(s.x * HANGER.girth + hole);
        }
      }
    }
    if (o.name === ROPES) {
      // A rope is not solid: no part of it, leaves and loose ends too, hangs in a car's way.
      const ways = ropeWays(levels);
      let least = Infinity;
      for (let i = 0; i < pos.count; i += 2) {
        p.fromBufferAttribute(pos, i);
        for (const w of ways) {
          const ux = w.to[0] - w.from[0], uy = w.to[1] - w.from[1], uz = w.to[2] - w.from[2];
          const t = Math.max(0, Math.min(1, ((p.x - w.from[0]) * ux + (p.y - w.from[1]) * uy + (p.z - w.from[2]) * uz) / (ux * ux + uy * uy + uz * uz || 1)));
          least = Math.min(least, Math.hypot(p.x - w.from[0] - ux * t, p.y - w.from[1] - uy * t, p.z - w.from[2] - uz * t) - w.hole);
        }
      }
      expect(least, `${level.mapId} L${level.number} ropes`).toBeGreaterThan(0);
      ropes += pos.count / 3;
      expect(TRIM.has(o.name), 'ropes go in low detail').toBe(true);
    }
    if (o.name === HEADS) {
      // A trunk's head is not solid: the ball it lies in keeps out of every car's way.
      const middle = [o.position.x, o.position.y + TRUNK_HEAD.middle * o.scale.x, o.position.z];
      for (const w of ropeWays(levels)) {
        const ux = w.to[0] - w.from[0], uy = w.to[1] - w.from[1], uz = w.to[2] - w.from[2];
        const t = Math.max(0, Math.min(1, ((middle[0] - w.from[0]) * ux + (middle[1] - w.from[1]) * uy + (middle[2] - w.from[2]) * uz) / (ux * ux + uy * uy + uz * uz || 1)));
        expect(Math.hypot(middle[0] - w.from[0] - ux * t, middle[1] - w.from[1] - uy * t, middle[2] - w.from[2] - uz * t), `${level.mapId} L${level.number} head`).toBeGreaterThan(w.hole + TRUNK_HEAD.reach * o.scale.x);
      }
      expect(o.scale.x / HEAD.sizes[HEAD.sizes.length - 1]).toBeGreaterThan(4);
    }
    if ((o.name !== COUNTRY_LAND && o.name !== COUNTRY_GROWTH) || own.has(o.geometry)) continue;
    if (!(o instanceof THREE.InstancedMesh)) ground += pos.count / 3;
    for (let k = 0; k < count; k++) {
      if (o instanceof THREE.InstancedMesh) o.getMatrixAt(k, m); else m.identity();
      // Of a thing that grows, where it stands; of the ground, a corner in seven.
      for (let i = 0; i < (o instanceof THREE.InstancedMesh ? 1 : pos.count); i += 7) {
        if (o instanceof THREE.InstancedMesh) p.setFromMatrixPosition(m); else p.fromBufferAttribute(pos, i);
        for (let j = 0; j + 1 < rings.length; j++) {
          expect(distPlan(p.x, p.z, rings[j].center, rings[j + 1].center), `${level.mapId} L${level.number}`).toBeGreaterThan(CLEAR);
        }
      }
    }
  }
  expect(ground, `${level.mapId} L${level.number} ground`).toBeGreaterThan(40);
  if (level.mapId === 'jungle') expect(ropes, `${level.mapId} L${level.number} ropes`).toBeGreaterThan(600);
  expect(tris, `${level.mapId} L${level.number} triangles`).toBeLessThan(sceneryDetail() === 'low' ? 90_000 : 190_000);
  expect(group.children.length, `${level.mapId} L${level.number} draws`).toBeLessThanOrEqual(sceneryDetail() === 'low' ? 48 : 58);
}

describe('The country round the generated maps', () => {
  afterEach(() => setSceneryDetail('mid'));

  // One test a map: all six together run past a minute on a slow machine.
  it.each(SCENERY_DETAILS.flatMap((detail) => MAPS.map((map) => [map, detail] as const)))('lies round every level of %s, clear of its rings, for little (%s poly)', (map, detail) => {
    setSceneryDetail(detail);
    for (const level of getRingsCourse(map)) check(level, [level], null);
  }, 60_000);

  it.each(SCENERY_DETAILS)('follows the levels a level is joined to on Endless and keeps clear of their rings too (%s poly)', (detail) => {
    setSceneryDetail(detail);
    for (const map of MAPS) {
      const course = getEndlessCourse(map);
      for (const at of [0, 7, 19]) {
        const joined = [course[at - 1], course[at], course[at + 1]].filter((l) => !!l);
        check(course[at], joined, { before: course[at - 1], after: course[at + 1] });
      }
    }
  }, 60_000);

  it('keeps what is not solid on a solid model within reach of its shape', () => {
    // The jungle's trunk is solid and its branches are not: short beside the solid part, wider only over its top.
    // The hanging braid is solid as a cone and its leaves are not.
    const kit = kitOf('jungle');
    const reach = (geo: THREE.BufferGeometry, part: (y: number) => boolean): number => {
      const pos = geo.getAttribute('position');
      let far = 0;
      for (let i = 0; i < pos.count; i++) if (part(pos.getY(i))) far = Math.max(far, Math.hypot(pos.getX(i), pos.getZ(i)));
      return far;
    };
    for (const geo of kit.obstacles) {
      expect(reach(geo, () => true)).toBeLessThanOrEqual(TRUNK_CROWN + 0.02);
      geo.computeBoundingBox();
      expect(geo.boundingBox!.max.y).toBeLessThanOrEqual(1.04);
    }
    // A trunk's head lies in the ball the scene keeps out of the cars' ways.
    for (const geo of kit.heads ?? []) {
      const pos = geo.getAttribute('position');
      let far = 0;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) > 0.4) far = Math.max(far, Math.hypot(pos.getX(i), pos.getY(i) - TRUNK_HEAD.middle, pos.getZ(i)));
        else expect(Math.hypot(pos.getX(i), pos.getZ(i)), 'limbs by the trunk').toBeLessThanOrEqual(TRUNK_CROWN);
      }
      expect(far).toBeLessThanOrEqual(TRUNK_HEAD.reach);
      expect(far).toBeGreaterThan(2);
      geo.computeBoundingBox();
      expect(geo.boundingBox!.max.y).toBeLessThanOrEqual(TRUNK_HEAD.top);
      expect(geo.boundingBox!.min.y).toBeGreaterThanOrEqual(TRUNK_HEAD.foot - 0.2);
    }
    for (const geo of kit.hangingObstacles ?? []) {
      expect(reach(geo, () => true)).toBeLessThanOrEqual(TRUNK_CROWN + 0.02);
      expect(reach(geo, () => true)).toBeGreaterThan(0.9);
    }
  });

  it('has a horizon for every map, which rises with the eye', () => {
    for (const map of MAPS) {
      const rows = buildBackdrop(`map-${map}`);
      expect(rows.geometry.getAttribute('position').count).toBeGreaterThan(600);
      placeBackdrop(rows, 10, 20, 85, 480, 0);
      expect(rows.position.toArray()).toEqual([10, 0, 20]);
      placeBackdrop(rows, 10, 20, 85, 480, 600);
      expect(rows.position.y).toBeGreaterThan(300);
    }
  });
});
