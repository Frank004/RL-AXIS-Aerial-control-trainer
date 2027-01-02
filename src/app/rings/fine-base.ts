import * as THREE from 'three';
import type { RingsMapId } from '../../core/rings/index.ts';
import { gradedByMap } from '../grade.ts';
import { mix, type PropModel, type RGB, type V3, type WorldKit } from './rings-props.ts';
import { Form, darken, formMaterial, geo, lathe, lighten, tube } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import type { IsleSpec } from './rings-isles.ts';

/**
 * What the new models of every generated map are made with (fine-kit.ts and the files beside it):
 * the measure a model is kept in, the one material a map's models share, and the few shapes more
 * than one map uses.
 */

export const TAU = Math.PI * 2;

export interface ModelOpts {
  /** The model hangs: it is drawn from 0 down to `-H`, and there is no ground under it to close its corners in. */
  hang?: boolean;
  /** What glows, added after the shade is painted: a face that lights itself is not darkened by the hollow it lies in. */
  glow?: (f: Form) => void;
  /** The share of light a closed-in corner loses (0.55 when not given). */
  occlusion?: number;
}

/** A model in a prop's own measure: `S` units across its footprint's radius and `H` tall as drawn, one by one as kept. */
export function model(S: number, H: number, cell: number, make: (f: Form) => void, o: ModelOpts = {}): THREE.BufferGeometry {
  const f = new Form();
  make(f);
  // The sun's side is not painted in: a model is turned any way round where it stands.
  f.bake({ cell, occlusion: o.occlusion ?? 0.55, shadow: 0, floor: o.hang ? undefined : 0 });
  o.glow?.(f);
  const g = f.build();
  g.scale(1 / S, 1 / H, 1 / S);
  g.userData.shared = true; // kept for the session: a level that is put away must leave it be
  return g;
}

/**
 * What a map's lit faces add to the shader, after the share of its own colour every face shows. The Fire's lava
 * and the Caves' crystals and caps are told from rock by their colour alone, as in the first models, so a map's
 * models stay one material and one draw a model.
 */
const GLOW: Partial<Record<RingsMapId, string>> = {
  fire: '\n\ttotalEmissiveRadiance += vColor.rgb * smoothstep( 0.55, 0.85, vColor.r ) * 1.5;',
  caves: '\n\tfloat _cMax = max( vColor.r, max( vColor.g, vColor.b ) );\n\tfloat _cMin = min( vColor.r, min( vColor.g, vColor.b ) );\n\ttotalEmissiveRadiance += vColor.rgb * smoothstep( 0.30, 0.62, _cMax - _cMin ) * 1.05;',
};
/** The light a map's own air lends every face, as in its first models. */
const AIR: Partial<Record<RingsMapId, [number, number]>> = { ice: [0x0a2a40, 0.5], caves: [0x110c21, 0.45], jungle: [0x0c1a0a, 0.35] };

/** The one material of a map's new models: the Gauntlet's, with the map's own air and glow. */
export function fineMaterial(mapId: RingsMapId): THREE.Material {
  const base = formMaterial(), glow = GLOW[mapId], air = AIR[mapId];
  if (!glow && !air) return base;
  const mat = gradedByMap(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  if (air) { mat.emissive.setHex(air[0]); mat.emissiveIntensity = air[1]; }
  if (glow) {
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * 0.2;' + glow);
    };
    mat.customProgramCacheKey = () => `fine-glow-${mapId}`;
  } else {
    // The same words as the Gauntlet's material, so the two are one program.
    mat.onBeforeCompile = base.onBeforeCompile;
  }
  mat.userData.shared = true;
  return mat;
}

export type Make = () => THREE.BufferGeometry;
export interface PropSpec extends Omit<PropModel, 'geometry'> { make: Make }
/** A map's new models, each still to be made: a kit is made a model at a time (`fineKitSlices`). */
export interface KitSpec {
  props: PropSpec[];
  ceilingProps?: PropSpec[];
  scatter: Make;
  obstacles: Make[];
  hangingObstacles?: Make[];
  hanger?: Make;
  hangerOver?: number;
  hangerGirth?: number;
  heads?: Make[];
  ropes?: WorldKit['ropes'];
  isles?: IsleSpec;
  /** The material, when it is not the new models' own (`fineMaterial`): a kit that keeps some of its first models keeps theirs. */
  material?: () => THREE.Material;
}

/**
 * A round timber from `a` to `b` with both cut ends closed. The ends are the tube itself drawn in to a point a hair
 * past each end, so they face outward like its sides: the `caps` of `tube` face inward and are not seen.
 */
export function timber(f: Form, a: V3, b: V3, r0: number, r1: number, sides: number, bark: (n: V3, t: number) => RGB, cut: RGB, heart: RGB = cut): void {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e = 0.004;
  const a0: V3 = [a[0] - d[0] * e, a[1] - d[1] * e, a[2] - d[2] * e], b1: V3 = [b[0] + d[0] * e, b[1] + d[1] * e, b[2] + d[2] * e];
  const at = (t: number): number => Math.round(t * 5);
  tube(f, [a0, a, a, b, b, b1], (t) => [0, r0, r0, r1, r1, 0][at(t)], sides, (t, n) => (at(t) < 2 || at(t) > 3 ? (at(t) === 0 || at(t) === 5 ? heart : cut) : bark(n, at(t) === 2 ? 0 : 1)), { faceted: true });
}

/** A stone of few, big faces between two colours, `cap` on what looks up (moss, snow, ash) when given. Its foot is sunk a little. */
export function rock(f: Form, x: number, y: number, z: number, rx: number, ry: number, rz: number, seed: number, lo: RGB, hi: RGB, o: { detail?: number; cap?: RGB; capFrom?: number; rough?: number } = {}): void {
  const tone = 0.75 + hash(seed) * 0.25, capFrom = o.capFrom ?? 0.55;
  geo(f, [x, y + ry * 0.55, z], rx, ry, rz, o.detail ?? 0, (v) => (o.cap && v > capFrom ? o.cap : mix(lo, hi, (0.4 + 0.6 * (v * 0.5 + 0.5)) * tone)), { yaw: seed * 1.7, rough: o.rough ?? (o.detail ? 0.24 : 0.3), from: -0.62 });
}

/**
 * A crystal: a six-sided shaft from `a` toward `b` that ends in a point, closed at its foot. Its sides take turns
 * between the deep colour and the clear one, and the point is paler, or of the colour `end`.
 */
export function crystal(f: Form, a: V3, b: V3, r: number, deep: RGB, clear: RGB, sides = 6, point = 0.22, end?: RGB): void {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const at = (t: number): V3 => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
  const tip = end ?? lighten(clear, 0.35);
  // Four places along it: the closed foot, the shaft's two ends, and the point.
  const k = (t: number): number => Math.round(t * 3);
  tube(f, [at(-0.004), a, at(1 - point), b], (t) => [0, r, r * 0.86, 0][k(t)], sides, (t, n) => {
    const side = Math.round((Math.atan2(n[2], n[0]) / TAU) * sides + sides) % 3;
    return k(t) === 3 ? tip : k(t) === 0 ? darken(deep, 0.3) : mix(deep, clear, k(t) === 2 ? 0.5 + side / 4 : side / 2);
  }, { faceted: true });
}

/**
 * A spire that stands on the cone a car is stopped by: one across at its foot and 0.15 at its top, `H` tall as drawn,
 * never outside that cone. `rows` are the heights its outline turns at, `shape` what each side gives up of the cone
 * there (1 the cone itself), and `face` colours a face by its side, its row and its height.
 */
export function spire(f: Form, S: number, H: number, rows: readonly number[], sides: number, seed: number, shape: (a: number, y: number, row: number) => number, face: (side: number, row: number, y: number, half: number) => RGB, tip: RGB, o: { hang?: boolean; top?: number } = {}): void {
  const dir = o.hang ? -1 : 1, top = o.top ?? 1.04;
  const ring = rows.map((y) => ({ r: S * (1 - 0.85 * y), y: dir * y * H, c: tip }));
  // One that hangs is closed where it meets the roof: its hanger is left out where a car's way passes over it.
  const outline = o.hang ? [{ r: 0, y: -top * H, c: tip }, ...ring.reverse(), { r: 0, y: 0, c: tip }] : [...ring, { r: 0, y: top * H, c: tip }];
  const n = rows.length;
  lathe(f, outline, sides, {
    turn: seed,
    faceted: true,
    shape: (a, _y, i) => { const row = o.hang ? n - i : i; return row < 0 || row >= n ? 1 : Math.min(1, shape(a, rows[row], row)); },
    face: (_c, side, row, half) => { const at = o.hang ? n - 1 - row : row; const y = rows[Math.max(0, Math.min(n - 1, at))]; return vary(face(side, Math.max(0, at), y, half), 0.05, seed + side * 5 + row * 11 + half); },
  });
}
