import * as THREE from 'three';
import { RING_GEOM, type RingsMapId } from '../../core/rings/index.ts';
import { roundNoise } from './mid-shapes.ts';

/**
 * Mist lying on the floor in banks, in the maps that have it: low heaps of faint flat faces,
 * solid in the middle and soft at the edge, in one draw. Each bank has a place of its own in the world, repeated every `SPAN`, so the mist stays
 * where it is as the car passes and there is always some ahead; a bank is gone before it is far
 * enough to be moved to the other side, and clears ahead of the car as mist does.
 */

/** How many banks, and the side of the square of world they are spread over (u). */
const BANKS = 96, SPAN = 860;
/** Where a bank fades out with distance, and where it clears as the car comes to it (u): it lies out at the middle distance, among the islets and along the land, and the floor by the course is clear. */
const FAR = [310, 420] as const, NEAR = [110, 205] as const;
/** The highest a bank gets (u): under the lowest pad, so none comes up through one. */
export const MIST_TOP = 6.5;

/** The maps with mist on their floor: the colour of its tops and of its sides, and how solid it is. */
const LOOKS: Partial<Record<RingsMapId, { top: number; side: number; solid: number }>> = {
  ice: { top: 0xdcecfb, side: 0x8fb0d4, solid: 0.95 },
  fire: { top: 0xdba793, side: 0x854f44, solid: 0.95 },
  forest: { top: 0xa6c0b1, side: 0x587469, solid: 0.95 },
};
export const hasMist = (map: RingsMapId): boolean => !!LOOKS[map];

const fract = (v: number): number => v - Math.floor(v);
const hash = (n: number): number => fract(Math.sin(n * 127.1) * 43758.5453);

/** One heap of a bank: where its middle is, how wide and how high. The bank is about 1 across from its middle, and 1 high. */
const HEAPS = [[0, 0, 0.52, 1], [0.52, 0.16, 0.4, 0.7], [-0.5, -0.1, 0.43, 0.82], [0.24, -0.5, 0.34, 0.5], [-0.2, 0.52, 0.34, 0.54], [0.95, 0, 0.2, 0.34], [-0.94, 0.14, 0.2, 0.3]] as const;

/** A bank: its heaps as low domes of flat faces, open underneath, where the floor is. */
export function bankGeometry(): THREE.BufferGeometry {
  const at: number[] = [], round: number[] = [];
  HEAPS.forEach(([x, z, r, h], k) => {
    // Foot, shoulder and brow of the dome, the small ones without a brow; its top is one point.
    const sides = r > 0.38 ? 8 : 6, outline = r > 0.38 ? [[1, 0], [0.9, 0.52], [0.52, 0.9]] : [[1, 0], [0.74, 0.66]];
    const rows = outline.map(([out, up], j) => Array.from({ length: sides }, (_, i) => {
      const turn = (i + (j % 2) * 0.5) / sides, a = turn * Math.PI * 2, wide = r * out * (0.84 + 0.32 * roundNoise(turn, 4, k * 7 + 3));
      return [x + Math.cos(a) * wide, h * up * (0.92 + 0.16 * hash(k * 31 + j * 11 + i)), z + Math.sin(a) * wide];
    }));
    const put = (...p: number[][]): void => { for (const q of p) { at.push(...q); round.push((q[0] - x) / r, (q[1] / h) * 1.1, (q[2] - z) / r); } };
    for (let i = 0; i < sides; i++) {
      const n = (i + 1) % sides, last = rows[rows.length - 1];
      for (let j = 0; j + 1 < rows.length; j++) {
        const [a, b, c, d] = [rows[j][i], rows[j][n], rows[j + 1][i], rows[j + 1][n]];
        if (j % 2) put(a, c, d, a, d, b); else put(a, c, b, b, c, d);
      }
      put(last[i], [x, h, z], last[n]);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('dome', new THREE.Float32BufferAttribute(round, 3)); // which way the dome looks there, its faces aside
  g.computeVertexNormals(); // no points shared: every face is flat
  return g;
}

const f = (v: number): string => v.toFixed(2);
const VERTEX = /* glsl */`
attribute vec3 dome;
attribute vec4 place; // where it is in the square (x, z), and two numbers of its own
uniform float time;
uniform vec3 top;
uniform vec3 side;
uniform float solid;
varying vec4 vMist;
varying vec3 vRound;
varying vec3 vEye;
void main() {
  vec2 drift = vec2( 1.7, 0.9 ) * time * ( 0.6 + place.z );
  vec2 rel = mod( place.xy * ${f(SPAN)} + drift - cameraPosition.xz + ${f(SPAN / 2)}, ${f(SPAN)} ) - ${f(SPAN / 2)};
  vec3 middle = vec3( cameraPosition.x + rel.x, ${f(RING_GEOM.waterY)}, cameraPosition.z + rel.y );
  // It gathers in some places and leaves others clear: a bank swells out of the floor and sinks back into it.
  float gather = smoothstep( 0.16, 0.46, 0.5 + 0.5 * sin( middle.x * 0.023 + 1.3 * sin( middle.z * 0.011 ) ) * sin( middle.z * 0.019 + 0.7 ) + 0.25 * place.z );
  float turn = place.w * 6.2832, c = cos( turn ), s = sin( turn );
  mat3 about = mat3( c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c );
  float breath = 1.0 + 0.08 * sin( time * 0.5 + place.z * 40.0 + position.x * 3.0 );
  vec3 size = vec3( 30.0 + 26.0 * place.z, ${f(MIST_TOP)} * ( 0.6 + 0.32 * place.w ) * breath, 13.0 + 11.0 * fract( place.w * 7.3 ) );
  size *= vec3( 0.5 + 0.5 * gather, gather, 0.5 + 0.5 * gather );
  vec3 here = middle + about * ( position * size );
  vec3 face = normalize( about * ( normal / max( size, 0.01 ) ) );
  vRound = about * dome; // as if it were as high as it is wide: seen from low down it is still thick
  vEye = cameraPosition - here;
  float lit = clamp( face.y * 0.3 + normalize( vRound ).y * 0.35 + dot( face.xz, vec2( 0.3, 0.24 ) ) + position.y * 0.3, 0.0, 1.0 );
  // Thin at its foot, where it meets the floor; gone far away and close to the eye.
  float there = ( 1.0 - smoothstep( ${f(FAR[0])}, ${f(FAR[1])}, length( rel ) ) ) * smoothstep( ${f(NEAR[0])}, ${f(NEAR[1])}, distance( here, cameraPosition ) );
  vMist = vec4( mix( side, top, lit ), solid * there * smoothstep( 0.0, 0.3, gather ) * smoothstep( -0.04, 0.32, position.y ) );
  gl_Position = gather > 0.01 && there > 0.004 ? projectionMatrix * viewMatrix * vec4( here, 1.0 ) : vec4( 2.0, 2.0, 2.0, 1.0 );
}`;

const FRAGMENT = /* glsl */`
varying vec4 vMist;
varying vec3 vRound;
varying vec3 vEye;
void main() {
  // Soft where the heap turns away from the eye, so it has no hard outline, as a stone would.
  gl_FragColor = vec4( vMist.rgb, vMist.a * smoothstep( 0.0, 0.36, dot( normalize( vRound ), normalize( vEye ) ) ) );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class GroundMist {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    const g = new THREE.InstancedBufferGeometry(), bank = bankGeometry();
    g.setAttribute('position', bank.getAttribute('position'));
    g.setAttribute('normal', bank.getAttribute('normal'));
    g.setAttribute('dome', bank.getAttribute('dome'));
    g.instanceCount = BANKS;
    const place = new Float32Array(BANKS * 4);
    // Spread by a rule that leaves no holes and no rows, thicker in some places than in others.
    for (let i = 0; i < BANKS; i++) place.set([fract(0.5 + i * 0.7548776662), fract(0.5 + i * 0.5698402910), hash(i + 1), hash(i + 77)], i * 4);
    g.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
    this.material = new THREE.ShaderMaterial({
      // Its heaps add up where they cross: solid in the middle of a bank, thin round it.
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, top: { value: new THREE.Color() }, side: { value: new THREE.Color() }, solid: { value: 0 } },
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'ground-mist';
    this.mesh.frustumCulled = false; // it lies round the eye, wherever that is
    this.mesh.renderOrder = 1.5; // over the floor, the decks and what marks them
    this.mesh.visible = false; // where it is never shown, its shader is never made; where it is, it is there from a run's first frame
  }

  /** Shows the mist of `map`, or none where `on` is false or the map has none. */
  update(map: RingsMapId, on: boolean, timeSec: number): void {
    const look = on ? LOOKS[map] : undefined;
    this.mesh.visible = !!look;
    if (!look) return;
    const u = this.material.uniforms;
    u.time.value = timeSec;
    u.solid.value = look.solid;
    (u.top.value as THREE.Color).setHex(look.top);
    (u.side.value as THREE.Color).setHex(look.side);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
