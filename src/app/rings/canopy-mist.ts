import * as THREE from 'three';
import type { RingsLevel } from '../../core/rings/index.ts';
import { hash } from './gauntlet-meadow.ts';
import type { Beside } from './gauntlet-scenery.ts';
import { way } from './rings-cavern.ts';
import { RINGS_THEMES, dist3Segment, ropeWays } from './rings-themes.ts';

/**
 * The mist under the Jungle's canopy. Nothing is seen of what its vines and clumps of leaves hang from: each goes up
 * into thick mist, and more of it lies between them, over the course, paler below and as dark as the sky above.
 * It is always there, whatever the mist on the floor is set to: without it things would hang from nothing.
 */

export const CANOPY_MIST = 'canopy-mist';
/** The side of the grid the mist between the hanging things is laid by, how far from the rings it reaches, and how high over them it lies (u). */
const FILL = { cell: 150, out: 300, over: 112, rise: 60 };
/** The sizes tried for the mist round a hanging thing's top, biggest first, and how far it keeps from a car's way (u). */
const SIZES = [1, 0.8, 0.62, 0.48, 0.36], CLEAR = 4;
/** What shows of it from below. */
const LIT = 0x294233;

const VERTEX = /* glsl */`
#include <fog_pars_vertex>
varying float vUp;
varying vec3 vBall;
varying vec3 vEye;
varying vec3 vSight;
varying vec2 vFlat;
void main() {
  mat3 about = mat3( instanceMatrix );
  vec4 here = modelMatrix * instanceMatrix * vec4( position, 1.0 );
  vUp = position.y;
  vEye = cameraPosition - here.xyz;
  // Where it is and which way the eye lies, as if the lump were a ball.
  vBall = position;
  vSight = ( vEye * about ) / vec3( dot( about[0], about[0] ), dot( about[1], about[1] ), dot( about[2], about[2] ) );
  vFlat = here.xz;
  vec4 mvPosition = viewMatrix * here;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAGMENT = /* glsl */`
#include <fog_pars_fragment>
uniform vec3 lit;
uniform vec3 dark;
varying float vUp;
varying vec3 vBall;
varying vec3 vEye;
varying vec3 vSight;
varying vec2 vFlat;
void main() {
  // As thick as the eye has of it to look through, so it has no outline, and ragged toward its edge; and it opens before a car that flies up to it.
  vec3 sight = normalize( vSight );
  float along = dot( vBall, sight ), deep = sqrt( max( 0.0, 1.0 - dot( vBall, vBall ) + along * along ) );
  float rag = sin( vFlat.x * 0.11 + 1.7 * sin( vFlat.y * 0.07 ) ) * sin( vFlat.y * 0.13 + 1.3 * sin( vFlat.x * 0.05 ) );
  float thick = smoothstep( 0.14, 0.68, deep + 0.16 * rag );
  gl_FragColor = vec4( mix( lit, dark, smoothstep( -0.9, 0.5, vUp ) ), 0.97 * thick * step( 0.001, deep ) * smoothstep( 14.0, 60.0, length( vEye ) ) );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

let puff: THREE.BufferGeometry | null = null, shared: THREE.ShaderMaterial | null = null;
function puffGeometry(): THREE.BufferGeometry {
  if (puff) return puff;
  // A hull of few faces round a ball 1 across its half: what is seen is the ball, worked out for each point (FRAGMENT), so no edge of the hull shows.
  const at: number[] = [], sides = 8, wide = 1 / Math.cos(Math.PI / sides), half = 0.5, tip = 1.25;
  const rim = (k: number, y: number): number[] => { const a = (k / sides) * Math.PI * 2; return [Math.cos(a) * wide, y, Math.sin(a) * wide]; };
  for (let k = 0; k < sides; k++) {
    const a = rim(k, -half), b = rim(k + 1, -half), c = rim(k, half), d = rim(k + 1, half);
    for (const p of [[0, -tip, 0], a, b, a, c, b, b, c, d, c, [0, tip, 0], d]) at.push(...p);
  }
  puff = new THREE.BufferGeometry();
  puff.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  puff.userData.shared = true;
  return puff;
}
function mistMaterial(): THREE.ShaderMaterial {
  if (shared) return shared;
  shared = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), lit: { value: new THREE.Color(LIT) }, dark: { value: new THREE.Color(RINGS_THEMES.jungle.sky) } },
  });
  shared.userData.shared = true;
  return shared;
}

/** The mist over `level`: round the top of everything that hangs there, and between. */
export function addCanopyMist(level: RingsLevel, target: THREE.Group, beside: Beside | null): void {
  const levels = [beside?.before, level, beside?.after].filter((l): l is RingsLevel => !!l), ways = ropeWays(levels);
  /** Whether mist this wide and this high keeps out of every car's way: it is taken for a ball, drawn out to its width. */
  const clear = (x: number, y: number, z: number, wide: number, high: number): boolean => ways.every((w) => {
    const k = high / wide, flat = (p: readonly number[]): number[] => [(p[0] - x) * k, p[1] - y, (p[2] - z) * k];
    return dist3Segment([0, 0, 0], flat(w.from), flat(w.to)) > high + w.hole * 0.8 + CLEAR;
  });
  const all: [x: number, y: number, z: number, wide: number, high: number, turn: number][] = [];
  const about = (top: readonly number[], r: number): void => {
    const wide = r * 2 + 20, high = Math.max(17, r * 0.7), size = SIZES.find((k) => clear(top[0], top[1] - high * k * 0.08, top[2], wide * k, high * k)) ?? SIZES[SIZES.length - 1]; // the least of it always: nothing hangs from nothing, and it opens before a car
    all.push([top[0], top[1] - high * size * 0.08, top[2], wide * size, high * size, top[0]]);
  };
  for (const p of level.props) if (p.hanging) about(p.pos, p.radius);
  for (const o of level.obstacles) if (o.hanging) about(o.base, o.baseRadius * 1.7);

  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const r of level.rings) { x0 = Math.min(x0, r.center[0]); x1 = Math.max(x1, r.center[0]); z0 = Math.min(z0, r.center[2]); z1 = Math.max(z1, r.center[2]); }
  // By the grid of the world: each place belongs to the level whose ring is nearest it.
  for (let i = Math.floor((x0 - FILL.out) / FILL.cell); i * FILL.cell < x1 + FILL.out; i++) for (let j = Math.floor((z0 - FILL.out) / FILL.cell); j * FILL.cell < z1 + FILL.out; j++) {
    const n = i * 31.7 + j * 11.1, x = (i + 0.15 + hash(n + 1) * 0.7) * FILL.cell, z = (j + 0.15 + hash(n + 2) * 0.7) * FILL.cell, w = way(levels, x, z);
    if (w.of !== level || w.d > FILL.out || hash(n + 3) > 0.9) continue;
    const wide = 90 + hash(n + 4) * 50, high = 20 + hash(n + 5) * 12, y = w.top + FILL.over + hash(n + 6) * FILL.rise;
    if (clear(x, y, z, wide, high)) all.push([x, y, z, wide, high, n]);
  }
  if (!all.length) return;
  const mesh = new THREE.InstancedMesh(puffGeometry(), mistMaterial(), all.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  all.forEach(([x, y, z, wide, high, turn], i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(wide, high, wide * (0.75 + hash(turn + 8) * 0.25)))));
  mesh.name = CANOPY_MIST;
  mesh.renderOrder = 1.6;
  target.add(mesh);
}
