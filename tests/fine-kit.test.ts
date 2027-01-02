import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { RingsMapId } from '../src/core/rings/index.ts';
import { REDWOOD_TOP, worldKit, type WorldKit } from '../src/app/rings/rings-props.ts';
import { GREAT_FIR } from '../src/app/rings/mid-forest.ts';
import { FINE_MAPS, fineKit, fineKitSlices, makeKitAhead, setFineKit } from '../src/app/rings/fine-kit.ts';
import { setSceneryDetail } from '../src/app/rings/scenery-detail.ts';

afterEach(() => { setFineKit(true); setSceneryDetail('mid'); });

/** The box a model fills. */
const boxOf = (g: THREE.BufferGeometry): THREE.Box3 => new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);
const tris = (g: THREE.BufferGeometry): number => g.getAttribute('position').count / 3;
const every = (k: WorldKit): THREE.BufferGeometry[] => [...k.props, ...(k.ceilingProps ?? [])].map((p) => p.geometry).concat(k.obstacles, k.hangingObstacles ?? [], k.heads ?? [], [k.scatter]);
/** The maps whose every hazard is new: the Jungle keeps its own, and the Forest's is a tree with its own rule. */
const NEW_HAZARDS: RingsMapId[] = ['caves', 'ice', 'beach', 'fire'];

describe('the generated maps made again', () => {
  // First, while no kit is made yet: a kit is kept for the session once it is.
  it('is made a model at a time, and is whole whoever asks for it first', () => {
    setFineKit(true);
    const work = fineKitSlices('ice');
    for (let i = 0; i < 3; i++) expect(work.next().done).toBe(false);
    // Asked for in the middle of its making: it is finished there and then.
    const kit = fineKit('ice')!;
    expect(kit.props.length).toBe(4);
    expect(kit.obstacles.length).toBe(2);
    expect(work.next().done).toBe(true);
    // Made already: nothing left to do.
    expect(fineKitSlices('ice').next().done).toBe(true);
  });

  // Also while its kit is not made yet.
  it('is made ahead in idle moments, a model at a time, and can be called off', () => {
    vi.useFakeTimers();
    try {
      const off = makeKitAhead('beach');
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(100); // three models, and the next one planned
      expect(vi.getTimerCount()).toBe(1);
      off();
      expect(vi.getTimerCount()).toBe(0);
      expect(fineKitSlices('beach').next().done).toBe(false); // called off before its end: there is more to make
      makeKitAhead('beach');
      vi.runAllTimers();
      expect(vi.getTimerCount()).toBe(0);
      expect(fineKitSlices('beach').next().done).toBe(true);
      // Made already: asking again plans one look and nothing after it.
      makeKitAhead('beach');
      vi.runAllTimers();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('are what every map draws, and the first models come back when asked for', () => {
    for (const map of FINE_MAPS) expect(fineKit(map)).not.toBeNull();
    setFineKit(false);
    for (const map of FINE_MAPS) expect(fineKit(map)).toBeNull();
    setFineKit(true);
    expect([...FINE_MAPS].sort()).toEqual(['beach', 'caves', 'fire', 'forest', 'ice', 'jungle']);
    expect(fineKit('gauntlet')).toBeNull(); // the Gauntlet's models were never the first kind
  });

  it.each(FINE_MAPS)('%s fills every place of the first models, and each is picked alike', (map) => {
    setFineKit(true);
    const fine = fineKit(map)!, old = worldKit(map);
    const slots = (k: WorldKit) => ({
      props: k.props.map((p) => [p.spread, p.aspect, p.upTo]),
      // The Caves hang nothing but their stalactites, and what hangs in the Jungle goes up into mist: nothing holds it.
      ceiling: map === 'caves' ? null : k.ceilingProps?.map((p) => [p.spread, p.aspect, p.upTo]),
      obstacles: k.obstacles.length, hanging: k.hangingObstacles?.length, heads: k.heads?.length,
      hanger: map === 'jungle' ? null : !!k.hanger, ropes: !!k.ropes,
    });
    if (map === 'caves') expect(fine.ceilingProps ?? []).toHaveLength(0);
    if (map === 'jungle') expect(fine.hanger ?? null).toBeNull();
    // A place left out would fall back to nothing: the map would lose what hung there without a word.
    expect(slots(fine)).toEqual(slots(old));
    for (const g of every(fine)) expect(tris(g)).toBeGreaterThan(0);
  });

  it.each(FINE_MAPS)('%s keeps each piece inside its footprint: what stands above the floor, what hangs below the roof', (map) => {
    setFineKit(true);
    const fine = fineKit(map)!;
    for (const p of fine.props) {
      const b = boxOf(p.geometry);
      expect(Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z)).toBeLessThanOrEqual(1.02);
      expect(b.max.y).toBeLessThanOrEqual(1.02);
      expect(b.max.y).toBeGreaterThan(0.8);
    }
    const kept = new Set((worldKit(map).ceilingProps ?? []).map((p) => p.geometry));
    for (const p of fine.ceilingProps ?? []) {
      if (kept.has(p.geometry)) continue; // a first model kept as it was (the Jungle's vines): its measure is its own
      const b = boxOf(p.geometry);
      expect(Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z)).toBeLessThanOrEqual(1.1);
      expect(b.min.y).toBeGreaterThanOrEqual(-1.05);
      expect(b.min.y).toBeLessThan(-0.7);
      expect(b.max.y).toBeLessThanOrEqual(0.2); // its top goes up into what it hangs by
    }
    if (fine.hanger) {
      const b = boxOf(fine.hanger);
      expect(b.max.y).toBeGreaterThan(0.25); // up into the dark, its last colour (fine-caves.ts)
      expect(b.max.y).toBeLessThan(1.02);
      expect(b.min.y).toBeLessThanOrEqual(0);
    }
  });

  it('keeps a great fir inside what the camera is told of, with needles from near the ground to its tip', () => {
    setFineKit(true);
    for (const g of fineKit('forest')!.obstacles) {
      const pos = g.getAttribute('position');
      let top = 0;
      const wide = [0, 0, 0, 0]; // the widest it is in each quarter of its height
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i), r = Math.hypot(pos.getX(i), pos.getZ(i));
        top = Math.max(top, y);
        // No wider than what the camera is told of, at any height.
        expect(r).toBeLessThanOrEqual(GREAT_FIR + 0.01);
        if (y < 1) wide[Math.floor(y * 4)] = Math.max(wide[Math.floor(y * 4)], r);
      }
      expect(top).toBeCloseTo(REDWOOD_TOP, 2);
      // Needles all the way down: every quarter is wider than the trunk's cone there, and the tree narrows as it climbs.
      wide.forEach((w, q) => expect(w).toBeGreaterThan(1 - 0.85 * (q / 4)));
      expect(wide[0]).toBeGreaterThan(wide[1]);
      expect(wide[1]).toBeGreaterThan(wide[2]);
      expect(wide[2]).toBeGreaterThan(wide[3]);
    }
  });

  it.each(NEW_HAZARDS)('%s draws a hazard where a car is stopped: on its cone above its foot, and no taller', (map) => {
    setFineKit(true);
    const fine = fineKit(map)!;
    const check = (g: THREE.BufferGeometry, dir: 1 | -1): void => {
      const pos = g.getAttribute('position');
      let far = 0, out = 0, low = 0;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) * dir, r = Math.hypot(pos.getX(i), pos.getZ(i));
        far = Math.max(far, y);
        low = Math.min(low, y);
        // Broken rock round the foot may lie a little outside; above it nothing stands out further than a car is wide.
        out = Math.max(out, r - (y > 0.2 ? 1 - 0.85 * y + 0.13 : 1.3));
      }
      expect(out).toBeLessThanOrEqual(0);
      expect(low).toBeGreaterThan(-0.12);
      expect(far).toBeGreaterThan(1);
      expect(far).toBeLessThanOrEqual(1.045); // the camera is told of 1.04
    };
    for (const g of fine.obstacles) check(g, 1);
    for (const g of fine.hangingObstacles ?? []) check(g, -1);
  });

  it.each(FINE_MAPS)('%s in mid poly costs no more draws, and no model of it is heavy', (map) => {
    const fine = fineKit(map)!;
    expect(every(fine).length).toBeLessThanOrEqual(every(worldKit(map)).length);
    for (const g of every(fine)) expect(tris(g)).toBeLessThan(1100);
  });

  it.each(FINE_MAPS)('%s costs no more draws and not twice the triangles', (map) => {
    setFineKit(true);
    setSceneryDetail('low');
    const fine = fineKit(map)!, old = worldKit(map);
    const sum = (k: WorldKit): number => every(k).reduce((n, g) => n + tris(g), 0);
    expect(every(fine).length).toBeLessThanOrEqual(every(old).length);
    expect(sum(fine)).toBeLessThan(sum(old) * 2);
    for (const g of every(fine)) expect(tris(g)).toBeLessThan(1100);
  });

  it('keeps what glows bright enough to be told from rock, and rock dull enough not to', () => {
    setFineKit(true);
    // The Fire's shader lights a face by its red (0.55 to 0.85); the Caves' by how far its colour is from grey (0.30 to 0.62).
    const reds = (g: THREE.BufferGeometry): number[] => Array.from({ length: g.getAttribute('color').count }, (_, i) => g.getAttribute('color').getX(i));
    const fire = fineKit('fire')!;
    for (const g of [fire.props[0].geometry, fire.props[2].geometry, fire.scatter, fire.obstacles[0]]) {
      const r = reds(g);
      expect(r.filter((v) => v > 0.75).length).toBeGreaterThan(6); // lava, lit
      expect(r.filter((v) => v > 0.45 && v < 0.75).length).toBeLessThan(r.length * 0.03); // next to nothing half lit
    }
    const caves = fineKit('caves')!;
    const col = caves.props[1].geometry.getAttribute('color');
    let lit = 0;
    for (let i = 0; i < col.count; i++) {
      const c = [col.getX(i), col.getY(i), col.getZ(i)];
      if (Math.max(...c) - Math.min(...c) > 0.62) lit++;
    }
    expect(lit).toBeGreaterThan(50);
  });
});
