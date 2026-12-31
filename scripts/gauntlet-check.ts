// Prints what a Gauntlet level is made of and where it breaks the course's rules, level by level.
// Usage: node --experimental-transform-types scripts/gauntlet-check.ts [levels, e.g. 3 or 5-8] [rings]
// `rings` also lists every ring: where it is, how far from the last, and how the line turns and climbs to it.
//
// The rules are the ones tests/rings-gauntlet.test.ts holds the whole course to. The tests stop at the
// first level that breaks one; this goes on and reports each level on its own, which is what is
// wanted while a level is being laid out.
import { getRingsCourse } from '../src/core/rings/course.ts';
import { getEndlessCourse } from '../src/core/rings/endless.ts';
import { RING_GEOM } from '../src/core/rings/constants.ts';
import { gauntletLine } from '../src/core/rings/gauntlet.ts';
import { hazardReach } from '../src/core/rings/hazards.ts';
import { sampleSurface, type Surface } from '../src/core/rings/surfaces.ts';
import type { Vec3 } from '../src/core/math.ts';

const arg = process.argv[2] ?? '';
const [fromLevel, toLevel] = arg.includes('-') ? arg.split('-').map(Number) : [Number(arg) || 1, Number(arg) || Infinity];
const listRings = process.argv[3] === 'rings';
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const DEG = 180 / Math.PI;

function distToSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2));
  return dist(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]);
}

/** What each world has of the things every world must have, and its load: barred rings, hammers and fan bars together. */
const worlds = [0, 1, 2, 3].map(() => ({ load: 0, has: new Set<string>() }));
const WORLD_NEEDS = ['fan pipe', 'hammer', 'pad', 'launch ramp', 'slope', 'wall', 'turning wall', 'cove or arch', 'panel', 'pipe'];
/** The load a world is meant to carry, so that each has more than the one before it. */
const WORLD_LOAD = ['12 to 20', '24 to 32', '36 to 46', '50 and more'];

for (const lvl of getRingsCourse('gauntlet')) {
  const world = worlds[Math.floor((lvl.number - 1) / 5)];
  {
    const beams = lvl.hazards.filter((h) => h.role === 'beam');
    const rotors = lvl.hazards.filter((h) => h.role === 'rotor');
    world.load += lvl.rings.filter((r) => beams.some((h) => dist(h.center, r.center) < r.radius)).length + lvl.hazards.filter((h) => h.role === 'hammer').length + rotors.length;
    if (rotors.some((h) => lvl.surfaces.some((s) => s.role === 'tube' && sampleSurface(s, h.center).edge === 0))) world.has.add('fan pipe');
    if (lvl.hazards.some((h) => h.role === 'hammer')) world.has.add('hammer');
    world.has.add('pad');
    for (const s of lvl.surfaces) {
      if (s.kind === 'quad' && s.role === 'floor' && s.n[1] < 0.995) world.has.add('slope');
      if (s.role === 'ramp') world.has.add('launch ramp');
      if (s.role === 'wall') world.has.add('wall');
      if (s.role === 'panel') world.has.add('panel');
      if (s.role === 'tube') world.has.add('pipe');
      if (s.kind === 'arc' && s.role === 'curve') world.has.add(Math.abs(s.axis[1]) > 0.99 ? 'turning wall' : 'cove or arch');
    }
  }
  if (lvl.number < fromLevel || lvl.number > toLevel) continue;
  const i = lvl.number - 1;
  const bad: string[] = [];
  const c = lvl.rings.map((r) => r.center);

  // What it is made of.
  const pipes: Surface[][] = [];
  lvl.surfaces.forEach((s, k) => {
    if (s.role !== 'tube') return;
    if (k > 0 && lvl.surfaces[k - 1].role === 'tube') pipes[pipes.length - 1].push(s);
    else pipes.push([s]);
  });
  const roles = new Map<string, number>();
  for (const s of lvl.surfaces) if (s.role !== 'tube') roles.set(s.role, (roles.get(s.role) ?? 0) + 1);
  if (pipes.length) roles.set('pipe', pipes.length);
  const beams = lvl.hazards.filter((h) => h.role === 'beam');
  const barred = lvl.rings.filter((r) => beams.some((h) => dist(h.center, r.center) < r.radius));
  const hammers = lvl.hazards.filter((h) => h.role === 'hammer').length;
  const rotors = lvl.hazards.filter((h) => h.role === 'rotor');
  const fanPipes = pipes.filter((p) => rotors.some((h) => p.some((s) => sampleSurface(s, h.center).edge === 0))).length;

  // Its platforms, by kind: what the car drives on. They are the path, not obstacles (a panel is not one, nor a ramp's flat run-in).
  const kinds = new Map<string, number>();
  const addKind = (k: string, n = 1) => kinds.set(k, (kinds.get(k) ?? 0) + n);
  if (pipes.length) addKind('pipe', pipes.length);
  for (const s of lvl.surfaces) {
    if (s.role === 'ramp') addKind('launch ramp');
    else if (s.role === 'wall') addKind('wall');
    else if (s.role === 'ceiling') addKind('roof');
    else if (s.kind === 'quad' && s.role === 'floor' && s.n[1] < 0.995) addKind('slope');
    else if (s.kind === 'arc' && s.role === 'curve') addKind(Math.abs(s.axis[1]) > 0.99 ? 'turning wall' : 'cove or arch');
  }
  const platforms = [...kinds.values()].reduce((n, k) => n + k, 0);

  // The rules.
  const wantPlatforms = i < 10 ? 6 : 8;
  if (platforms < wantPlatforms) bad.push(`${platforms} platforms (${wantPlatforms} and more)`);
  if (kinds.size < 4) bad.push(`${kinds.size} kinds of platform (four and more of: launch ramp, slope, wall, turning wall, cove or arch, roof, pipe)`);
  if (lvl.rings.length !== 40) bad.push(`${lvl.rings.length} rings, not 40`);
  if (!lvl.hazards.length) bad.push('no hazard at all (every level has one, the first too)');
  if (i >= 15 && hammers < 1) bad.push('no hammer (one and more from level 16)');
  if (i >= 18 && hammers < 3) bad.push(`${hammers} hammers (three and more in levels 19 and 20)`);
  if (i >= 18 && pipes.length < 2) bad.push(`${pipes.length} pipes (two and more in levels 19 and 20)`);
  for (const h of rotors) if (!lvl.surfaces.some((s) => s.role === 'tube' && sampleSurface(s, h.center).edge === 0)) bad.push('a rotor outside a pipe');
  const wantBars = i < 5 ? 1 : i < 10 ? 2 : 3;
  if (barred.length < wantBars) bad.push(`${barred.length} barred rings (${wantBars} and more)`);
  if (beams.length !== barred.length * 2) bad.push('a beam that belongs to no ring');
  for (const r of barred) {
    if (r.isCheckpoint) bad.push(`ring ${r.index} is barred and is the level's last`);
    for (const s of lvl.surfaces) {
      const q = sampleSurface(s, r.center);
      if (Math.hypot(q.d, q.edge) <= 60) bad.push(`barred ring ${r.index} is within 60 of a ${s.role}`);
    }
  }
  const gaps = c.slice(1).map((q, k) => dist(q, c[k]));
  const sorted = [...gaps].sort((x, y) => x - y);
  if (sorted[0] < 40) bad.push(`rings ${gaps.indexOf(sorted[0])} and ${gaps.indexOf(sorted[0]) + 1} are ${sorted[0].toFixed(0)} apart (40 and more)`);
  if (sorted[sorted.length >> 1] < 80) bad.push(`the usual gap between rings is ${sorted[sorted.length >> 1].toFixed(0)} (80 and more)`);
  const span = (k: number) => Math.max(...c.map((q) => q[k])) - Math.min(...c.map((q) => q[k]));
  if (span(0) <= 300) bad.push(`only ${span(0).toFixed(0)} wide (more than 300)`);
  if (span(1) <= 30) bad.push(`only ${span(1).toFixed(0)} of height (more than 30)`);
  for (let a = 0; a < c.length; a++) for (let b = a + 4; b < c.length; b++) {
    if (Math.abs(c[a][1] - c[b][1]) < 40 && dist(c[a], c[b]) <= 145) bad.push(`rings ${a} and ${b} are ${dist(c[a], c[b]).toFixed(0)} apart and ${Math.abs(c[a][1] - c[b][1]).toFixed(0)} in height: the line comes back through itself`);
  }
  // Every roof has its panel.
  for (const s of lvl.surfaces) {
    let top: Vec3, down: Vec3;
    if (s.kind === 'quad') {
      if (s.role !== 'ceiling') continue;
      top = s.center; down = s.n;
    } else {
      if (s.role !== 'curve') continue;
      const e1: Vec3 = [s.axis[1] * s.e0[2] - s.axis[2] * s.e0[1], s.axis[2] * s.e0[0] - s.axis[0] * s.e0[2], s.axis[0] * s.e0[1] - s.axis[1] * s.e0[0]];
      const a = s.sweep / 2;
      const out: Vec3 = [s.e0[0] * Math.cos(a) + e1[0] * Math.sin(a), s.e0[1] * Math.cos(a) + e1[1] * Math.sin(a), s.e0[2] * Math.cos(a) + e1[2] * Math.sin(a)];
      if (out[1] < 0.95) continue;
      top = [s.origin[0] + out[0] * s.radius, s.origin[1] + out[1] * s.radius, s.origin[2] + out[2] * s.radius];
      down = [-out[0], -out[1], -out[2]];
    }
    const has = lvl.surfaces.some((q) => {
      if (q.kind !== 'quad' || q.role !== 'panel') return false;
      const rel = [q.center[0] - top[0], q.center[1] - top[1], q.center[2] - top[2]];
      const o = rel[0] * down[0] + rel[1] * down[1] + rel[2] * down[2];
      return o > 0 && Math.hypot(rel[0] - down[0] * o, rel[1] - down[1] * o, rel[2] - down[2] * o) < 3;
    });
    if (!has) bad.push(`a ${s.role === 'ceiling' ? 'ceiling' : 'arch'} with no panel under it (pass block: true)`);
  }
  // Every wall and every turning wall has its panel: its near edge stands a slot off the face.
  for (const h of lvl.surfaces) {
    if (!(h.role === 'wall' || (h.kind === 'arc' && h.role === 'curve' && Math.abs(h.axis[1]) > 0.99))) continue;
    const has = lvl.surfaces.some((q) => {
      if (q.kind !== 'quad' || q.role !== 'panel' || !q.arrow) return false;
      const at = sampleSurface(h, [q.center[0] + q.arrow[0] * q.halfV, q.center[1] + q.arrow[1] * q.halfV, q.center[2] + q.arrow[2] * q.halfV]);
      return at.edge < 1 && at.d > 0 && at.d < 14;
    });
    if (!has) bad.push(`a ${h.role === 'wall' ? 'wall' : 'turning wall'} with no panel beside it (block: false leaves it off)`);
  }
  // The written line: inside the leash, clear of every slab, through every ring.
  const line = gauntletLine(lvl.number);
  let ring = 0;
  let anchor: Vec3 = lvl.spawnPos;
  const lineBad = new Set<string>();
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k];
    const steps = Math.max(1, Math.ceil(dist(a, b) / 4));
    for (let j = 1; j <= steps; j++) {
      const p: Vec3 = [a[0] + (b[0] - a[0]) * j / steps, a[1] + (b[1] - a[1]) * j / steps, a[2] + (b[2] - a[2]) * j / steps];
      const q: Vec3 = [a[0] + (b[0] - a[0]) * (j - 1) / steps, a[1] + (b[1] - a[1]) * (j - 1) / steps, a[2] + (b[2] - a[2]) * (j - 1) / steps];
      if (ring < lvl.rings.length) {
        const target = lvl.rings[ring].center;
        if (distToSegment(p, anchor, target) >= RING_GEOM.offCourseDist - 25) lineBad.add(`the line strays ${distToSegment(p, anchor, target).toFixed(0)} from the way to ring ${ring} (under ${RING_GEOM.offCourseDist - 25})`);
        if (dist(p, target) < 1) { anchor = target; ring++; }
      }
      for (const s of lvl.surfaces) {
        const at = sampleSurface(s, p);
        if (at.edge !== 0) continue;
        if (!(at.d > 0 || at.d < -1.2)) lineBad.add(`the line runs inside a ${s.role} before ring ${ring}`);
        const before = sampleSurface(s, q);
        if (before.edge === 0 && (before.d > 0) !== (at.d > 0)) lineBad.add(`the line goes through a ${s.role} before ring ${ring}`);
      }
    }
  }
  bad.push(...lineBad);
  if (ring !== lvl.rings.length) bad.push(`the line passes ${ring} of the rings`);
  for (const r of lvl.rings) {
    const gate = lvl.hazards.some((h) => h.role === 'beam' && dist(h.center, r.center) < 12);
    for (const h of lvl.hazards) {
      if (gate && h.role === 'beam') continue;
      const reach = hazardReach(h);
      if (dist(r.center, reach.center) - reach.radius <= 8) bad.push(`ring ${r.index} is within 8 of a ${h.role}`);
    }
    for (const s of lvl.surfaces) {
      const at = sampleSurface(s, r.center);
      if (at.edge === 0 && s.role !== 'tube' && Math.abs(at.d) <= 8) bad.push(`ring ${r.index} is within 8 of a ${s.role}`);
    }
  }

  // In Endless the level starts where the one before it ended, at the first level's height, whatever it is
  // lifted to on its own: its rings and pads have to clear the floor from there.
  {
    const joined = getEndlessCourse('gauntlet')[lvl.number - 1];
    const lowRing = Math.min(...joined.rings.map((r) => r.center[1] - r.radius)) - RING_GEOM.waterY;
    const lowPad = Math.min(...joined.platforms.map((q) => q.surfaceY)) - RING_GEOM.waterY;
    if (lowRing <= 10) bad.push(`in Endless a ring comes down to ${lowRing.toFixed(0)} over the floor (more than 10)`);
    if (lowPad <= 20) bad.push(`in Endless a pad comes down to ${lowPad.toFixed(0)} over the floor (more than 20)`);
  }

  let length = 0;
  for (let k = 1; k < line.length; k++) length += dist(line[k - 1], line[k]);
  // How the level moves: its heading and height at each ring.
  const headings = c.slice(1).map((q, k) => Math.atan2(-(q[0] - c[k][0]), q[2] - c[k][2]) * DEG);
  let turned = 0, reversals = 0, lastSign = 0;
  for (let k = 1; k < headings.length; k++) {
    let d = headings[k] - headings[k - 1];
    d = ((d + 540) % 360) - 180;
    turned += Math.abs(d);
    const sign = Math.abs(d) < 4 ? 0 : Math.sign(d);
    if (sign && lastSign && sign !== lastSign) reversals++;
    if (sign) lastSign = sign;
  }
  const ys = c.map((q) => q[1]);
  let climbs = 0, upDown = 0, lastDir = 0;
  for (let k = 1; k < ys.length; k++) {
    const d = ys[k] - ys[k - 1];
    if (d > 0) climbs += d;
    const dir = Math.abs(d) < 3 ? 0 : Math.sign(d);
    if (dir && lastDir && dir !== lastDir) upDown++;
    if (dir) lastDir = dir;
  }
  console.log(`L${lvl.number} ${lvl.title.en}: ${platforms} platforms (${[...kinds].map(([r, n]) => `${n} ${r}`).join(', ')}), ${roles.get('panel') ?? 0} panels | obstacles: ${barred.length} barred, ${hammers} hammers, ${rotors.length} fan bars in ${fanPipes} pipes`);
  console.log(`  ${span(0).toFixed(0)} wide, ${span(2).toFixed(0)} long, heights ${Math.min(...ys).toFixed(0)} to ${Math.max(...ys).toFixed(0)}, line ${length.toFixed(0)} | turns ${turned.toFixed(0)}° in all, ${reversals} changes of side | ${climbs.toFixed(0)} climbed, ${upDown} changes of up and down`);
  if (listRings) {
    c.forEach((q, k) => {
      const turn = k > 1 ? (((headings[k - 1] - headings[k - 2] + 540) % 360) - 180) : 0;
      console.log(`    ring ${String(k).padStart(2)}: ${q.map((x) => x.toFixed(0).padStart(6)).join(' ')}  gap ${k ? gaps[k - 1].toFixed(0).padStart(4) : '   -'}  turn ${turn.toFixed(0).padStart(4)}°  dy ${k ? (ys[k] - ys[k - 1]).toFixed(0).padStart(4) : '   -'}  r ${lvl.rings[k].radius.toFixed(1)}${barred.includes(lvl.rings[k]) ? '  barred' : ''}`);
    });
  }
  console.log(bad.length ? `  BREAKS: ${[...new Set(bad)].join('; ')}` : '  keeps every rule');
}

// World by world: every world has every obstacle and every kind of platform, and each carries more than the one before.
worlds.forEach((w, k) => {
  const missing = WORLD_NEEDS.filter((n) => !w.has.has(n));
  const more = k === 0 || w.load > worlds[k - 1].load;
  console.log(`World ${k + 1} (levels ${k * 5 + 1} to ${k * 5 + 5}): load ${w.load} (meant: ${WORLD_LOAD[k]})${more ? '' : ' NOT MORE THAN THE WORLD BEFORE'}${missing.length ? ` | MISSING: ${missing.join(', ')}` : ' | has every obstacle and platform'}`);
});
