/**
 * Puffs the car leaves behind it in Rings: the smoke of tyres that slide, the trail of the boost, and
 * the dust of a hard landing.
 *
 * Each is one `THREE.Points` with a ring buffer of puffs, so a whole effect is a single draw call. A
 * puff is left where it was made (the car drives away from it), drifts, changes size and fades.
 */
import * as THREE from 'three';

export interface PuffLook {
  /** How many puffs can be alive at once; the oldest goes when one more is made. */
  max: number;
  /** Puffs a second from each emitter at full strength. */
  rate: number;
  /** How long one lives, in seconds: between these two. */
  life: [number, number];
  /** Its size when made and when it dies. */
  size: [number, number];
  opacity: number;
  color: number;
  /** Light added to what is behind it (a flame), not a veil over it (smoke). */
  glow: boolean;
  /** How far from the emitter a puff may be made, and the speed it may be thrown sideways with. */
  jitter: number;
  scatter: number;
  /** The speed upwards it is made with: between these two. */
  up: [number, number];
  /** How fast it gains speed upwards, and how fast it loses the rest. */
  rise: number;
  drag: number;
  /** Made anywhere along the way the emitter came since the last frame, so a fast car leaves a line and not beads. */
  alongPath: boolean;
}

/** Soft grey puffs left on the ground behind tyres that slide: they rise a little, grow and fade. */
export const TYRE_SMOKE: PuffLook = { max: 192, rate: 70, life: [0.9, 1.3], size: [0.5, 2.6], opacity: 0.5, color: 0xe4e8ee, glow: false, jitter: 0.2, scatter: 1.2, up: [0.6, 1.5], rise: 0.6, drag: 2.2, alongPath: false };
/**
 * The boost's trail: a thin line of sparks behind the flame, gone in a third of a second. Small and faint on purpose:
 * the camera looks straight down it from behind the car, where puffs of light pile up on one another.
 */
export const BOOST_TRAIL: PuffLook = { max: 96, rate: 90, life: [0.16, 0.32], size: [0.42, 0.08], opacity: 0.32, color: 0xffa040, glow: true, jitter: 0.06, scatter: 0.3, up: [-0.1, 0.2], rise: 0.3, drag: 1.6, alongPath: true };
/**
 * The dust a hard landing raises: thrown out low from under the wheels in one burst (never by rate), stopped
 * within a car's length and gone in well under a second.
 */
export const LAND_DUST: PuffLook = { max: 64, rate: 0, life: [0.4, 0.7], size: [0.4, 1.8], opacity: 0.35, color: 0xd9dbda, glow: false, jitter: 0.3, scatter: 7, up: [0.1, 0.7], rise: 0.2, drag: 4.5, alongPath: false };
/**
 * Subtle warm thruster-wash flame spreading radially across the surface right under the car on a jump.
 */
export const JUMP_FIRE: PuffLook = { max: 48, rate: 0, life: [0.14, 0.24], size: [0.42, 0.95], opacity: 0.42, color: 0xff8c2b, glow: true, jitter: 0.32, scatter: 10.5, up: [0.1, 0.45], rise: 0.2, drag: 8.0, alongPath: false };
/**
 * Subtle pale smoke ring dispersing outward across the surface around the jump thruster wash.
 */
export const JUMP_SMOKE: PuffLook = { max: 48, rate: 0, life: [0.34, 0.58], size: [0.45, 1.55], opacity: 0.24, color: 0xd8dde4, glow: false, jitter: 0.38, scatter: 7.5, up: [0.2, 0.7], rise: 0.35, drag: 5.5, alongPath: false };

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

/** Further than this between two frames and the emitter was moved, not driven. */
const LEAP = 6;

export class Puffs {
  readonly points: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;
  private readonly pos: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  /** How thick each puff was made, from the strength it came from. */
  private readonly strength: Float32Array;
  /** Where each emitter was on the frame before, while it was making puffs. */
  private readonly was: (THREE.Vector3 | null)[] = [];
  private next = 0;
  private alive = 0;
  /** Fractional puffs carried to the next frame, per emitter. */
  private owed: number[] = [];

  constructor(private readonly look: PuffLook = TYRE_SMOKE) {
    const n = look.max;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.age = new Float32Array(n); this.life = new Float32Array(n); this.strength = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 500 }, uColor: { value: new THREE.Color(look.color) } }]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: look.glow ? THREE.AdditiveBlending : THREE.NormalBlending,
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
   * points: under the tyres, at the exhaust) at a strength of `amount` in [0, 1]. With `dt` 0 (paused) they hold still.
   */
  step(dt: number, amount: number, emitters: readonly THREE.Vector3[], count: number) {
    const L = this.look, MAX = L.max;
    this.points.visible = this.alive > 0;
    if (dt <= 0) return;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      const a = (this.age[i] += dt);
      if (a >= this.life[i]) { this.life[i] = 0; this.alpha[i] = 0; this.alive--; continue; }
      const k = Math.exp(-L.drag * dt), j = i * 3;
      this.vel[j] *= k; this.vel[j + 2] *= k;
      this.vel[j + 1] = this.vel[j + 1] * k + L.rise * dt; // warm air rises
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
    }
    if (amount > 0) {
      for (let e = 0; e < count; e++) {
        let owed = (this.owed[e] ?? 0) + L.rate * amount * dt;
        // A car put somewhere else (a respawn) did not come the way between: no puffs across the map.
        const before = L.alongPath ? this.was[e] : null, was = before && before.distanceToSquared(emitters[e]) < LEAP * LEAP ? before : null;
        for (; owed >= 1; owed--) this.spawn(was ? this.between.lerpVectors(was, emitters[e], Math.random()) : emitters[e], amount);
        this.owed[e] = owed;
        if (L.alongPath) (this.was[e] ??= new THREE.Vector3()).copy(emitters[e]);
      }
    } else { this.owed.length = 0; this.was.length = 0; }
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      const t = this.age[i] / this.life[i];
      this.size[i] = L.size[0] + (L.size[1] - L.size[0]) * Math.sqrt(t);
      this.alpha[i] = L.opacity * this.strength[i] * Math.min(1, t / 0.08) * (1 - t) * (1 - t);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = g.attributes.aSize.needsUpdate = g.attributes.aAlpha.needsUpdate = true;
    this.points.visible = this.alive > 0;
  }

  /**
   * Make `puffs` at once, shared among the first `count` of `emitters`, at a strength in [0, 1]: what a
   * blow raises, whatever the rate. They show from the next `step` on.
   */
  burst(puffs: number, strength: number, emitters: readonly THREE.Vector3[], count: number) {
    if (count <= 0) return;
    for (let i = 0; i < puffs; i++) this.spawn(emitters[i % count], strength);
  }

  /**
   * Make `puffs` at once in a radial ring on the surface plane perpendicular to unit `normal` at
   * `origin`, dispersing outward along the surface with a subtle lift along `normal`.
   */
  burstRing(puffs: number, strength: number, origin: THREE.Vector3, normal: THREE.Vector3) {
    if (puffs <= 0) return;
    const L = this.look;
    if (Math.abs(normal.y) < 0.9) this.ref.set(0, 1, 0);
    else this.ref.set(1, 0, 0);
    this.t1.crossVectors(this.ref, normal).normalize();
    this.t2.crossVectors(normal, this.t1);
    for (let k = 0; k < puffs; k++) {
      const i = this.next;
      this.next = (i + 1) % L.max;
      if (this.life[i] <= 0) this.alive++;
      const angle = ((k + (Math.random() - 0.5) * 0.65) / puffs) * Math.PI * 2;
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const dx = this.t1.x * ca + this.t2.x * sa;
      const dy = this.t1.y * ca + this.t2.y * sa;
      const dz = this.t1.z * ca + this.t2.z * sa;
      const rad = L.jitter * (0.35 + 0.65 * Math.random());
      const offN = 0.06 + Math.random() * 0.08;
      const speed = L.scatter * (0.65 + 0.55 * Math.random());
      const lift = L.up[0] + Math.random() * (L.up[1] - L.up[0]);
      const j = i * 3;
      this.pos[j] = origin.x + dx * rad + normal.x * offN;
      this.pos[j + 1] = origin.y + dy * rad + normal.y * offN;
      this.pos[j + 2] = origin.z + dz * rad + normal.z * offN;
      this.vel[j] = dx * speed + normal.x * lift;
      this.vel[j + 1] = dy * speed + normal.y * lift;
      this.vel[j + 2] = dz * speed + normal.z * lift;
      this.age[i] = 0;
      this.life[i] = L.life[0] + Math.random() * (L.life[1] - L.life[0]);
      this.strength[i] = 0.35 + 0.65 * strength;
      this.size[i] = L.size[0];
      this.alpha[i] = 0;
    }
  }

  private readonly between = new THREE.Vector3();
  private readonly ref = new THREE.Vector3();
  private readonly t1 = new THREE.Vector3();
  private readonly t2 = new THREE.Vector3();

  private spawn(at: THREE.Vector3, amount: number) {
    const L = this.look, i = this.next;
    this.next = (i + 1) % L.max;
    if (this.life[i] <= 0) this.alive++;
    const j = i * 3, r = () => Math.random() * 2 - 1;
    this.pos[j] = at.x + r() * L.jitter; this.pos[j + 1] = at.y + Math.random() * L.jitter * 0.75; this.pos[j + 2] = at.z + r() * L.jitter;
    this.vel[j] = r() * L.scatter; this.vel[j + 1] = L.up[0] + Math.random() * (L.up[1] - L.up[0]); this.vel[j + 2] = r() * L.scatter;
    this.age[i] = 0;
    this.life[i] = L.life[0] + Math.random() * (L.life[1] - L.life[0]);
    this.strength[i] = 0.35 + 0.65 * amount;
    this.size[i] = L.size[0];
    this.alpha[i] = 0;
  }

  /** Take every puff away at once. */
  clear() {
    this.life.fill(0);
    this.alpha.fill(0);
    this.alive = 0;
    this.owed.length = 0;
    this.was.length = 0;
    this.points.visible = false;
  }
}
