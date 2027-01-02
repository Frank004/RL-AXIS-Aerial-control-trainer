import * as THREE from 'three';
import { RING_GEOM, type RingsMapId } from '../../core/rings/index.ts';

/**
 * The Beach's mist: it lies on the water as waves do, in long low crests that run in zigzag. They come in one behind
 * another, swell as they run up and draw back thinner, as a tide does; each has a place of its own in the world,
 * repeated every `SPAN`, and is gone before it is far enough to be moved to the other side. One draw.
 */

/** How many rows of waves and how many in a row, and the side of the square of world they are spread over (u). */
const ROWS = 12, IN_ROW = 5, SPAN = 860;
/** Where a wave fades out with distance, and where it clears as the car comes to it (u). */
const FAR = [300, 415] as const, NEAR = [62, 135] as const;
/** The way the tide runs, turned from the floor's grid (radians), how far it runs up and draws back (u), and how fast (radians a second). */
const TURN = 0.14, RUN = 15, PACE = 0.55;
/** The highest a crest gets (u). */
export const TIDE_TOP = 3.6;
const COLOR = { top: 0xe4f7f4, side: 0x66b4c4, solid: 0.9 };

const fract = (v: number): number => v - Math.floor(v);
const hash = (n: number): number => fract(Math.sin(n * 127.1) * 43758.5453);

/** How many turns its zigzag has, and how many lengths each leg is made of. */
const TURNS = 7, STEPS = 3;

/**
 * A wave from -1 to 1 across (x), its crest 1 high: one line that runs in zigzag with its corners rounded, a thin
 * steep face to the front (z), a long back that thins out behind it, and in its wake a second, fainter line.
 * `soft` is how solid it is there: nothing at its feet and at its ends. `foam` is 1 along the crest.
 */
export function waveGeometry(): THREE.BufferGeometry {
  const at: number[] = [], soft: number[] = [], foam: number[] = [];
  /** A crest: how far back it lies, how high, how deep, and the part of the width it takes. */
  const crest = (back: number, high: number, deep: number, from: number, to: number, seed: number): void => {
    const corner = Array.from({ length: TURNS + 1 }, (_, i) => (i % 2 ? 1 : -1) * (4.6 + hash(seed + i * 3) * 3.4)), n = TURNS * STEPS;
    const rows = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n, leg = Math.min(TURNS - 1, Math.floor(i / STEPS)), u = i / STEPS - leg, full = Math.sin(Math.PI * t) ** 0.7;
      // Straight along the leg, and eased into its corners.
      const k = u * 0.5 + u * u * (3 - 2 * u) * 0.5, x = from + (to - from) * t, z = back + corner[leg] + (corner[leg + 1] - corner[leg]) * k;
      const h = high * (0.25 + 0.75 * full), d = deep * (0.4 + 0.6 * full);
      return [[x, 0, z + d * 0.5, 0, 0.7], [x, h * 0.8, z + d * 0.2, full, 1], [x, h, z - d * 0.25, full * 0.95, 0.9], [x, h * 0.5, z - d, full * 0.5, 0.45], [x, 0, z - d * 2.1, 0, 0.1]];
    });
    for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) {
      const a = rows[i][j], b = rows[i + 1][j], c = rows[i][j + 1], e = rows[i + 1][j + 1];
      for (const p of i % 2 ? [a, b, c, b, e, c] : [a, b, e, a, e, c]) { at.push(p[0], p[1], p[2]); soft.push(p[3]); foam.push(p[4]); }
    }
  };
  crest(0, 1, 12.5, -1, 1, 3);
  crest(-33, 0.6, 8, -0.7, 0.62, 41);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('soft', new THREE.Float32BufferAttribute(soft, 1));
  g.setAttribute('foam', new THREE.Float32BufferAttribute(foam, 1));
  return g;
}

const f = (v: number): string => v.toFixed(3);
const VERTEX = /* glsl */`
attribute float soft;
attribute float foam;
attribute vec4 place; // where it is in the square (across, along the tide), and two numbers of its own
uniform float time;
uniform vec3 top;
uniform vec3 side;
uniform float solid;
varying vec4 vMist;
void main() {
  const vec2 across = vec2( ${f(Math.cos(TURN))}, ${f(Math.sin(TURN))} ), along = vec2( ${f(-Math.sin(TURN))}, ${f(Math.cos(TURN))} );
  vec2 eye = vec2( dot( cameraPosition.xz, across ), dot( cameraPosition.xz, along ) );
  vec2 rel = mod( place.xy * ${f(SPAN)} - eye + ${f(SPAN / 2)}, ${f(SPAN)} ) - ${f(SPAN / 2)};
  // The waves behind follow those before them: the tide passes along the rows.
  float turn = time * ${f(PACE)} - place.y * 18.85 + place.z * 1.1;
  float run = sin( turn ), swell = 0.5 + 0.5 * sin( turn + 0.9 );
  vec2 lies = vec2( position.x * ( 46.0 + 30.0 * place.w ), position.z * ( 0.85 + 0.35 * place.z ) * ( 1.25 - 0.3 * swell ) );
  lies.y += ${f(RUN)} * run + 2.2 * sin( position.x * 4.0 + time * 0.7 + place.w * 6.3 );
  vec2 flat_ = cameraPosition.xz + across * ( rel.x + lies.x ) + along * ( rel.y + lies.y );
  vec3 here = vec3( flat_.x, ${f(RING_GEOM.waterY + 0.05)} + position.y * ${f(TIDE_TOP)} * ( 0.45 + 0.55 * swell ), flat_.y );
  float there = ( 1.0 - smoothstep( ${f(FAR[0])}, ${f(FAR[1])}, length( rel ) ) ) * smoothstep( ${f(NEAR[0])}, ${f(NEAR[1])}, distance( here, cameraPosition ) );
  vMist = vec4( mix( side, top, foam ), solid * there * ( 0.5 + 0.5 * swell ) * soft );
  gl_Position = there > 0.004 ? projectionMatrix * viewMatrix * vec4( here, 1.0 ) : vec4( 2.0, 2.0, 2.0, 1.0 );
}`;
const FRAGMENT = /* glsl */`
varying vec4 vMist;
void main() {
  gl_FragColor = vec4( vMist.rgb, smoothstep( 0.0, 0.7, vMist.a ) * 0.94 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class TideMist {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    const g = new THREE.InstancedBufferGeometry(), wave = waveGeometry(), count = ROWS * IN_ROW, place = new Float32Array(count * 4);
    for (const name of ['position', 'soft', 'foam']) g.setAttribute(name, wave.getAttribute(name));
    g.instanceCount = count;
    // In rows, each set between those of the row before it, and none quite in line.
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / IN_ROW);
      place.set([fract(((i % IN_ROW) + (row % 2) * 0.5 + (hash(i + 1) - 0.5) * 0.55) / IN_ROW), fract((row + 0.5 + (hash(i + 31) - 0.5) * 0.5) / ROWS), hash(i + 77), hash(i + 113)], i * 4);
    }
    g.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { time: { value: 0 }, top: { value: new THREE.Color(COLOR.top) }, side: { value: new THREE.Color(COLOR.side) }, solid: { value: COLOR.solid } },
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'tide-mist';
    this.mesh.frustumCulled = false; // it lies round the eye, wherever that is
    this.mesh.renderOrder = 1.5; // over the floor, the decks and what marks them
    this.mesh.visible = false;
  }

  /** Shows the tide on the Beach where `on`, and nowhere else. */
  update(map: RingsMapId, on: boolean, timeSec: number): void {
    this.mesh.visible = on && map === 'beach';
    this.material.uniforms.time.value = timeSec;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
