import * as THREE from 'three';
import { RING_GEOM, distToSegment, type RingsLevel } from '../../core/rings/index.ts';
import type { Vec3 } from '../../core/math.ts';
import { gauntletKit } from './gauntlet-kit.ts';
import { worldAt } from './gauntlet-worlds.ts';
import { worldKit } from './rings-props.ts';

/** Name of the meshes that are dressing only (ground shapes, islands, small things): the first dropped when a machine struggles. */
export const GAUNTLET_DRESSING = 'ground-clutter';

/** How far scenery keeps from the line and from every piece, on top of its own size (u). */
const CLEAR = { line: 16, piece: 12, landmark: 30 };

/** Stable 0..1 value from a level, a place in it and a purpose: scenery never touches the course. */
function hash(level: number, i: number, salt: number): number {
  const s = Math.sin(level * 127.1 + i * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

interface Placed { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; light: number; dressing: boolean; chunk: number }

/** Rings to a stretch of scenery: each stretch is its own set of meshes, so what is behind the car is not drawn. */
const CHUNK = 10;

/**
 * Dresses a Gauntlet level in its world: giant landmarks standing up from the ground to the height
 * of the course, low shapes on the ground under it, islands floating beside it and small things
 * close to the line. Everything keeps clear of the rings, the line between them and every piece,
 * because none of it is solid. Across the end of a world's last level the next world's models
 * take over, a few at a time.
 */
export function buildGauntletScenery(level: RingsLevel, target: THREE.Group): void {
  const rings = level.rings;
  if (rings.length < 2) return;
  const n = rings.length;
  const out: Placed[] = [];
  const dummy = new THREE.Object3D();

  // What scenery must stay away from: each piece and pad as a ball round its middle.
  const solids: { c: Vec3; r: number }[] = [];
  for (const s of level.surfaces) {
    if (s.kind === 'quad') solids.push({ c: s.center, r: Math.hypot(s.halfU, s.halfV) });
    else solids.push({ c: s.origin, r: s.radius + s.halfLen });
  }
  for (const p of level.platforms) solids.push({ c: [p.center[0], p.surfaceY, p.center[2]], r: Math.hypot(p.halfWidth, p.halfLength) });

  /** True when a ball of `radius` at `p` is clear of the line and of every piece. `flat` measures on the ground plan only. */
  const clear = (p: Vec3, radius: number, margin: number, flat: boolean): boolean => {
    const q: Vec3 = flat ? [p[0], 0, p[2]] : p;
    for (let j = 0; j + 1 < n; j++) {
      const a = rings[j].center, b = rings[j + 1].center;
      const hole = Math.max(rings[j].radius, rings[j + 1].radius);
      const d = flat ? distToSegment(q, [a[0], 0, a[2]], [b[0], 0, b[2]]) : distToSegment(q, a, b);
      if (d < radius + hole + margin) return false;
    }
    for (const s of solids) {
      const d = flat ? Math.hypot(q[0] - s.c[0], q[2] - s.c[2]) : Math.hypot(q[0] - s.c[0], q[1] - s.c[1], q[2] - s.c[2]);
      if (d < radius + s.r + CLEAR.piece) return false;
    }
    return true;
  };

  let chunk = 0;
  const put = (geometry: THREE.BufferGeometry, pos: Vec3, yaw: number, sx: number, sy: number, sz: number, light: number, dressing: boolean, tilt = 0): void => {
    dummy.position.set(pos[0], pos[1], pos[2]);
    dummy.rotation.set(tilt, yaw, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    out.push({ geometry, matrix: dummy.matrix.clone(), light, dressing, chunk });
  };

  for (let i = 0; i < n; i++) {
    const c = rings[i].center;
    const a = rings[Math.max(0, i - 1)].center, b = rings[Math.min(n - 1, i + 1)].center;
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    // The way across the line, on the ground plan.
    const sx = (b[2] - a[2]) / len, sz = -(b[0] - a[0]) / len;
    const progress = i / (n - 1);
    const h = (salt: number) => hash(level.number, i, salt);
    chunk = Math.floor(i / CHUNK);

    for (const side of [-1, 1]) {
      const kit = gauntletKit(worldAt(level.number, progress, h(1 + side)).id);

      // 1. A landmark beside the line: a column from the ground and its crown near the car's height.
      if (h(10 + side) < 0.55) {
        const model = kit.landmarks[Math.floor(h(11 + side) * kit.landmarks.length)];
        const size = 20 + h(12 + side) * 22;
        const lateral = size + rings[i].radius + CLEAR.landmark + h(13 + side) * 70;
        const top = Math.max(18, c[1] - 26 + (h(14 + side) - 0.6) * 46);
        const p: Vec3 = [c[0] + sx * side * lateral, 0, c[2] + sz * side * lateral];
        if (clear(p, size, CLEAR.landmark, true)) {
          const yaw = h(15 + side) * Math.PI * 2, light = 0.9 + h(16 + side) * 0.16;
          put(model.column, [p[0], RING_GEOM.waterY, p[2]], yaw, size * model.stem, top, size * model.stem, light, false);
          put(model.crown, [p[0], top, p[2]], yaw, size, size, size, light, false);
        }
      }

      // 1b. Twice a level, one on each side, the world's great landmark: far larger than the rest and
      // taller than the course, so the level has something to fly past (the great tree, the giant mushroom).
      if ((i === Math.floor(n * 0.3) && side < 0) || (i === Math.floor(n * 0.72) && side > 0)) {
        const model = kit.landmarks[0];
        const size = 105 + h(17 + side) * 30;
        const lateral = size + rings[i].radius + 60;
        const top = c[1] + 10 + h(18 + side) * 30;
        const p: Vec3 = [c[0] + sx * side * lateral, 0, c[2] + sz * side * lateral];
        if (clear(p, size, 40, true)) {
          const yaw = h(19 + side) * Math.PI * 2;
          put(model.column, [p[0], RING_GEOM.waterY, p[2]], yaw, size * model.stem, top, size * model.stem, 1, false);
          put(model.crown, [p[0], top, p[2]], yaw, size, size, size, 1, false);
        }
      }

      // 2. A far one, bigger and taller, for the skyline.
      if (i % 5 === 2) {
        const model = kit.landmarks[Math.floor(h(21 + side) * kit.landmarks.length)];
        const size = 46 + h(22 + side) * 44;
        const lateral = 230 + h(23 + side) * 220;
        const top = Math.max(40, c[1] * (0.7 + h(24 + side) * 0.8));
        const p: Vec3 = [c[0] + sx * side * lateral, 0, c[2] + sz * side * lateral];
        if (clear(p, size, CLEAR.landmark, true)) {
          const yaw = h(25 + side) * Math.PI * 2;
          put(model.column, [p[0], RING_GEOM.waterY, p[2]], yaw, size * model.stem, top, size * model.stem, 0.92, false);
          put(model.crown, [p[0], top, p[2]], yaw, size, size, size, 0.92, false);
        }
      }

      // 3. Low shapes on the ground, seen from above. Nothing down there is in the way.
      for (let k = 0; k < 1; k++) {
        const size = 34 + h(31 + side + k * 7) * 44;
        const lateral = (h(32 + side + k * 7) - 0.15) * 260;
        const along = (h(33 + side + k * 7) - 0.5) * 80;
        const p: Vec3 = [c[0] + sx * side * lateral - sz * along, RING_GEOM.waterY, c[2] + sz * side * lateral + sx * along];
        if (level.platforms.some((pl) => Math.hypot(p[0] - pl.center[0], p[2] - pl.center[2]) < size + Math.hypot(pl.halfWidth, pl.halfLength))) continue;
        put(kit.ground[Math.floor(h(34 + side + k * 7) * kit.ground.length)], p, h(35 + side + k * 7) * Math.PI * 2, size, size, size, 0.9 + h(36 + side + k) * 0.16, true);
      }

      // 4. An island floating beside the line, a little under or over it.
      {
        const size = 8 + h(41 + side) * 7;
        const lateral = size + rings[i].radius + CLEAR.line + 6 + h(42 + side) * 34;
        const p: Vec3 = [c[0] + sx * side * lateral, c[1] - 16 + h(43 + side) * 26, c[2] + sz * side * lateral];
        if (h(44 + side) < 0.8 && p[1] - size > 6 && clear(p, size * 1.5, CLEAR.line, false)) {
          put(kit.floaters[Math.floor(h(45 + side) * kit.floaters.length)], p, h(46 + side) * Math.PI * 2, size, size, size, 0.92 + h(47 + side) * 0.14, true);
        }
      }
    }

    // 5. Small things round the line, just outside the ring: two to a ring, at any angle about it.
    for (let k = 0; k < 2; k++) {
      const kit = gauntletKit(worldAt(level.number, progress, h(50 + k)).id);
      const size = 2.4 + h(51 + k) * 1.6;
      const ang = h(52 + k) * Math.PI * 2;
      const reach = rings[i].radius + CLEAR.line + size + h(53 + k) * 12;
      const along = (h(54 + k) - 0.5) * 40;
      const p: Vec3 = [
        c[0] + sx * Math.cos(ang) * reach - sz * along,
        c[1] + Math.sin(ang) * reach,
        c[2] + sz * Math.cos(ang) * reach + sx * along,
      ];
      if (p[1] - size < 4 || !clear(p, size, CLEAR.line * 0.6, false)) continue;
      // A small thing faces along the line, so the car sees it face on.
      put(kit.items[Math.floor(h(55 + k) * kit.items.length)], p, Math.atan2(-sz, sx) + (h(56 + k) - 0.5) * 0.8, size, size, size, 1, true, (h(57 + k) - 0.5) * 0.5);
    }
  }

  // One instanced mesh per model, kind and stretch of the level.
  const material = worldKit('gauntlet').material;
  const tint = new THREE.Color();
  const groups = new Map<string, Placed[]>();
  for (const p of out) {
    const key = `${p.geometry.uuid}:${p.dressing ? 1 : 0}:${p.chunk}`;
    const list = groups.get(key);
    if (list) list.push(p);
    else groups.set(key, [p]);
  }
  for (const list of groups.values()) {
    const inst = new THREE.InstancedMesh(list[0].geometry, material, list.length);
    list.forEach((p, i) => {
      inst.setMatrixAt(i, p.matrix);
      inst.setColorAt(i, tint.setRGB(p.light, p.light, p.light));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    if (list[0].dressing) inst.name = GAUNTLET_DRESSING;
    target.add(inst);
  }
}
