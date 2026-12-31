import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildCoursePieces } from '../src/app/rings/rings-pieces.ts';
import { getRingsCourse } from '../src/core/rings/index.ts';
import { GAUNTLET_WORLDS } from '../src/app/rings/gauntlet-worlds.ts';
import { hazardPose, type Hazard } from '../src/core/rings/hazards.ts';
import type { Surface } from '../src/core/rings/surfaces.ts';

// Three.js builds its objects without a renderer, so what a level's hazards are drawn with can be
// checked here: one mesh a hazard, one material for all of them, and a shape that is the one the
// car hits. Nothing is drawn.

const course = getRingsCourse('gauntlet');
const level = (n: number) => course[n - 1];

/**
 * A level's pieces, and its hazards' meshes in the order the level lists its hazards (everything else is drawn
 * in groups); `striped` are those in a world's striped paint, which is all of them but the ring bars of a world
 * that makes its bars a thing of its own.
 */
function built(n: number) {
  const group = new THREE.Group();
  const handle = buildCoursePieces(level(n), group);
  const meshes = group.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh);
  const striped = meshes.filter((m) => !!(m.material as THREE.MeshStandardMaterial).map);
  return { group, handle, meshes, striped };
}

/** The furthest a mesh's shape reaches along each of its own axes, and from its local Z axis. */
function reach(mesh: THREE.Mesh) {
  const p = mesh.geometry.attributes.position;
  let x = 0, y = 0, z = 0, round = 0;
  for (let i = 0; i < p.count; i++) {
    x = Math.max(x, Math.abs(p.getX(i)));
    y = Math.max(y, Math.abs(p.getY(i)));
    z = Math.max(z, Math.abs(p.getZ(i)));
    round = Math.max(round, Math.hypot(p.getX(i), p.getY(i)));
  }
  return { x, y, z, round };
}

describe('Hazards as drawn: one mesh each, red wound with a second colour, and a ring’s bars in the shape of their world', () => {
  it('draws every hazard of a level as one mesh: the hammers and fans in the one striped material of their world, the ring bars in one of their own where the world shapes them', () => {
    for (const n of [3, 16, 19, 20]) {
      const { meshes, striped } = built(n);
      const world = GAUNTLET_WORLDS[Math.floor((n - 1) / 5)];
      expect(meshes, `L${n}`).toHaveLength(level(n).hazards.length);
      expect(new Set(striped.map((m) => m.material)).size, `L${n}`).toBe(1);
      const bars = meshes.filter((_, i) => level(n).hazards[i].role === 'beam');
      expect(bars.length, `L${n}`).toBeGreaterThan(0);
      // No more materials for it: one for the bars, however many rings are barred.
      expect(new Set(bars.map((m) => m.material)).size, `L${n}`).toBe(1);
      expect(striped.includes(bars[0]), `L${n}`).toBe(!world.hazard.bar);
      expect(meshes.length - striped.length, `L${n}`).toBe(world.hazard.bar ? bars.length : 0);
    }
    // The same paint in every level of a world: built once, not once a level.
    const a = built(16).striped[0].material as THREE.MeshStandardMaterial, b = built(19).striped[0].material as THREE.MeshStandardMaterial;
    expect(a).not.toBe(b);
    expect(a.map).toBe(b.map);
    expect(a.map!.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(a.map!.wrapS).toBe(THREE.RepeatWrapping);
    // Far off the stripes are finer than a pixel: they blend to one colour instead of crawling.
    expect(a.map!.generateMipmaps).toBe(true);
    expect(a.map!.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    // The map carries the colours: a tint over it would turn the pale stripes red.
    expect(a.color.getHex()).toBe(0xffffff);
  });

  /** The colours of a paint's row, texel by texel. */
  const rowOf = (m: THREE.Material): number[] => {
    const px = ((m as THREE.MeshStandardMaterial).map!.image as { data: Uint8Array }).data;
    const row: number[] = [];
    for (let i = 0; i < px.length; i += 4) row.push((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
    return row;
  };

  it('gives each world its own skin for the same shapes, and leads every one with red', () => {
    // One level in each world: the hazards' shapes are built by the same code, the paint is the world's.
    const skins = [3, 8, 13, 18].map((n) => rowOf(built(n).striped[0].material as THREE.Material));
    expect(new Set(skins.map((row) => row.join(','))).size).toBe(4);
    GAUNTLET_WORLDS.forEach((world, i) => {
      const row = skins[i];
      // Red is the larger part of the stripe, so a bar far off still reads as a hazard; the second colour is the world's.
      const red = row.filter((c) => c === world.hazard.red).length / row.length;
      expect(red, world.id).toBeGreaterThan(0.5);
      expect(red, world.id).toBeLessThan(0.75);
      expect(row.filter((c) => c === world.hazard.second).length / row.length, world.id).toBeGreaterThan(0.25);
      // Red in every world, whatever it is wound with: strong in red and weak in green and blue.
      const r = world.hazard.red >> 16, g = (world.hazard.red >> 8) & 255, b = world.hazard.red & 255;
      expect(r, world.id).toBeGreaterThan(220);
      expect(Math.max(g, b), world.id).toBeLessThan(90);
      // The plain parts read the middle of each band: neither falls on the fine line.
      expect(row[Math.floor(row.length * 0.3)], world.id).toBe(world.hazard.red);
      expect(row[Math.floor(row.length * 0.8)], world.id).toBe(world.hazard.second);
    });
  });

  it('paints a hazard in the skin of the world it stands in where a level crosses from one world to the next', () => {
    // Level 15 begins in the jungle and ends in the dream: it has hazards in both, and no hammer in two skins.
    const { meshes, striped } = built(15);
    const lvl = level(15);
    const mats = [...new Set(striped.map((m) => m.material))];
    expect(mats).toHaveLength(2);
    const jungle = rowOf(mats[0] as THREE.Material), dream = rowOf(mats[1] as THREE.Material);
    expect(jungle).toContain(GAUNTLET_WORLDS[2].hazard.second);
    expect(dream).toContain(GAUNTLET_WORLDS[3].hazard.second);
    lvl.hazards.forEach((h, i) => {
      if (h.role !== 'arm') return;
      const head = lvl.hazards.findIndex((q) => q.role === 'hammer' && q.motion?.pivot === h.motion?.pivot);
      expect(head).toBeGreaterThanOrEqual(0);
      expect(meshes[i].material).toBe(meshes[head].material);
    });
  });

  it('makes no hazard material in a level without hazards', () => {
    // Every level of the course has a hazard: take one and leave its hazards out.
    const group = new THREE.Group();
    buildCoursePieces({ ...level(1), hazards: [] }, group);
    expect(group.children.length).toBeGreaterThan(0);
    expect(group.children.filter((o) => o instanceof THREE.Mesh)).toHaveLength(0);
  });

  it('makes a ring’s bars a thing of the world they stand in: a pipe, a stone column, a log, and the striped rod where the world names none', () => {
    const shapes = [3, 8, 13, 18].map((n) => {
      const { meshes, striped } = built(n);
      const world = GAUNTLET_WORLDS[Math.floor((n - 1) / 5)];
      const at = level(n).hazards.findIndex((h) => h.role === 'beam');
      const h = level(n).hazards[at], mesh = meshes[at], mat = mesh.material as THREE.MeshStandardMaterial;
      const r = reach(mesh);
      // Whatever it is, it runs from rim to rim and no further, and it is as thick as what the car hits and not much more.
      expect(r.x, world.id).toBeCloseTo(h.half[0], 6);
      const girth = Math.hypot(r.y, r.z);
      expect(Math.max(r.y, r.z), world.id).toBeGreaterThanOrEqual(h.half[1]);
      expect(girth, world.id).toBeLessThan(h.half[1] * 4.5);
      if (!world.hazard.bar) {
        expect(striped, world.id).toContain(mesh);
        return 'rod';
      }
      // Its colours are in the shape: no paint, and the world's three colours somewhere on it.
      expect(mat.map, world.id).toBeNull();
      expect(mat.vertexColors, world.id).toBe(true);
      const c = mesh.geometry.attributes.color, seen = new Set<number>();
      for (let i = 0; i < c.count; i++) seen.add(new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)).getHex());
      for (const hex of [world.hazard.bar.body, world.hazard.bar.trim, world.hazard.bar.accent]) expect(seen, world.id).toContain(hex);
      // Its body is round and through the corners of the square bar the car hits or nearly, over most of its length: what is seen is what is hit.
      const p = mesh.geometry.attributes.position;
      let from = Infinity, to = -Infinity;
      for (let i = 0; i < p.count; i++) {
        const round = Math.hypot(p.getY(i), p.getZ(i));
        if (round <= h.half[1] || round >= h.half[1] * 1.45) continue;
        from = Math.min(from, p.getX(i));
        to = Math.max(to, p.getX(i));
      }
      expect(from, world.id).toBeLessThan(-h.half[0] * 0.6);
      expect(to, world.id).toBeGreaterThan(h.half[0] * 0.6);
      return `${world.hazard.bar.shape} ${p.count}`;
    });
    // Four worlds, four things: the first three shaped, each its own, and the last the rod.
    expect(new Set(shapes).size).toBe(4);
    expect(shapes.map((q) => q.split(' ')[0])).toEqual(['pipe', 'column', 'log', 'rod']);
  });

  it('draws the lengths of one pipe together, and two pipes apart', () => {
    const tube = (z: number, halfLen: number, axis: [number, number, number] = [0, 0, 1]): Surface =>
      ({ kind: 'arc', role: 'tube', drivable: true, origin: [0, 60, z], axis, e0: [0, 1, 0], radius: 15, sweep: Math.PI * 2, halfLen });
    const drawn = (surfaces: Surface[]) => {
      const g = new THREE.Group();
      buildCoursePieces({ ...level(1), surfaces, hazards: [] }, g);
      return g.children;
    };
    // Two lengths end to end are one pipe: its inside, its outside and its hoops, three meshes in all.
    const one = drawn([tube(0, 20), tube(40, 20)]);
    expect(one.length).toBe(1);
    expect(one[0].children.length).toBe(3);
    // Two tubes that follow one another in the list but stand apart are two pipes, each with its own ends.
    const two = drawn([tube(0, 20), tube(400, 20)]);
    expect(two.length).toBe(2);
    for (const pipe of two) {
      const box = new THREE.Box3().setFromObject(pipe);
      expect(box.max.z - box.min.z).toBeLessThan(41);
    }
  });

  it('draws a level\'s slabs as three objects and its panels as three, however many of each it has', () => {
    for (const n of [1, 12, 16]) {
      const lvl = level(n);
      const group = new THREE.Group();
      buildCoursePieces(lvl, group);
      const pipes = new Set<number>();
      let slabs = 0, panels = 0;
      lvl.surfaces.forEach((s, i) => {
        if (s.kind === 'arc' && s.sweep >= Math.PI * 2 - 1e-6) pipes.add(i);
        else if (s.kind === 'quad' && !s.drivable) panels++;
        else slabs++;
      });
      expect(slabs, `L${n}`).toBeGreaterThan(5);
      // Everything that is not a hazard: one group for the slabs, one for the panels, one for each pipe (levels 1, 12 and 16 stand in one world each).
      const groups = group.children.filter((o) => !(o instanceof THREE.Mesh));
      const threes = groups.filter((g) => g.children.length === 3);
      expect(threes.length, `L${n}`).toBe(groups.length);
      const drawn = (kind: 'top' | 'panel') => groups.filter((g) => {
        const first = g.children[0] as THREE.Mesh;
        const tris = first.geometry.attributes.position.count / (first.geometry.index ? 1 : 3);
        return kind === 'panel' ? first.geometry.index !== null && g.children[1] instanceof THREE.LineSegments : first.geometry.index === null && tris > 0 && g.children[1] instanceof THREE.Mesh && g.children[2] instanceof THREE.LineSegments;
      });
      expect(drawn('top').length, `L${n} slab groups`).toBe(1);
      expect(drawn('panel').length, `L${n} panel groups`).toBe(panels ? 1 : 0);
      // The slabs' driven faces are all there: a flat slab's is two triangles, a curved one's more.
      const faces = drawn('top')[0].children[0] as THREE.Mesh;
      expect(faces.geometry.attributes.position.count / 3, `L${n}`).toBeGreaterThanOrEqual(slabs * 2);
    }
  });

  it('winds the stripes as wide on a long bar as on a short one', () => {
    const { meshes } = built(19);
    const hazards = level(19).hazards;
    const turnsPerUnit = (i: number): number => {
      const uv = meshes[i].geometry.attributes.uv, pos = meshes[i].geometry.attributes.position;
      // A bar's side is listed first, one row of eleven points round each end: points 0 and 11 are the two ends
      // of one line along it. How far the paint runs between them, for the length covered.
      expect(pos.getY(0)).toBeCloseTo(pos.getY(11), 9);
      expect(pos.getZ(0)).toBeCloseTo(pos.getZ(11), 9);
      return Math.abs(uv.getX(0) - uv.getX(11)) / Math.abs(pos.getX(0) - pos.getX(11));
    };
    const beams = hazards.map((h, i) => ({ h, i })).filter((x) => x.h.role === 'beam');
    const rotor = hazards.findIndex((h) => h.role === 'rotor');
    // A rotor's bar is more than twice a beam's length and a little thicker: its stripes turn in step with its own girth.
    expect(hazards[rotor].half[0]).toBeGreaterThan(beams[0].h.half[0] * 1.1);
    const beamRate = turnsPerUnit(beams[0].i), rotorRate = turnsPerUnit(rotor);
    expect(beamRate).toBeGreaterThan(0.1);
    expect(beamRate * beams[0].h.half[1]).toBeCloseTo(rotorRate * hazards[rotor].half[1], 6);
    // Every beam of every gate, whatever its ring's size, has the same stripes.
    for (const b of beams) expect(turnsPerUnit(b.i)).toBeCloseTo(beamRate, 6);
  });

  it('draws a hammer head as the drum the car hits, and its handle running into it from the pivot', () => {
    const { meshes } = built(16);
    const hazards = level(16).hazards;
    const head = hazards.findIndex((h) => h.role === 'hammer'), arm = hazards.findIndex((h) => h.role === 'arm');
    const r = reach(meshes[head]);
    // Local Z is the drum's axis: the faces stand where the car hits them, and nothing is wider than the drum.
    expect(r.z).toBeCloseTo(hazards[head].half[2], 6);
    expect(r.round).toBeLessThanOrEqual(hazards[head].half[0] + 1e-6);
    expect(r.round).toBeGreaterThan(hazards[head].half[0] * 0.97);
    // The handle is drawn from the pivot down into the head: no gap between the two.
    const top = hazards[arm].center[1] + hazards[arm].half[0], bottom = hazards[arm].center[1] - hazards[arm].half[0];
    expect(top).toBeCloseTo(hazards[arm].motion!.pivot[1], 6);
    expect(bottom).toBeCloseTo(hazards[head].center[1] + hazards[head].half[0], 6);
    const p = meshes[arm].geometry.attributes.position;
    let low = Infinity;
    for (let k = 0; k < p.count; k++) low = Math.min(low, p.getX(k));
    expect(low).toBeLessThan(-hazards[arm].half[0] - 0.3);
    // One mesh for the head, where the saw it replaced was a disc and fourteen teeth.
    expect(meshes[head].children).toHaveLength(0);
  });

  it('moves a hammer and a rotor with the hazards’ clock, and leaves a beam where it stands', () => {
    const { meshes, handle } = built(19);
    const hazards: readonly Hazard[] = level(19).hazards;
    const where = (i: number) => meshes[i].position.toArray();
    const rest = hazards.map((_, i) => where(i));
    handle!.update(0.9);
    hazards.forEach((h, i) => {
      const pose = hazardPose(h, 0.9);
      for (let k = 0; k < 3; k++) expect(where(i)[k]).toBeCloseTo(pose.center[k], 6);
      if (!h.motion) expect(where(i)).toEqual(rest[i]);
      // Its own axes follow too: local X is the hazard's `u`.
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(meshes[i].quaternion);
      expect(x.x * pose.u[0] + x.y * pose.u[1] + x.z * pose.u[2]).toBeCloseTo(1, 5);
    });
    const hammer = hazards.findIndex((h) => h.role === 'hammer');
    expect(Math.hypot(where(hammer)[0] - rest[hammer][0], where(hammer)[1] - rest[hammer][1], where(hammer)[2] - rest[hammer][2])).toBeGreaterThan(1);
  });
});
