import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RING_GEOM, getEndlessCourse, getRingsCourse, type RingsLevel, type RingsMapId } from '../src/core/rings/index.ts';
import { COUNTRY_LAND, buildCountry, hasMidLand, landOnly } from '../src/app/rings/rings-country.ts';
import type { Beside } from '../src/app/rings/gauntlet-land.ts';
import { buildBackdrop } from '../src/app/rings/rings-backdrop.ts';
import { LOW, buildWorldScenery } from '../src/app/rings/rings-themes.ts';
import { ISLES } from '../src/app/rings/rings-isles.ts';
import { CAVERN_DARK, CAVERN_HAZE, CAVERN_ROOF, showCavernHaze } from '../src/app/rings/rings-cavern.ts';
import { fineKit } from '../src/app/rings/fine-kit.ts';
import { setSceneryDetail } from '../src/app/rings/scenery-detail.ts';
import { MIST_TOP, bankGeometry } from '../src/app/rings/ground-mist.ts';
import { TIDE_TOP, waveGeometry } from '../src/app/rings/tide-mist.ts';
import { SURF, waterline } from '../src/app/rings/shore-surf.ts';
import { CANOPY_MIST } from '../src/app/rings/canopy-mist.ts';
import { PICTURES, PICTURE_LEVELS, advised, levelOf, mistShown, pictureOf } from '../src/app/picture.ts';

const MAPS: Exclude<RingsMapId, 'gauntlet'>[] = ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle'];
const MID = MAPS.filter(hasMidLand);

afterEach(() => { setSceneryDetail('mid'); landOnly(false); });

const landOf = (g: THREE.Group): THREE.BufferAttribute => (g.children.find((o) => o.name === COUNTRY_LAND) as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute;

describe('the land in mid poly', () => {
  it.each(MID)('%s has no gap in it, from one level of Endless to the next either', (map) => {
    setSceneryDetail('mid');
    landOnly(true);
    const course = getEndlessCourse(map);
    const sides = new Map<string, { n: number; a: THREE.Vector3; b: THREE.Vector3 }>(), corners = new Set<string>();
    const key = (p: THREE.Vector3): string => `${Math.round(p.x * 4)},${Math.round(p.y * 4)},${Math.round(p.z * 4)}`;
    const near = (p: THREE.Vector3): boolean => {
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) if (corners.has(`${Math.round(p.x * 4) + dx},${Math.round(p.y * 4) + dy},${Math.round(p.z * 4) + dz}`)) return true;
      return false;
    };
    for (let l = 0; l < 4; l++) {
      const g = new THREE.Group();
      buildCountry(course[l], g, { before: course[l - 1], after: course[l + 1] });
      const pos = landOf(g), v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      for (let i = 0; i < pos.count; i += 3) {
        v.forEach((p, k) => { p.fromBufferAttribute(pos, i + k); corners.add(key(p)); });
        // A heightfield: no face of it looks down.
        expect((v[1].z - v[0].z) * (v[2].x - v[0].x) - (v[1].x - v[0].x) * (v[2].z - v[0].z)).toBeGreaterThan(-1);
        for (let k = 0; k < 3; k++) {
          const a = v[k], b = v[(k + 1) % 3], ka = key(a), kb = key(b), id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`, had = sides.get(id);
          if (had) had.n++; else sides.set(id, { n: 1, a: a.clone(), b: b.clone() });
        }
      }
    }
    let open = 0, all = 0;
    for (const s of sides.values()) {
      // Where it lies on the floor it ends; and the last level built has nothing after it.
      if ((s.a.y + s.b.y) / 2 < RING_GEOM.waterY + 1.5) continue;
      all++;
      if (s.n > 1) continue;
      // A side met by a finer piece of land: that one's corners lie along it. Or this is the finer, and lies along a longer one.
      const split = [2, 4].some((c) => Array.from({ length: c - 1 }, (_, i) => s.a.clone().lerp(s.b, (i + 1) / c)).every(near));
      const along = [2, 4].some((c) => Array.from({ length: c }, (_, i) => [s.a.clone().lerp(s.b, -i), s.a.clone().lerp(s.b, c - i)]).some(([p, q]) => near(p) && near(q)));
      if (!split && !along) open++;
    }
    expect(all).toBeGreaterThan(2000);
    expect(open / all).toBeLessThan(0.005);
  }, 60_000);
});

describe('low poly and mid poly', () => {
  it.each(MID)('%s is made both ways, each kept by itself, and the same again when asked for again', (map) => {
    setSceneryDetail('low');
    const low = fineKit(map)!, far = buildBackdrop(`map-${map}`).geometry.getAttribute('position').array;
    setSceneryDetail('mid');
    const mid = fineKit(map)!;
    expect(mid).not.toBe(low);
    // The far rows are not part of it: the same shades either way.
    expect(buildBackdrop(`map-${map}`).geometry.getAttribute('position').array).toEqual(far);
    setSceneryDetail('low');
    expect(fineKit(map)).toBe(low);
  });
});

/** How far a place is in plan from the way between two rings. */
const offWay = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const ux = b[0] - a[0], uz = b[2] - a[2], t = Math.max(0, Math.min(1, ((x - a[0]) * ux + (z - a[2]) * uz) / (ux * ux + uz * uz || 1)));
  return Math.hypot(x - a[0] - ux * t, z - a[2] - uz * t);
};

describe('the islets beside the course', () => {
  const built = (map: RingsMapId, at: number): { level: RingsLevel; parts: THREE.InstancedMesh[] } => {
    const level = getRingsCourse(map)[at], g = new THREE.Group();
    buildWorldScenery(level, g);
    return { level, parts: g.children.filter((o): o is THREE.InstancedMesh => o.name === ISLES) };
  };
  it.each(MID)('%s puts them together from a few pieces, each in one draw, out of the cars\' way', (map) => {
    setSceneryDetail('mid');
    for (const at of [0, 7, 19]) {
      const { level, parts } = built(map, at), m = new THREE.Matrix4(), p = new THREE.Vector3(), seen = new Set<string>();
      expect(parts.length).toBeGreaterThan(3);
      expect(parts.length).toBeLessThanOrEqual(13);
      expect(new Set(parts.map((o) => o.geometry)).size).toBe(parts.length);
      for (const o of parts) {
        const pos = o.geometry.getAttribute('position');
        for (let k = 0; k < o.count; k++) {
          o.getMatrixAt(k, m);
          seen.add(m.elements.map((v) => v.toFixed(2)).join());
          for (let i = 0; i < pos.count; i += 5) {
            p.fromBufferAttribute(pos, i).applyMatrix4(m);
            for (let j = 0; j + 1 < level.rings.length; j++) {
              const a = level.rings[j], b = level.rings[j + 1];
              expect(offWay(p.x, p.z, a.center, b.center) - Math.max(a.radius, b.radius), `${map} L${level.number}`).toBeGreaterThan(2);
            }
          }
        }
      }
      // No two alike: every piece stands in a place, a turn and a size of its own.
      expect(seen.size).toBe(parts.reduce((n, o) => n + o.count, 0));
    }
  }, 60_000);
  it('are the same again when a level is built again, and are not there in low poly', () => {
    const at = (o: THREE.InstancedMesh[]): number[][] => o.map((x) => [...x.instanceMatrix.array]);
    setSceneryDetail('mid');
    expect(at(built('forest', 3).parts)).toEqual(at(built('forest', 3).parts));
    setSceneryDetail('low');
    expect(built('forest', 3).parts).toHaveLength(0);
  });
});

describe('the roof of the Caves', () => {
  it.each(['low', 'mid'] as const)('hangs over every level, clear of its way and of that of the levels near it, its roots lost in the dark (%s poly)', (detail) => {
    setSceneryDetail(detail);
    const course = getEndlessCourse('caves'), v = new THREE.Vector3(), c = new THREE.Color(), dark = new THREE.Color(CAVERN_DARK);
    for (let n = 0; n < 20; n++) {
      const level = course[n], g = new THREE.Group(), tips: [number, number][] = [];
      buildWorldScenery(level, g, { before: course[n - 1], after: course[n + 1] });
      const roof = g.children.filter((o) => o.name === CAVERN_ROOF || o.name === CAVERN_HAZE) as THREE.Mesh[];
      expect(roof).toHaveLength(2);
      const way = course.slice(Math.max(0, n - 2), n + 4).flatMap((l) => l.rings.flatMap((r, i) => {
        const q = l.rings[i + 1] ?? r;
        return [0, 0.25, 0.5, 0.75].map((t) => ({ x: r.center[0] * (1 - t) + q.center[0] * t, z: r.center[2] * (1 - t) + q.center[2] * t, top: (r.center[1] + r.radius) * (1 - t) + (q.center[1] + q.radius) * t, r: r.radius + 12 }));
      }));
      let least = Infinity, highest = -Infinity, root = 1;
      for (const o of roof) {
        expect(o.userData[LOW]).toBe(true); // it throws no shadow: it would put out the level's light
        const pos = o.geometry.getAttribute('position'), col = o.geometry.getAttribute('color');
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          for (const w of way) if (Math.hypot(v.x - w.x, v.z - w.z) < w.r) least = Math.min(least, v.y - w.top);
          if (o.name !== CAVERN_ROOF) continue;
          tips.push([v.x, v.z]);
          if (v.y > highest) { highest = v.y; c.fromBufferAttribute(col, i); root = Math.max(Math.abs(c.r - dark.r), Math.abs(c.g - dark.g), Math.abs(c.b - dark.b)); }
        }
      }
      expect(least, `L${level.number}`).toBeGreaterThan(25);
      expect(root, `L${level.number}`).toBeLessThan(0.01);
      // They hang in patches with dark between them, and wherever one is there is a patch this side of the fog.
      for (const r of level.rings) expect(Math.min(...tips.map(([x, z]) => Math.hypot(x - r.center[0], z - r.center[2]))), `L${level.number} ring at ${r.center}`).toBeLessThan(400);
    }
  }, 60_000);
});

it('the haze under the roof goes with the mist setting, and the spikes stay', () => {
  const g = new THREE.Group();
  buildWorldScenery(getEndlessCourse('caves')[0], g);
  const drawn = (name: string): boolean => ((g.children.find((o) => o.name === name) as THREE.Mesh).material as THREE.Material).visible;
  showCavernHaze(false);
  expect([drawn(CAVERN_HAZE), drawn(CAVERN_ROOF)]).toEqual([false, true]);
  showCavernHaze(true);
  expect(drawn(CAVERN_HAZE)).toBe(true);
});

describe('the great firs of the Forest', () => {
  it('keep every bough out of the rings and out of the way from one to the next', () => {
    setSceneryDetail('mid');
    const firs = fineKit('forest')!.obstacles.map((g) => {
      const pos = g.getAttribute('position'), rows: number[] = Array(60).fill(0);
      for (let i = 0; i < pos.count; i++) { const k = Math.max(0, Math.min(59, Math.floor((pos.getY(i) / 1.2) * 60))); rows[k] = Math.max(rows[k], Math.hypot(pos.getX(i), pos.getZ(i))); }
      return rows.map((_, k) => Math.max(...rows.slice(Math.max(0, k - 2), k + 3)));
    });
    let least = Infinity;
    for (const level of [...getRingsCourse('forest'), ...getEndlessCourse('forest')]) level.obstacles.forEach((ob, n) => {
      for (let j = 0; j + 1 < level.rings.length; j++) for (let t = 0; t <= 1; t += 0.05) {
        const a = level.rings[j], b = level.rings[j + 1], at = [0, 1, 2].map((c) => a.center[c] * (1 - t) + b.center[c] * t);
        const k = Math.floor(((at[1] - ob.base[1]) / ob.height / 1.2) * 60);
        if (k > 59) continue;
        const room = Math.hypot(at[0] - ob.base[0], at[2] - ob.base[2]) - firs[n % firs.length][Math.max(0, k)] * ob.baseRadius;
        least = Math.min(least, t < 0.03 || t > 0.97 ? room - (t < 0.5 ? a : b).radius : room - RING_GEOM.carRadius);
      }
    });
    expect(least, `least ${least}`).toBeGreaterThan(1);
  });
});

describe('the picture advised for a device', () => {
  const nothing = { scenery: null, mist: null, effects: true };
  it('follows the device until something is chosen: no mist on a phone, low poly with no graphics card', () => {
    expect(pictureOf(nothing, 'computer')).toEqual({ scenery: 'mid', mist: true, effects: true });
    expect(pictureOf(nothing, 'touch')).toEqual({ scenery: 'low', mist: false, effects: true });
    expect(pictureOf({ ...nothing, scenery: 'mid' }, 'touch').scenery).toBe('mid');
    expect(pictureOf(nothing, 'processor')).toMatchObject({ scenery: 'low', mist: false });
  });
  it('keeps the light picture of whoever had already put the effects out', () => {
    for (const d of ['processor', 'touch', 'computer'] as const) expect(levelOf({ ...nothing, effects: false }, d)).toBe('light');
  });
  it('leaves alone what somebody chose', () => {
    expect(pictureOf({ ...nothing, mist: true }, 'touch').mist).toBe(true);
    expect(pictureOf({ ...nothing, scenery: 'low' }, 'computer')).toEqual({ scenery: 'low', mist: true, effects: true });
  });
  it('draws the mist somebody asked for with the effects off, and sheds it on a machine that struggles', () => {
    expect(mistShown({ scenery: null, mist: true, effects: false }, true, 'computer')).toBe(true);
    expect(mistShown({ scenery: null, mist: true, effects: true }, true, 'computer')).toBe(false);
    expect(mistShown({ scenery: null, mist: null, effects: false }, true, 'computer')).toBe(false);
    expect(mistShown(nothing, false, 'computer')).toBe(true);
  });
  it('names the level in use, and none for a mixture', () => {
    for (const l of PICTURE_LEVELS) for (const d of ['processor', 'touch', 'computer'] as const) expect(levelOf(PICTURES[l], d)).toBe(l);
    expect(levelOf({ scenery: 'low', mist: true, effects: true }, 'computer')).toBeNull();
    expect(levelOf(nothing, 'touch')).toBe(advised('touch'));
    expect(levelOf(nothing, 'computer')).toBe(advised('computer'));
  });
});

describe('the mist on the floor', () => {
  it('is a low heap that stands on the floor, every face outwards, and stays under the lowest pad', () => {
    const g = bankGeometry(), at = g.getAttribute('position'), n = g.getAttribute('normal');
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBe(0);
    // The tallest bank at the top of its breath (ground-mist.ts); pads are never lower than 8 over the floor (course.ts).
    expect(g.boundingBox!.max.y * MIST_TOP * 0.92 * 1.08).toBeLessThan(RING_GEOM.waterY + 8 - 1);
    expect(at.count / 3).toBeLessThan(220);
    for (let i = 0; i < at.count; i += 3) expect(n.getY(i), `face ${i / 3}`).toBeGreaterThan(0);
  });
});

describe('the sea of the Beach', () => {
  it('has waves that lie on the water, end in nothing on every side, and stay under the lowest pad', () => {
    const g = waveGeometry(), at = g.getAttribute('position'), soft = g.getAttribute('soft');
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBe(0);
    expect(g.boundingBox!.max.y * TIDE_TOP).toBeLessThan(RING_GEOM.waterY + 8 - 1);
    expect(at.count / 3).toBeLessThan(400);
    for (let i = 0; i < at.count; i++) if (at.getY(i) === 0 || Math.abs(at.getX(i)) === 1) expect(soft.getX(i)).toBeCloseTo(0, 5);
  });
  it('breaks on the shore of every islet, all round it and not far from it', () => {
    setSceneryDetail('mid');
    for (const at of [0, 7, 19]) {
      const g = new THREE.Group(), count = (name: string, deck: boolean): number => g.children.filter((o): o is THREE.InstancedMesh => o.name === name && (!deck || grounds.has((o as THREE.Mesh).geometry))).reduce((n, o) => n + o.count, 0);
      buildWorldScenery(getRingsCourse('beach')[at], g);
      const isles = fineKit('beach')!.isles!, grounds = new Set(isles.pieces.filter((p) => p.deck).map((p) => p.geometry));
      expect(count(SURF, false)).toBe(count(ISLES, true));
      expect(count(SURF, false)).toBeGreaterThan(3);
      for (const ground of grounds) for (const r of waterline(ground)) { expect(r).toBeGreaterThan(0.3); expect(r).toBeLessThan(0.62); }
    }
  });
});

describe('the islets of the Beach', () => {
  /** As many levels on as the scene may have in the picture at once (rings-scene.ts). */
  const TOGETHER = 4;
  type Isle = { x: number; z: number; r: number; bare: boolean };
  /** The islets of a level as it is drawn, and which of them have nothing on them. Stacks that stand in the sea are one too, all those of a landmark together. */
  const islesOf = (level: RingsLevel, beside: Beside | null): Isle[] => {
    const g = new THREE.Group(), kit = fineKit('beach')!, { pieces, groups, scenes } = kit.isles!, sand = scenes[groups!.bare].ground ?? [], m = new THREE.Matrix4(), found: Isle[] = [], stacks: [x: number, z: number][] = [];
    buildWorldScenery(level, g, beside);
    for (const o of g.children) if (o instanceof THREE.InstancedMesh) {
      const piece = o.name === ISLES ? pieces.findIndex((p) => p.geometry === o.geometry) : -1, ground = !!pieces[piece]?.deck;
      if (!ground && !kit.props.some((p) => p.geometry === o.geometry)) continue;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        const at = new THREE.Vector3().setFromMatrixPosition(m);
        if (ground) found.push({ x: at.x, z: at.z, r: new THREE.Vector3().setFromMatrixColumn(m, 0).length() / 2, bare: sand.includes(piece) });
        else stacks.push([at.x, at.z]);
      }
    }
    const inSea = stacks.filter(([x, z]) => found.every((f) => Math.hypot(f.x - x, f.z - z) > f.r));
    const off = (p: RingsLevel['props'][number], [x, z]: [number, number]): number => Math.hypot(p.pos[0] - x, p.pos[2] - z);
    for (const p of new Set(inSea.map((at) => level.props.filter((q) => !q.hanging).reduce((a, b) => off(b, at) < off(a, at) ? b : a))))
      found.push({ x: p.pos[0], z: p.pos[2], r: p.radius * kit.props.find((k) => p.variant < k.upTo)!.spread, bare: false });
    return found;
  };
  const gap = (a: Isle, b: Isle): number => Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r;
  /** Puts together those less than `near` from each other. */
  const groupsOf = (isles: readonly Isle[], near: number): Isle[][] => {
    const left = new Set(isles), out: Isle[][] = [];
    for (const first of isles) {
      if (!left.delete(first)) continue;
      const group = [first];
      for (const a of group) for (const b of left) if (gap(a, b) < near) { left.delete(b); group.push(b); }
      out.push(group);
    }
    return out;
  };
  const nearest = (groups: Isle[][]): number => Math.min(...groups.flatMap((a, i) => groups.slice(i + 1).flatMap((b) => a.flatMap((p) => b.map((t) => gap(p, t))))));

  it('stand in groups of three at most with open water between them, in every level and along a whole Endless route', () => {
    setSceneryDetail('mid');
    const { most, near, apart } = fineKit('beach')!.isles!.groups!, course = getEndlessCourse('beach');
    expect(most).toBe(3);
    const levels = getRingsCourse('beach').map((level) => islesOf(level, null)), route = course.map((level, n) => islesOf(level, { before: course[n - 1], after: course[n + 1], others: course.filter((_, i) => Math.abs(i - n) > 1 && Math.abs(i - n) <= TOGETHER) }));
    for (const isles of [...levels, ...route]) {
      // The ground of an islet is up to a sixth narrower than the place it was given.
      const groups = groupsOf(isles, near + 20);
      expect(Math.max(...groups.map((g) => g.length))).toBeLessThanOrEqual(most);
      expect(nearest(groups)).toBeGreaterThan(apart - 0.5);
      expect(isles.length).toBeLessThanOrEqual(13);
    }
    expect(Math.min(...levels.map((l) => l.length))).toBeGreaterThan(3);
    expect(route.flat().length / route.length).toBeGreaterThan(2);
    // And with all the levels that may be in the picture with it.
    route.forEach((_, n) => expect(Math.max(...groupsOf(route.slice(n, n + TOGETHER + 1).flat(), near + 20).map((g) => g.length))).toBeLessThanOrEqual(most));
  });
  it('are bare sand some of them, and not most', () => {
    setSceneryDetail('mid');
    const isles = getRingsCourse('beach').flatMap((level) => islesOf(level, null)), bare = isles.filter((i) => i.bare).length / isles.length;
    expect(bare).toBeGreaterThan(0.25);
    expect(bare).toBeLessThan(0.5);
  });
});

it('everything that hangs in the Jungle goes up into mist, which keeps out of every car\'s way', () => {
  const m = new THREE.Matrix4(), at = new THREE.Vector3(), size = new THREE.Vector3(), q = new THREE.Quaternion();
  const bare: string[] = [];
  let least = Infinity;
  for (const level of getRingsCourse('jungle')) {
    const g = new THREE.Group();
    buildWorldScenery(level, g);
    const mist = g.children.find((o) => o.name === CANOPY_MIST) as THREE.InstancedMesh, lumps: [THREE.Vector3, THREE.Vector3][] = [];
    for (let i = 0; i < mist.count; i++) { mist.getMatrixAt(i, m); m.decompose(at, q, size); lumps.push([at.clone(), size.clone()]); }
    const tops = [...level.props.filter((p) => p.hanging).map((p) => p.pos), ...level.obstacles.filter((o) => o.hanging).map((o) => o.base)];
    for (const t of tops) if (!lumps.some(([c, s]) => Math.hypot(t[0] - c.x, t[2] - c.z) < s.z * 0.5 && Math.abs(t[1] - c.y) < s.y * 0.7)) bare.push(`L${level.number} at ${t.map(Math.round)}`);
    for (const [c, s] of lumps) level.rings.forEach((r) => {
      // Over the ring's top where it is over the ring at all.
      if (Math.hypot(c.x - r.center[0], c.z - r.center[2]) < s.x * 0.7) least = Math.min(least, Math.abs(c.y - r.center[1]) - s.y * 0.7 - r.radius);
    });
  }
  expect(bare.join('; ')).toBe('');
  expect(least).toBeGreaterThan(0);
});
