import * as THREE from 'three';
import { RING_GEOM } from '../../core/rings/index.ts';
import { roundNoise } from './mid-shapes.ts';

/**
 * The sea at the shore of the Beach's islets: shallow water that clears the nearer it is to the sand and melts into
 * the sea, and a line of foam that runs up the shore and draws back, leaving lace behind it. It starts where each
 * ground really meets the water, so it follows its outline.
 */

export const SURF = 'shore-surf';
/** How many steps round an islet, how far the shallows go out from its shore, and how far under it they start (an islet is 1 across). */
const STEPS = 28, OUT = 0.23, UNDER = 0.07;
/** How high over the floor the water of the shallows lies (u), and the height on a ground where it meets it (an islet is 1 across). */
const LIES = 0.3, MEETS = 0.006;
const FOAM = 0xf1fbf8, SHALLOW = 0x5cc3c4;
/** As fast as the waves further out (tide-mist.ts), so the foam comes in with them. */
const PACE = 0.55;

/** How far from its middle a ground meets the water, in each of `STEPS` directions. */
export function waterline(g: THREE.BufferGeometry, height = MEETS): number[] {
  const at = g.getAttribute('position'), index = g.getIndex(), count = index ? index.count : at.count, cut: [number, number, number, number][] = [];
  const point = (i: number): [number, number, number] => { const k = index ? index.getX(i) : i; return [at.getX(k), at.getY(k), at.getZ(k)]; };
  for (let i = 0; i < count; i += 3) {
    const tri = [point(i), point(i + 1), point(i + 2)], ends: [number, number][] = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      if ((a[1] < height) === (b[1] < height)) continue;
      const t = (height - a[1]) / (b[1] - a[1]);
      ends.push([a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t]);
    }
    if (ends.length === 2) cut.push([...ends[0], ...ends[1]]);
  }
  const line = Array.from({ length: STEPS }, (_, k) => {
    const a = (k / STEPS) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    let far = 0;
    for (const [x0, z0, x1, z1] of cut) {
      const side0 = x0 * s - z0 * c, side1 = x1 * s - z1 * c;
      if (side0 * side1 > 0 || side0 === side1) continue;
      const t = side0 / (side0 - side1);
      far = Math.max(far, (x0 + (x1 - x0) * t) * c + (z0 + (z1 - z0) * t) * s);
    }
    return far || 0.46;
  });
  // The sea rounds what it runs along: no corner of a rock makes a corner in the foam.
  const near = (r: number[], k: number, by: number): number => r[(k + by + STEPS) % STEPS];
  const wide = line.map((r, k) => Math.max(r, near(line, k, -1), near(line, k, 1)));
  return wide.map((r, k) => (near(wide, k, -2) + 2 * near(wide, k, -1) + 2 * r + 2 * near(wide, k, 1) + near(wide, k, 2)) / 8);
}

const VERTEX = /* glsl */`
#include <fog_pars_vertex>
attribute vec2 shore; // how far out from the shore, and which way round
varying vec3 vShore;
void main() {
  vec4 here = modelMatrix * instanceMatrix * vec4( position, 1.0 );
  here.y = ${(RING_GEOM.waterY + LIES).toFixed(2)};
  // And a number of the islet's own, by where it stands: no two shores keep time.
  vShore = vec3( shore, mod( dot( instanceMatrix[3].xz, vec2( 0.37, 0.23 ) ), 6.2832 ) );
  vec4 mvPosition = viewMatrix * here;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAGMENT = /* glsl */`
#include <fog_pars_fragment>
uniform float time;
uniform vec3 foam;
uniform vec3 shallow;
varying vec3 vShore;
void main() {
  float out_ = vShore.x, round_ = vShore.y, own = vShore.z;
  float uneven = 0.09 * sin( round_ * 5.0 + own ) + 0.05 * sin( round_ * 11.0 - own * 2.0 ) + 0.03 * sin( round_ * 23.0 + own * 3.0 );
  float swell = sin( time * ${PACE.toFixed(2)} + own + 0.8 * sin( round_ + own ) );
  // The foam's front, its lace back to the shore, and a thinner line further out that is broken here and there.
  float front = 0.36 + 0.13 * swell + uneven;
  float line = smoothstep( front - 0.26, front - 0.06, out_ ) * ( 1.0 - smoothstep( front, front + 0.07, out_ ) );
  float lace = ( 1.0 - smoothstep( 0.0, front, out_ ) ) * ( 0.62 - 0.2 * swell );
  float next = 0.72 - 0.1 * swell + uneven * 1.3;
  float second = ( 1.0 - smoothstep( 0.0, 0.07, abs( out_ - next ) ) ) * 0.5 * smoothstep( -0.2, 0.6, sin( round_ * 3.0 + own * 1.7 ) );
  float white = clamp( max( line, lace ) + second, 0.0, 1.0 );
  float clear_ = 0.5 * pow( clamp( 1.0 - out_, 0.0, 1.0 ), 1.6 );
  float all = max( white * 0.94, clear_ ) * ( 1.0 - smoothstep( 0.85, 1.0, out_ ) );
  gl_FragColor = vec4( mix( shallow, foam, white ), all );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

let shared: THREE.ShaderMaterial | null = null;
function surfMaterial(): THREE.ShaderMaterial {
  if (shared) return shared;
  shared = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), time: { value: 0 }, foam: { value: new THREE.Color(FOAM) }, shallow: { value: new THREE.Color(SHALLOW) } },
  });
  shared.userData.shared = true;
  return shared;
}
/** Moves the foam of every shore to where it is at `timeSec`. */
export function moveSurf(timeSec: number): void { if (shared) shared.uniforms.time.value = timeSec; }

const made = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** The water round a ground, drawn at the ground's own size: from a little under its shore to where it is all sea. */
function shoreOf(ground: THREE.BufferGeometry): THREE.BufferGeometry {
  let g = made.get(ground);
  if (g) return g;
  const line = waterline(ground), at: number[] = [], shore: number[] = [], index: number[] = [];
  for (let k = 0; k <= STEPS; k++) {
    const turn = k / STEPS, a = turn * Math.PI * 2, r = line[k % STEPS], wide = OUT * (0.75 + 0.5 * roundNoise(turn, 7, 3));
    for (const [far, out] of [[r - UNDER, -UNDER / wide], [r + wide, 1]]) { at.push(Math.cos(a) * far, 0, Math.sin(a) * far); shore.push(out, a); }
    if (k < STEPS) index.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3);
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('shore', new THREE.Float32BufferAttribute(shore, 2));
  g.setIndex(index);
  g.userData.shared = true;
  made.set(ground, g);
  return g;
}

/** The sea round every copy of a ground that stands in it, in one draw. */
export function addSurf(ground: THREE.BufferGeometry, places: readonly THREE.Matrix4[], target: THREE.Group): void {
  if (!places.length) return;
  const mesh = new THREE.InstancedMesh(shoreOf(ground), surfMaterial(), places.length);
  places.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.name = SURF;
  mesh.renderOrder = 1.4; // under the waves that wash over it
  target.add(mesh);
}
