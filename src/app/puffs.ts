/**
 * Tyre smoke: soft grey puffs left on the ground behind tyres that slide.
 *
 * One `THREE.Points` with a ring buffer of puffs, so the whole effect is a single draw call. A puff
 * is left where it was made (the car drives away from it), rises a little, grows and fades.
 */
import * as THREE from 'three';

const MAX = 192;
/** Puffs a second from each tyre in a full slide. */
const RATE = 70;
const LIFE: [number, number] = [0.9, 1.3];
const SIZE: [number, number] = [0.5, 2.6];
const OPACITY = 0.5;

const VERTEX = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
uniform float uScale;
varying float vAlpha;
#include <fog_pars_vertex>
void main() {
  vAlpha = aAlpha;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = aAlpha > 0.0 ? aSize * uScale * projectionMatrix[1][1] / max(0.1, -mvPosition.z) : 0.0;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
#include <fog_pars_fragment>
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = vAlpha * smoothstep(1.0, 0.15, d);
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class TyreSmoke {
  readonly points: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly size = new Float32Array(MAX);
  private readonly alpha = new Float32Array(MAX);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly age = new Float32Array(MAX);
  private readonly life = new Float32Array(MAX);
  /** How thick each puff was made, from the slide it came from. */
  private readonly strength = new Float32Array(MAX);
  private next = 0;
  private alive = 0;
  /** Fractional puffs carried to the next frame, per emitter. */
  private owed: number[] = [];

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 500 }, uColor: { value: new THREE.Color(0xe4e8ee) } }]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.visible = false;
  }

  /** Half the drawing buffer's height in pixels: a puff of size 1 at distance 1 covers that much. */
  setScale(halfHeightPx: number) { this.mat.uniforms.uScale.value = halfHeightPx; }

  /**
   * Advance the puffs by `dt` seconds and make new ones at the first `count` of `emitters` (world
   * points under the tyres) for a slide of `amount` in [0, 1]. With `dt` 0 (paused) they hold still.
   */
  step(dt: number, amount: number, emitters: readonly THREE.Vector3[], count: number) {
    this.points.visible = this.alive > 0;
    if (dt <= 0) return;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      const a = (this.age[i] += dt);
      if (a >= this.life[i]) { this.life[i] = 0; this.alpha[i] = 0; this.alive--; continue; }
      const k = Math.exp(-2.2 * dt), j = i * 3;
      this.vel[j] *= k; this.vel[j + 2] *= k;
      this.vel[j + 1] = this.vel[j + 1] * k + 0.6 * dt; // warm air rises
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
    }
    if (amount > 0) {
      for (let e = 0; e < count; e++) {
        let owed = (this.owed[e] ?? 0) + RATE * amount * dt;
        for (; owed >= 1; owed--) this.spawn(emitters[e], amount);
        this.owed[e] = owed;
      }
    } else this.owed.length = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      const t = this.age[i] / this.life[i];
      this.size[i] = SIZE[0] + (SIZE[1] - SIZE[0]) * Math.sqrt(t);
      this.alpha[i] = OPACITY * this.strength[i] * Math.min(1, t / 0.08) * (1 - t) * (1 - t);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = g.attributes.aSize.needsUpdate = g.attributes.aAlpha.needsUpdate = true;
    this.points.visible = this.alive > 0;
  }

  private spawn(at: THREE.Vector3, amount: number) {
    const i = this.next;
    this.next = (i + 1) % MAX;
    if (this.life[i] <= 0) this.alive++;
    const j = i * 3, r = () => Math.random() * 2 - 1;
    this.pos[j] = at.x + r() * 0.2; this.pos[j + 1] = at.y + Math.random() * 0.15; this.pos[j + 2] = at.z + r() * 0.2;
    this.vel[j] = r() * 1.2; this.vel[j + 1] = 0.6 + Math.random() * 0.9; this.vel[j + 2] = r() * 1.2;
    this.age[i] = 0;
    this.life[i] = LIFE[0] + Math.random() * (LIFE[1] - LIFE[0]);
    this.strength[i] = 0.35 + 0.65 * amount;
    this.size[i] = SIZE[0];
    this.alpha[i] = 0;
  }

  /** Take every puff away at once. */
  clear() {
    this.life.fill(0);
    this.alpha.fill(0);
    this.alive = 0;
    this.owed.length = 0;
    this.points.visible = false;
  }
}
