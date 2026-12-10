import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Quat, Vec3 } from '../core/math.ts';
import { CAR_KINDS, type CarKind } from './cars.ts';

export type CamId = 'main' | 'thumb' | 'menu' | 'practice' | 'side' | 'preview';
export type Tint = 'ghost' | 'pass' | 'fail';
export interface View { el: HTMLElement | null; cam: CamId; before?: () => void }

export type ZoneState = 'out' | 'in' | 'fail';
const COLORS = { ghost: 0x4fe3ff, pass: 0x3ddc97, fail: 0xff5a6e, player: 0xfff1d6, bg: 0x0a0e1c };
const ZONE = { out: 0xcfd8ff, in: 0x3ddc97, fail: 0xff5a6e };

export class Scene3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private cams: Record<CamId, THREE.PerspectiveCamera>;
  private player = new THREE.Group();
  private ghost = new THREE.Group();
  private playerModels = {} as Record<CarKind, THREE.Object3D>;
  private ghostModels = {} as Record<CarKind, THREE.Object3D>;
  private ghostLine = new THREE.LineBasicMaterial({ color: COLORS.ghost });
  private ghostFill = new THREE.MeshBasicMaterial({ color: COLORS.ghost, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  private ghostMark = new THREE.MeshBasicMaterial({ color: COLORS.ghost, transparent: true, opacity: 0.9 });
  /** The ghost's nose arrow keeps its own red in every tint, so the front is never in doubt. */
  private noseMark = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  private noseLine = new THREE.LineBasicMaterial({ color: 0xffb0b0 });
  private path: THREE.Line;
  /** Safe zone: a see-through box at the player's position, turned to the target pose. */
  private zone = new THREE.Group();
  private zoneFill = new THREE.MeshBasicMaterial({ color: ZONE.out, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
  private zoneLine = new THREE.LineBasicMaterial({ color: ZONE.out, transparent: true, opacity: 0.45 });
  private halfExtents = {} as Record<CarKind, THREE.Vector3>;
  private car: CarKind = 'rally';
  private arrival = new THREE.Group();
  private arena = new THREE.Group();

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(COLORS.bg);
    this.renderer.autoClear = false;
    this.scene.fog = new THREE.Fog(COLORS.bg, 40, 130);
    const mk = (fov: number, pos: Vec3, look: Vec3) => {
      const c = new THREE.PerspectiveCamera(fov, 1, 0.1, 400);
      c.position.set(...pos); c.lookAt(...look);
      return c;
    };
    this.cams = {
      main: mk(42, [3.8, 3.2, -13], [0, 0.5, 4]),
      thumb: mk(30, [2.6, 2.2, -8.6], [0, 0, 0]),
      menu: mk(40, [7.2, 3.2, -12], [2.6, 0, 0]),
      practice: mk(40, [2.6, 3.4, -12.5], [-2.4, 0, 0]),
      side: mk(38, [-15, 1.4, 2.8], [0, 0, 2.8]),
      preview: mk(30, [-4.6, 2.6, 6.2], [0, -0.1, 0]),
    };
    this.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x141a30, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(4, 9, -6);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x4fe3ff, 1.0);
    rim.position.set(-6, 2, 8);
    this.scene.add(rim);
    this.scene.add(this.player, this.ghost);
    const zb = new THREE.BoxGeometry(2, 2, 2);
    const zm = new THREE.Mesh(zb, this.zoneFill);
    zm.renderOrder = 4;
    const ze = new THREE.LineSegments(new THREE.EdgesGeometry(zb), this.zoneLine);
    ze.renderOrder = 5;
    this.zone.add(zm, ze);
    this.zone.visible = false;
    this.scene.add(this.zone);
    const pg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]);
    this.path = new THREE.Line(pg, new THREE.LineDashedMaterial({ color: COLORS.ghost, dashSize: 0.8, gapSize: 0.8, transparent: true, opacity: 0.35 }));
    this.path.visible = false;
    this.scene.add(this.path);
  }

  buildArena() {
    const grid = (y: number, c1: number, c2: number) => {
      const g = new THREE.GridHelper(320, 80, c1, c2);
      g.position.y = y;
      (g.material as THREE.Material).transparent = true;
      (g.material as THREE.Material).opacity = 0.55;
      this.arena.add(g);
    };
    grid(-7, 0x3a4a86, 0x1c2548); // depth grid under the car
    grid(26, 0x222c55, 0x141a36);
    // Depth gates along +Z so the ghost's approach reads as distance.
    for (let z = 12; z <= 60; z += 12) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(15, 0.04, 6, 64), new THREE.MeshBasicMaterial({ color: 0x2a3770, transparent: true, opacity: 0.7 }));
      ring.position.set(0, 3, z);
      this.arena.add(ring);
    }
    // Arrival point: a ring gate around the player's fixed position.
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.03, 6, 72), new THREE.MeshBasicMaterial({ color: 0xffb238, transparent: true, opacity: 0.55 }));
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 7, 6), new THREE.MeshBasicMaterial({ color: 0xffb238, transparent: true, opacity: 0.25 }));
    stem.position.y = -3.5;
    const pad = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.3, 48), new THREE.MeshBasicMaterial({ color: 0xffb238, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
    pad.rotation.x = -Math.PI / 2; pad.position.y = -6.98;
    this.arrival.add(r1, stem, pad);
    this.scene.add(this.arena, this.arrival);
  }

  /** Load both car GLBs. Progress is reported per finished essential resource. */
  async load(onProgress: (done: number, total: number, label: 'cars' | 'arena') => void) {
    const loader = new GLTFLoader();
    const total = CAR_KINDS.length + 1;
    let done = 0;
    for (const kind of CAR_KINDS) {
      if (this.playerModels[kind]) { onProgress(++done, total, 'cars'); continue; } // already loaded before a retry
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${kind}.glb`);
      const bb = new THREE.Box3().setFromObject(gltf.scene);
      // The car turns about the origin, so measure the box from there.
      this.halfExtents[kind] = new THREE.Vector3(Math.max(-bb.min.x, bb.max.x), Math.max(-bb.min.y, bb.max.y), Math.max(-bb.min.z, bb.max.z));
      this.playerModels[kind] = this.makePlayer(gltf.scene);
      this.ghostModels[kind] = this.makeGhost(gltf.scene);
      this.player.add(this.playerModels[kind]);
      this.ghost.add(this.ghostModels[kind]);
      onProgress(++done, total, 'cars');
    }
    if (!this.arena.children.length) this.buildArena();
    onProgress(++done, total, 'arena');
    this.setCar('rally');
  }

  private makePlayer(src: THREE.Object3D) {
    const m = src.clone(true);
    const line = new THREE.LineBasicMaterial({ color: COLORS.player, transparent: true, opacity: 0.55 });
    m.traverse((o) => {
      if (o instanceof THREE.Mesh && !o.name.startsWith('wheel')) o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 32), line));
    });
    return m;
  }

  private makeGhost(src: THREE.Object3D) {
    const m = src.clone(true);
    m.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const marker = o.name.startsWith('marker');
      o.material = marker ? this.ghostMark : this.ghostFill;
      o.renderOrder = 2;
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 32), this.ghostLine);
      e.renderOrder = 3;
      o.add(e);
    });
    // Shape cues that do not rely on colour: a cone for the nose, a fin for the roof.
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.95, 4), this.noseMark);
    cone.rotation.x = Math.PI / 2; cone.position.set(0, -0.1, 2.7);
    cone.renderOrder = 3;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.9), this.ghostMark);
    fin.position.set(0, 0.95, -0.4);
    for (const x of [cone, fin]) { x.add(new THREE.LineSegments(new THREE.EdgesGeometry(x.geometry), x === cone ? this.noseLine : this.ghostLine)); m.add(x); }
    return m;
  }

  setCar(kind: CarKind) {
    this.car = kind;
    for (const k of CAR_KINDS) {
      if (this.playerModels[k]) this.playerModels[k].visible = k === kind;
      if (this.ghostModels[k]) this.ghostModels[k].visible = k === kind;
    }
  }
  setPlayer(q: Quat, visible = true, pos: Vec3 = [0, 0, 0]) {
    this.player.visible = visible;
    this.player.quaternion.set(q[0], q[1], q[2], q[3]);
    this.player.position.set(...pos);
  }
  setGhost(q: Quat, pos: Vec3, visible = true) {
    this.ghost.visible = visible;
    this.ghost.quaternion.set(q[0], q[1], q[2], q[3]);
    this.ghost.position.set(...pos);
  }
  /**
   * Show the safe zone for a target pose. The box is the car's own box grown by what a turn
   * of `tolDeg` can add on each side. It is a visual aid: the pass rule is the angle, and the
   * colour follows that same rule.
   */
  setZone(z: { q: Quat; tolDeg: number; state: ZoneState } | null) {
    const h = this.halfExtents[this.car];
    this.zone.visible = !!z && !!h;
    if (!z || !h) return;
    const a = (z.tolDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    this.zone.scale.set(h.x * c + Math.max(h.y, h.z) * s, h.y * c + Math.max(h.x, h.z) * s, h.z * c + Math.max(h.x, h.y) * s);
    this.zone.quaternion.set(z.q[0], z.q[1], z.q[2], z.q[3]);
    this.zoneFill.color.setHex(ZONE[z.state]); this.zoneLine.color.setHex(ZONE[z.state]);
    this.zoneFill.opacity = z.state === 'out' ? 0.07 : 0.13;
    this.zoneLine.opacity = z.state === 'out' ? 0.45 : 0.8;
  }
  setTint(t: Tint) {
    this.ghostLine.color.setHex(COLORS[t]); this.ghostFill.color.setHex(COLORS[t]); this.ghostMark.color.setHex(COLORS[t]);
  }
  setPath(from: Vec3 | null) {
    this.path.visible = !!from;
    if (!from) return;
    this.path.geometry.setFromPoints([new THREE.Vector3(...from), new THREE.Vector3(0, 0, 0)]);
    this.path.computeLineDistances();
  }
  setEnv(v: boolean) { this.arena.visible = v; this.arrival.visible = v; }

  /**
   * Inset views (thumbnails, previews, review panes) are drawn first into a corner of the
   * WebGL canvas and copied into a 2D canvas inside their element, so they sit above the
   * HTML panels. Full-screen views are drawn last.
   */
  render(views: View[]) {
    const r = this.renderer, pr = r.getPixelRatio();
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.floor(w * pr) || this.canvas.height !== Math.floor(h * pr)) r.setSize(w, h, false);
    r.setScissorTest(true);
    for (const v of views) {
      if (!v.el) continue;
      const vw = Math.min(w, v.el.clientWidth), vh = Math.min(h, v.el.clientHeight);
      if (vw < 2 || vh < 2) continue;
      let c = v.el.firstElementChild as HTMLCanvasElement | null;
      if (!(c instanceof HTMLCanvasElement)) { c = document.createElement('canvas'); v.el.replaceChildren(c); }
      const cw = Math.floor(vw * pr), ch = Math.floor(vh * pr);
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
      v.before?.();
      const cam = this.cams[v.cam];
      cam.aspect = vw / vh; cam.zoom = 1; cam.updateProjectionMatrix();
      r.setViewport(0, 0, vw, vh); r.setScissor(0, 0, vw, vh);
      r.clear();
      r.render(this.scene, cam);
      const g = c.getContext('2d')!;
      g.drawImage(this.canvas, 0, this.canvas.height - ch, cw, ch, 0, 0, cw, ch);
    }
    r.setViewport(0, 0, w, h); r.setScissor(0, 0, w, h);
    r.clear();
    for (const v of views) {
      if (v.el) continue;
      v.before?.();
      const cam = this.cams[v.cam];
      cam.aspect = w / h;
      cam.zoom = Math.min(1, Math.max(0.55, cam.aspect / 1.5)); // keep the horizontal framing on narrow screens
      cam.updateProjectionMatrix();
      r.render(this.scene, cam);
    }
  }
}
