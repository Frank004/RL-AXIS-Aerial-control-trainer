import { DynamicResolution, HeavyLook, LowDetail } from './dynres.ts';
import { diagAsked, diagNote, diagReadout } from './diag.ts';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Quat, Vec3 } from '../core/math.ts';
import { NO_ROLL, TYRE, WHEEL_PART, assembleCar, coarseShape, joinEdges, joinShape } from './car-assembly.ts';
import { CAR_KINDS, type CarKind } from './cars.ts';
import { FLIGHT } from '../core/rings/constants.ts';
import { installGrade, setGrade } from './grade.ts';
import { ROOM_LIGHT, type LightRig } from './light-rig.ts';
import type { RealisticPass } from './realistic.ts';
import { installPerfProbe } from './perf-probe.ts';
import { roughnessMap } from './surface-maps.ts';
import { BOOST_TRAIL, JUMP_FIRE, JUMP_SMOKE, LAND_DUST, Puffs, TYRE_SMOKE } from './puffs.ts';
import { BALL_RADIUS, HITBOX, MODEL_SHIFT, PART_AXIS, contactDistance, fromCar } from '../core/touch.ts';
import type { TouchPart } from '../core/rounds.ts';
import type { BallSkin } from './store.ts';
import { noteProcessorDrawing } from './picture.ts';

export type CamId = 'main' | 'ball' | 'thumb' | 'menu' | 'practice' | 'side' | 'preview' | 'ballpick' | 'rings';
export type Tint = 'ghost' | 'pass' | 'fail';
/** `shiftX` / `shiftY`: fraction of the width / height the full-screen picture is pushed right / down, so on a phone the cars stay clear of the panels. */
export interface View { el: HTMLElement | null; cam: CamId; before?: () => void; shiftX?: number; shiftY?: number }

export type ZoneState = 'out' | 'in' | 'fail';
/** Toward the key light, and how far off the light stands from the car it follows. */
const KEY_DIR = new THREE.Vector3(4, 9, -6).normalize();
const KEY_DISTANCE = 20;
/** Half the side of the area the shadow map covers: the car in any pose. What the car shades lies inside it too, however far below. */
const SHADOW_HALF = 2.9;
/**
 * The shadow of the realistic picture: the map covers the world round the car, and whatever is solid in it is drawn
 * into it. `half` is half the side of that square (u), `lead` how far ahead of the car along the view its middle lies,
 * as a share of `half`: more of it falls where the camera looks, and its far edge, where shadows begin with no fade, is
 * some 320 u ahead, where a tree's shadow is a sliver a pixel or two tall. At 11 cm to a point of the map, `radius` blurs the
 * edge about as much as the small map does the car's.
 */
const WORLD_SHADOW = { half: 220, size: 4096, lead: 0.45, distance: 320, near: 1, far: 760, radius: 1.3, bias: -0.00005, normalBias: 0.16 };
/**
 * How much stronger the sun and weaker the sky's light are with the world's shadows, so that shade reads as shade.
 * The two are balanced on level ground in the sun, which stays as bright as it was: a pale floor does not burn out.
 */
const SUNLIT = { key: 1.1, fill: 0.85 };
const CAR_SHADOW = { size: 512, near: 8, far: 70, radius: 7, bias: -0.0004, normalBias: 0.03 };
/** The shadow map's own right and up, across the light: its points are laid along them. */
const KEY_RIGHT = new THREE.Vector3(0, 1, 0).cross(KEY_DIR).normalize();
const KEY_UP = KEY_DIR.clone().cross(KEY_RIGHT);
/** Layer of the shapes only the shadow pass draws. */
const SHADOW_LAYER = 1;
/** How far behind the car's middle the boost's trail starts: the end of the flame. */
const TRAIL_BACK = 2;
/** Puffs in the dust of a landing: from the faintest one to the hardest. */
const DUST_PUFFS = [12, 32] as const;
/** Subtle under-car jump thruster jet duration and radial surface fire/smoke puff counts. */
const JUMP_THRUST = { durSec: 0.16, firePuffs: 14, smokePuffs: 12 } as const;
/** Grid the shadow's stand-in car is snapped to: finer than the blur. */
const SHADOW_CELL = 0.09;
/** Names browsers give a WebGL that draws on the processor, with no graphics card behind it. */
const SOFTWARE_GL = /swiftshader|llvmpipe|softpipe|software|basic render/i;
const COLORS = { ghost: 0x4fe3ff, pass: 0x3ddc97, fail: 0xff5a6e, player: 0xfff1d6, bg: 0x0a0e1c };
const ZONE = { out: 0xcfd8ff, in: 0x3ddc97, fail: 0xff5a6e };
/** Fine mechanical details and internal wheel parts skip wireframe edge overlays and the silhouette hull. */
const SKIP_EDGE = /^(wheel|detail_)/;
const SKIP_GHOST_EDGE = /^(wheel_(?!\d+$)|detail_)/;
/** Car models fetched and parsed at once (AXIS-07). */
const MODEL_CONCURRENCY = 2;
const SKIP_HULL = /^(wheel_(?!\d+$)|detail_)/;
const EDGE_ANGLE = 36;
/** A wider painted zone for the parts that may meet the ball off-centre. */
const WIDE: Partial<Record<TouchPart, true>> = { roof: true, reset: true };
const BALL = { body: 0xffffff, line: 0x26304f };
/** Flag printed on every hexagon, by skin. The classic ball has none. */
const SKIN_FLAG: Record<Exclude<BallSkin, 'classic'>, string> = { pr: 'flags/pr.svg', us: 'flags/us.svg' };
const PATCH = { out: 0xffb238, in: 0x3ddc97 };
/** With `car`, the pose the ball really meets; without it, the ball rests on a perfect touch. */
export interface BallView { part: TouchPart; dir: Vec3; car?: Quat }

/** What the player's wheels do this frame (Rings). */
export interface WheelState {
  /** Front-wheel angle (radians), positive toward the car's right. */
  steer: number;
  /** Forward speed over the ground (u/s), negative in reverse: the wheels roll by it. */
  speed: number;
  /** On the deck the wheels roll with the ground; in the air they spin down. */
  grounded: boolean;
  /** Smoke from the rear tyres in [0, 1]: how hard they slide sideways. */
  smoke: number;
}

/** How the player's body and wheels sit on the suspension this frame (Rings). */
export interface SuspensionView {
  /** Body pitch (rad), nose down positive, and roll (rad), top toward the car's left positive. */
  pitch: number;
  roll: number;
  /** How far each wheel hangs below its place on the ground, along the car's own down (u): front left, front right, rear left, rear right. */
  droop: readonly number[];
  /** How far the wheels move up and the body moves down or up, both along the car's own up (u). */
  lift: number;
  heave: number;
}

/**
 * Most the wheels are drawn rolling in one frame (radians). Past half the gap between spokes (60°
 * on the six-spoke rim, 72° on the five) they seem to turn backwards, whatever the frame rate.
 */
const MAX_ROLL_STEP = 0.4;
/** The links between body and hubs: their outer ends go where the wheels go. */
const LINKS = /^detail_(suspension|shock)/;
/** Where a link leaves the body, out from the middle of the car, front and rear (cars.ts). */
const LINK_IN = { front: 0.36, rear: 0.52 };
/** How far inboard of the wheel's centre a link ends on the hub. */
const HUB_IN = 0.14;
/** The vertices of the links, each with the wheel it goes to and how much of that wheel's travel it takes. */
interface Links { geometry: THREE.BufferGeometry; base: Float32Array; wheel: Uint8Array; take: Float32Array }
/** A piece of a wheel on the player's model and the turn it was built with. */
interface WheelPart { node: THREE.Object3D; base: THREE.Quaternion; baseY: number; front: boolean; rolls: boolean; wheel: number; hang: number }
const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Y = new THREE.Vector3(0, 1, 0), AXIS_Z = new THREE.Vector3(0, 0, 1);

export class Scene3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private cams: Record<CamId, THREE.PerspectiveCamera>;
  private player = new THREE.Group();
  private ghost = new THREE.Group();
  private playerModels = {} as Record<CarKind, THREE.Object3D>;
  private ghostModels = {} as Record<CarKind, THREE.Object3D>;
  /** Full-colour copy of the car shown on the ghost while it is far away, so front and back read at once. */
  private ghostSolid = {} as Record<CarKind, THREE.Object3D>;
  private solidMats: THREE.Material[] = [];
  private solidAmount = 0;
  private ghostLine = new THREE.LineBasicMaterial({ color: COLORS.ghost });
  /** One pass for both sides: with a single flat colour the order they blend in makes no difference. */
  private ghostFill = new THREE.MeshBasicMaterial({ color: COLORS.ghost, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  private ghostMark = new THREE.MeshBasicMaterial({ color: COLORS.ghost, transparent: true, opacity: 0.9 });
  /** The ghost's nose arrow keeps its own red in every tint, so the front is never in doubt. */
  private noseMark = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  private noseLine = new THREE.LineBasicMaterial({ color: 0xffb0b0 });
  private path: THREE.Line;
  /** Safe zone: a see-through box at the player's position, turned to the target pose. */
  private zone = new THREE.Group();
  private zoneFill = new THREE.MeshBasicMaterial({ color: ZONE.out, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  private zoneLine = new THREE.LineBasicMaterial({ color: ZONE.out, transparent: true, opacity: 0.45 });
  private halfExtents = {} as Record<CarKind, THREE.Vector3>;
  /** Middle of the model, off the point it turns about. */
  private middle = {} as Record<CarKind, THREE.Vector3>;
  private hitbox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...HITBOX.max.map((v, i) => v - HITBOX.min[i]))), new THREE.LineBasicMaterial({ color: ZONE.out, transparent: true, opacity: 0.6 }));
  private tyres: { mesh: THREE.Mesh; front: boolean; base: THREE.Material; lit: THREE.Material }[] = [];
  /** The player model's wheel pieces, with the turn each was built with. */
  private wheelParts = {} as Record<CarKind, WheelPart[]>;
  /** The player model's tyres and the wheel radius, for the smoke (the rear ones) and the dust (all). */
  private rearTyres = {} as Record<CarKind, THREE.Object3D[]>;
  private frontTyres = {} as Record<CarKind, THREE.Object3D[]>;
  private wheelRadius = {} as Record<CarKind, number>;
  private wheelsPosed = false;
  /** Everything on the player's model but the wheels: what leans and dips on the suspension. */
  private chassis = {} as Record<CarKind, THREE.Object3D>;
  /** How far under the built model the tyres must hang to stand on the ground. */
  private restDrop = {} as Record<CarKind, number>;
  private links = {} as Record<CarKind, Links[]>;
  /** Each wheel's centre as built, in the model, and how far this frame's pose moves the link on it. */
  private hubs = {} as Record<CarKind, THREE.Vector3[]>;
  private hubMoves = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  /** How far the body can sink before its underside meets the ground. */
  private bodyClear = {} as Record<CarKind, number>;
  private readonly qBack = new THREE.Quaternion();
  private sprung = false;
  private readonly flameBase = new THREE.Vector3();
  private readonly jumpFlameBase = new THREE.Vector3();
  private readonly qPitch = new THREE.Quaternion();
  private readonly vPivot = new THREE.Vector3();
  private wheelRoll = 0;
  private wheelRollRate = 0;
  private smoke = new Puffs(TYRE_SMOKE);
  /** The boost's trail, in Rings only: in the simulator room the car flies on the spot, and a trail would pile up behind it. */
  private trail = new Puffs(BOOST_TRAIL);
  private trailAt = [new THREE.Vector3()];
  private smokeAmount = 0;
  private smokeDt = 0;
  private smokeAt = [new THREE.Vector3(), new THREE.Vector3()];
  /** The dust of a hard landing, and the strength of one still to be raised (0 for none). */
  private dust = new Puffs(LAND_DUST);
  private dustDue = 0;
  private dustAt = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  /** Subtle radial fire wash and smoke dispersing along the surface when jumping off it. */
  private jumpFire = new Puffs(JUMP_FIRE);
  private jumpSmoke = new Puffs(JUMP_SMOKE);
  private jumpAt = new THREE.Vector3();
  private jumpBurstDue = false;
  private jumpFlameT = 0;
  private jumpFlameMats: { mat: THREE.Material; baseOpacity: number }[] = [];
  private readonly qSteer = new THREE.Quaternion();
  private readonly qRoll = new THREE.Quaternion();
  private readonly vUp = new THREE.Vector3();
  private tyreLit = new THREE.MeshStandardMaterial({ color: PATCH.out, emissive: PATCH.out, emissiveIntensity: 0.55, roughness: 0.6 });
  private tyreLitGhost = new THREE.MeshBasicMaterial({ color: PATCH.out, transparent: true, opacity: 0.75 });
  /** Outline on the player's car: green inside the safe zone, red on a miss. */
  private playerLine = new THREE.LineBasicMaterial({ color: COLORS.player, transparent: true, opacity: 0.55 });
  private hullMat = new THREE.MeshBasicMaterial({ color: ZONE.in, side: THREE.BackSide });
  private casterMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  private hulls = {} as Record<CarKind, THREE.Mesh>;
  private key = new THREE.DirectionalLight(ROOM_LIGHT.key, ROOM_LIGHT.keyPower);
  private fill = new THREE.HemisphereLight(ROOM_LIGHT.sky, ROOM_LIGHT.ground, ROOM_LIGHT.fillPower);
  private rim = new THREE.DirectionalLight(ROOM_LIGHT.rim, ROOM_LIGHT.rimPower);
  private outline: ZoneState = 'out';
  /** The arrival ring stays hidden and only appears as the success burst at contact. */
  private ring: THREE.Mesh | null = null;
  private bursts: THREE.Mesh[] = [];
  private fx: { hit: boolean; start: number; still: boolean } | null = null;
  private car: CarKind = 'rally';
  /** Boost flame: two cones out of the back of the player's car, shown only while the boost fires. */
  private flame = new THREE.Group();
  /** Subtle downward thruster jet under the belly of the player's car, shown briefly on jump. */
  private jumpFlame = new THREE.Group();
  /** Supersonic streaks: two pale trails off the rear wheels, shown only at supersonic speed. */
  private sonic = new THREE.Group();
  /** Ball that comes in with the ghost, and the copy that flies off after contact. */
  private ballSkin: BallSkin = 'classic';
  /** One hexagon texture per skin: plain white for the classic ball, a flag otherwise. Loaded on first use. Declared before the balls, which take it. */
  private skinMaps: Partial<Record<BallSkin, THREE.Texture>> = { classic: whiteTexture() };
  private ball = this.makeBall();
  private ballOut = this.makeBall();
  private ballFxState: { hit: boolean; start: number; from: THREE.Vector3; vel: THREE.Vector3 } | null = null;
  private arrival = new THREE.Group();
  private arena = new THREE.Group();
  /** The camera the full-screen view is drawn with: it eases between the fixed cameras. */
  private view = new THREE.PerspectiveCamera(42, 1, 0.1, 1800);
  private viewCam: CamId | null = null;
  private themeKey = 'default';
  private dynRes = new DynamicResolution();
  private detail = new LowDetail();
  private budget = new HeavyLook();
  private lastRenderAt = 0;
  /** WebGL runs on the processor: the lighter drawing from the first frame, since it always ends there. */
  private software = false;
  private casters = new Set<CarKind>();
  /** Off (reduced motion): the camera cuts between views instead of flying. */
  motion = true;
  /** Off (Settings): the lighter drawing a struggling machine falls back to on its own. */
  effects = true;
  /** On (Settings): the Rings drive is drawn with the effects of realistic.ts over it. Never in the lighter drawing. */
  realistic = false;
  private post: RealisticPass | null = null;
  private postAsked = false;
  private fly: { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number; start: number; dur: number; intro: boolean } | null = null;

  private envTarget: THREE.WebGLRenderTarget;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    // A renderer takes the canvas's pixel size as its CSS size. On a canvas an earlier scene already
    // sized, that would multiply it by the pixel ratio again on every new scene; say the size instead.
    if (canvas.clientWidth > 0 && canvas.clientHeight > 0) this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    this.renderer.setPixelRatio(this.fullPixelRatio());
    this.renderer.setClearColor(COLORS.bg);
    this.renderer.autoClear = false;
    if (diagAsked() !== null) { const gl = this.renderer.getContext(); diagNote('depth', String(gl.getParameter(gl.DEPTH_BITS))); }
    installGrade(this.renderer);
    this.software = isSoftware(this.renderer.getContext());
    noteProcessorDrawing(this.software);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // blurred by the light's shadow radius
    if (import.meta.env.VITE_PERF) installPerfProbe(this.renderer, () => this.dynRes.scale); // measurement builds only, see perf-probe.ts
    this.scene.fog = new THREE.Fog(COLORS.bg, 40, 130);
    const mk = (fov: number, pos: Vec3, look: Vec3) => {
      const c = new THREE.PerspectiveCamera(fov, 1, 0.1, 400);
      c.position.set(...pos); c.lookAt(...look);
      return c;
    };
    this.cams = {
      main: mk(42, [3.8, 3.2, -13], [0, 0.5, 4]),
      ball: mk(42, [4.6, 4.2, -16.6], [0, 1.6, 4]), // further back: the ball is as big as Rocket League's
      thumb: mk(30, [2.6, 2.7, -8.8], [0, 0.4, 0.2]),
      menu: mk(40, [7.2, 3.2, -12], [2.6, 0, 0]),
      practice: mk(40, [2.6, 3.4, -12.5], [-2.4, 0, 0]),
      side: mk(38, [-15, 1.4, 2.8], [0, 0, 2.8]),
      preview: mk(30, [-4.6, 3.2, 6.6], [0, 0.5, 0.3]),
      ballpick: mk(30, [1.6, 1.5, 13.8], [0, 0, 0]), // a lone ball at the origin, filling the tile
      rings: new THREE.PerspectiveCamera(58, 1, 0.1, 1800),
    };
    this.scene.add(this.fill);
    // The key light casts the one shadow map, a small one held tight around the player's car.
    const key = this.key;
    key.position.copy(KEY_DIR).multiplyScalar(KEY_DISTANCE);
    key.castShadow = false; // render() turns it on: until then no shader carries the shadow code
    key.shadow.mapSize.set(CAR_SHADOW.size, CAR_SHADOW.size);
    key.shadow.radius = CAR_SHADOW.radius;
    key.shadow.bias = CAR_SHADOW.bias;
    key.shadow.normalBias = CAR_SHADOW.normalBias;
    const sc = key.shadow.camera;
    sc.left = sc.bottom = -SHADOW_HALF; sc.right = sc.top = SHADOW_HALF;
    sc.near = CAR_SHADOW.near; sc.far = CAR_SHADOW.far;
    sc.layers.set(SHADOW_LAYER);
    this.scene.add(key, key.target);
    this.rim.position.set(-6, 2, 8);
    this.scene.add(this.rim);
    // Lightweight procedural environment map so glossy paint, glass and alloy rims catch crisp reflections.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.42;
    room.dispose();
    pmrem.dispose();
    this.hitbox.position.set(...(HITBOX.max.map((v, i) => (v + HITBOX.min[i]) / 2) as Vec3));
    this.hitbox.visible = false;
    this.player.add(this.hitbox);
    for (const [r, len, color, op] of [[0.34, 2.2, 0xff7a1a, 0.7], [0.18, 1.5, 0xfff0b0, 0.95]] as const) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, len, 20), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending }));
      cone.rotation.x = -Math.PI / 2; // apex points -Z, out of the back
      cone.position.z = -len / 2;
      this.flame.add(cone);
    }
    // A glow that always faces the camera, so the boost reads from behind too, where the cones are seen end-on.
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffa040, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.set(1.6, 1.6, 1);
    glow.position.z = -0.25;
    this.flame.add(glow);
    this.flame.visible = false;
    this.player.add(this.flame);
    for (const [r, len, color, op] of [[0.3, 0.92, 0xff7d1e, 0.58], [0.15, 0.58, 0xfff1ba, 0.85]] as const) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, len, 16), mat);
      cone.rotation.x = Math.PI; // apex points -Y, straight down out of the car's belly
      cone.position.y = -len / 2;
      this.jumpFlame.add(cone);
      this.jumpFlameMats.push({ mat, baseOpacity: op });
    }
    const jGlowMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff9a38, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending });
    const jGlow = new THREE.Sprite(jGlowMat);
    jGlow.scale.set(1.35, 0.9, 1);
    jGlow.position.y = -0.18;
    this.jumpFlame.add(jGlow);
    this.jumpFlameMats.push({ mat: jGlowMat, baseOpacity: 0.72 });
    this.jumpFlame.visible = false;
    this.player.add(this.jumpFlame);
    for (const o of [this.flame, this.jumpFlame, this.smoke.points, this.trail.points, this.dust.points, this.jumpFire.points, this.jumpSmoke.points]) o.userData.warm = true;
    for (const side of [-1, 1]) {
      const streak = new THREE.Mesh(new THREE.ConeGeometry(0.16, 6.5, 8), new THREE.MeshBasicMaterial({ color: 0xd8f2ff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
      streak.rotation.x = -Math.PI / 2; // apex points -Z, out of the back
      streak.position.set(side * 0.8, -0.28, -3.25);
      this.sonic.add(streak);
    }
    this.sonic.visible = false;
    this.player.add(this.sonic);
    const ballBody = this.ball.children[0];
    ballBody.castShadow = true;
    ballBody.layers.enable(SHADOW_LAYER);
    this.scene.add(this.player, this.ghost, this.ball, this.ballOut, this.smoke.points, this.trail.points, this.dust.points, this.jumpFire.points, this.jumpSmoke.points);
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
    this.ring = r1;
    for (let i = 0; i < 2; i++) {
      const b = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.05, 6, 72), new THREE.MeshBasicMaterial({ color: ZONE.in, transparent: true, opacity: 0, depthWrite: false }));
      b.visible = false;
      this.bursts.push(b);
      this.arrival.add(b);
    }
    this.arrival.add(r1, stem, pad);
    this.scene.add(this.arena, this.arrival);
  }

  /**
   * Load both car GLBs, at most `MODEL_CONCURRENCY` at a time, requested in `CAR_KINDS` order.
   * Progress is reported per finished essential resource. A model that arrives is kept even when
   * another one fails, so a retry asks only for what is missing; after a failure no further model
   * is started, the ones in flight are awaited, and the first error is thrown once.
   */
  async load(onProgress: (done: number, total: number, label: 'cars' | 'arena') => void) {
    const loader = new GLTFLoader();
    const total = CAR_KINDS.length + 1;
    let done = 0;
    const missing: CarKind[] = [];
    for (const kind of CAR_KINDS) {
      if (this.playerModels[kind]) onProgress(++done, total, 'cars'); // already loaded before a retry
      else missing.push(kind);
    }
    const failures: unknown[] = [];
    let next = 0;
    const worker = async () => {
      while (next < missing.length && !failures.length) {
        const kind = missing[next++];
        try {
          const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${kind}.glb`);
          this.installCar(kind, gltf.scene);
          onProgress(++done, total, 'cars');
        } catch (e) {
          failures.push(e);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(MODEL_CONCURRENCY, missing.length) }, worker));
    if (failures.length) throw failures[0];
    if (!this.arena.children.length) this.buildArena();
    onProgress(++done, total, 'arena');
    this.setCar('rally');
  }

  private installCar(kind: CarKind, model: THREE.Group) {
    model.position.set(...MODEL_SHIFT); // turns about the same point as in Rocket League
    const bb = new THREE.Box3().setFromObject(model);
    this.halfExtents[kind] = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    this.middle[kind] = bb.getCenter(new THREE.Vector3());
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshStandardMaterial;
      m.roughnessMap = roughnessMap();
      m.vertexColors = true; // also the parts without baked occlusion: one shader for the whole car
    });
    this.playerModels[kind] = this.makePlayer(model);
    this.rigWheels(kind, this.playerModels[kind]);
    this.ghostModels[kind] = this.makeGhost(model);
    // Back-face shell a little larger than the car: it shows only around the silhouette.
    const shape = joinShape(model, (n) => !SKIP_HULL.test(n));
    const hull = new THREE.Mesh(shape, this.hullMat);
    hull.position.copy(model.position);
    hull.scale.setScalar(1.028);
    hull.visible = false;
    this.hulls[kind] = hull;
    this.player.add(this.playerModels[kind], hull);
    this.ghostSolid[kind] = this.makeSolidGhost(model);
    this.ghost.add(this.ghostModels[kind], this.ghostSolid[kind]);
  }

  /** A coarse copy of the car on screen casts its shadow: one draw, and no other camera sees it. Built the first time it is needed. */
  private ensureCaster() {
    const model = this.playerModels[this.car], hull = this.hulls[this.car];
    if (!model || !hull || this.casters.has(this.car)) return;
    this.casters.add(this.car);
    const caster = new THREE.Mesh(coarseShape(hull.geometry, SHADOW_CELL), this.casterMat);
    caster.layers.set(SHADOW_LAYER);
    caster.castShadow = true;
    model.add(caster);
  }

  /** Find the wheel pieces of the player's model, so they can steer and roll. */
  private rigWheels(kind: CarKind, m: THREE.Object3D) {
    const parts: WheelPart[] = [];
    const rear: THREE.Object3D[] = [], ahead: THREE.Object3D[] = [];
    let radius = 0, bottom = Infinity;
    m.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !WHEEL_PART.test(o.name)) return;
      const front = o.position.z > 0;
      parts.push({ node: o, base: o.quaternion.clone(), baseY: o.position.y, front, rolls: !NO_ROLL.test(o.name), wheel: (front ? 0 : 2) + (o.position.x > 0 ? 0 : 1), hang: 0 });
      if (!TYRE.test(o.name)) return;
      (front ? ahead : rear).push(o);
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox!;
      radius = Math.max(radius, (bb.max.y - bb.min.y) / 2);
      bottom = Math.min(bottom, o.position.y + bb.min.y);
    });
    const root = parts[0]?.node.parent;
    if (root) {
      const chassis = new THREE.Group();
      for (const child of root.children.filter((o) => !WHEEL_PART.test(o.name))) chassis.add(child);
      root.add(chassis);
      this.chassis[kind] = chassis;
      this.rigLinks(kind, chassis, parts);
    }
    this.restDrop[kind] = Number.isFinite(bottom) ? Math.max(0, FLIGHT.carRestHeight + MODEL_SHIFT[1] + bottom) : 0;
    this.wheelParts[kind] = parts;
    this.rearTyres[kind] = rear;
    this.frontTyres[kind] = ahead;
    this.wheelRadius[kind] = radius || 0.4;
  }

  /**
   * The body's clearance over the ground, how far each wheel may travel (a third of its diameter, as
   * on the game's car) and the links to the hubs, whose outer ends will follow the wheels.
   */
  private rigLinks(kind: CarKind, chassis: THREE.Object3D, parts: WheelPart[]) {
    const hubs = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const p of parts) {
      if (!TYRE.test(p.node.name) || !(p.node instanceof THREE.Mesh)) continue;
      hubs[p.wheel].copy(p.node.position);
      const bb = p.node.geometry.boundingBox!;
      const hang = (bb.max.y - bb.min.y) / 3;
      for (const other of parts) if (other.wheel === p.wheel) other.hang = hang;
    }
    this.hubs[kind] = hubs;
    const links: Links[] = [];
    let low = Infinity;
    for (const o of chassis.children) {
      if (!(o instanceof THREE.Mesh)) continue;
      if (!LINKS.test(o.name)) {
        o.geometry.computeBoundingBox();
        low = Math.min(low, o.position.y + o.geometry.boundingBox!.min.y);
        continue;
      }
      // Its own copy: the ghost and the outline share the model's and stay as built.
      o.geometry = o.geometry.clone();
      o.frustumCulled = false;
      const at = o.geometry.getAttribute('position');
      const base = new Float32Array(at.array), wheel = new Uint8Array(at.count), take = new Float32Array(at.count);
      for (let i = 0; i < at.count; i++) {
        const x = at.getX(i), front = at.getZ(i) > 0;
        wheel[i] = (front ? 0 : 2) + (x > 0 ? 0 : 1);
        const from = front ? LINK_IN.front : LINK_IN.rear, to = Math.abs(hubs[wheel[i]].x) - HUB_IN;
        take[i] = Math.max(0, Math.min(1, (Math.abs(x) - from) / (to - from)));
      }
      links.push({ geometry: o.geometry, base, wheel, take });
    }
    this.links[kind] = links;
    this.bodyClear[kind] = Math.max(0, FLIGHT.carRestHeight + MODEL_SHIFT[1] + low);
  }

  /** Stretch the links so their outer ends are still on the hubs, wherever body and wheels have gone. */
  private poseLinks(kind: CarKind) {
    const chassis = this.chassis[kind], hubs = this.hubs[kind];
    if (!chassis || !hubs) return;
    this.qBack.copy(chassis.quaternion).invert();
    for (let i = 0; i < 4; i++) {
      const moved = this.hubMoves[i];
      // The hub's new place as the body sees it, less where the body was built to meet it.
      moved.copy(hubs[i]);
      for (const p of this.wheelParts[kind]) {
        if (p.wheel !== i) continue;
        moved.y += p.node.position.y - p.baseY;
        break;
      }
      moved.sub(chassis.position).applyQuaternion(this.qBack).sub(hubs[i]);
    }
    for (const l of this.links[kind] ?? []) {
      const at = l.geometry.getAttribute('position') as THREE.BufferAttribute;
      const out = at.array as Float32Array;
      for (let i = 0; i < l.wheel.length; i++) {
        const m = this.hubMoves[l.wheel[i]], k = l.take[i], j = i * 3;
        out[j] = l.base[j] + m.x * k;
        out[j + 1] = l.base[j + 1] + m.y * k;
        out[j + 2] = l.base[j + 2] + m.z * k;
      }
      at.needsUpdate = true;
    }
  }

  /**
   * Turn the front wheels to `w.steer`, roll all four with the speed and let the rear tyres smoke.
   * Null puts the wheels straight and clears the smoke and the dust. `dt` is the time that passed (0 while paused).
   */
  setWheels(w: WheelState | null, dt: number) {
    if (!w) {
      if (this.wheelsPosed) {
        for (const k of CAR_KINDS) for (const p of this.wheelParts[k] ?? []) p.node.quaternion.copy(p.base);
        this.wheelsPosed = false;
        this.smoke.clear();
        this.trail.clear();
        this.dust.clear();
        this.jumpFire.clear();
        this.jumpSmoke.clear();
      }
      this.jumpFlame.visible = false;
      this.jumpFlameT = 0;
      this.jumpBurstDue = false;
      this.wheelRoll = this.wheelRollRate = this.smokeAmount = this.smokeDt = this.dustDue = 0;
      return;
    }
    const rate = w.grounded ? w.speed / (this.wheelRadius[this.car] ?? 0.4) : this.wheelRollRate * Math.exp(-0.8 * dt);
    this.wheelRollRate = rate;
    this.wheelRoll = (this.wheelRoll + Math.max(-MAX_ROLL_STEP, Math.min(MAX_ROLL_STEP, rate * dt))) % (Math.PI * 2);
    // The car's right is -X, so a turn to the right is a negative turn about +Y.
    this.qSteer.setFromAxisAngle(AXIS_Y, -w.steer);
    this.qRoll.setFromAxisAngle(AXIS_X, this.wheelRoll);
    for (const p of this.wheelParts[this.car] ?? []) {
      p.node.quaternion.copy(p.base);
      if (p.rolls) p.node.quaternion.premultiply(this.qRoll);
      if (p.front) p.node.quaternion.premultiply(this.qSteer);
    }
    this.wheelsPosed = true;
    this.smokeAmount = w.smoke;
    this.smokeDt = dt;
  }

  /** Raise the dust of a landing, at a strength in (0, 1]: it goes out from under the wheels with the next frame drawn. */
  landDust(strength: number) { this.dustDue = Math.max(this.dustDue, strength); }

  /** Fire the subtle under-car jump thruster jet, and when jumping from a surface disperse radial fire & smoke across it. */
  jumpThrust(onSurface = true) {
    this.jumpFlameT = JUMP_THRUST.durSec;
    if (onSurface) this.jumpBurstDue = true;
  }

  /**
   * Pose the player's car on its suspension: the body leans and dips, the wheels stay with the
   * ground or hang. Null puts the model back as it was built. With reduced motion there is no lean.
   */
  setSuspension(s: SuspensionView | null) {
    if (!s) {
      if (!this.sprung) return;
      this.sprung = false;
      for (const k of CAR_KINDS) {
        for (const p of this.wheelParts[k] ?? []) p.node.position.y = p.baseY;
        this.chassis[k]?.position.set(0, 0, 0);
        this.chassis[k]?.quaternion.identity();
        this.poseLinks(k);
      }
      this.flame.position.copy(this.flameBase);
      this.flame.quaternion.identity();
      this.jumpFlame.position.copy(this.jumpFlameBase);
      this.jumpFlame.quaternion.identity();
      this.sonic.position.copy(this.flame.position);
      this.sonic.quaternion.identity();
      return;
    }
    this.sprung = true;
    const lean = this.motion ? 1 : 0;
    // The car's right is -X: nose down is a turn about +X, top to the left a turn about -Z.
    this.qPitch.setFromAxisAngle(AXIS_X, s.pitch * lean);
    // The body stops where its underside meets the ground, or a third of a wheel down.
    // A third of a wheel is the same travel the wheels hang by.
    const clear = Math.min(this.bodyClear[this.car] ?? Infinity, this.wheelParts[this.car]?.[0]?.hang ?? Infinity);
    const over = Math.max(0, s.lift - clear), heave = Math.max(-clear, s.heave) + over;
    const chassis = this.chassis[this.car];
    if (chassis) {
      chassis.quaternion.setFromAxisAngle(AXIS_Z, -s.roll * lean).multiply(this.qPitch);
      // About the car's pivot, which the model sits `MODEL_SHIFT` away from.
      this.vPivot.set(-MODEL_SHIFT[0], -MODEL_SHIFT[1], -MODEL_SHIFT[2]);
      chassis.position.copy(this.vPivot).applyQuaternion(chassis.quaternion).negate().add(this.vPivot);
      chassis.position.y += heave;
      this.flame.quaternion.copy(chassis.quaternion);
      this.flame.position.copy(this.flameBase).applyQuaternion(chassis.quaternion);
      this.flame.position.y += heave;
      this.jumpFlame.quaternion.copy(chassis.quaternion);
      this.jumpFlame.position.copy(this.jumpFlameBase).applyQuaternion(chassis.quaternion);
      this.jumpFlame.position.y += heave;
      this.sonic.position.copy(this.flame.position);
      this.sonic.quaternion.copy(this.flame.quaternion);
    }
    // Each wheel moves independently within its suspension travel: compressing upward when `droop < 0`
    // and extending downward when `droop > 0`.
    const rest = this.restDrop[this.car] ?? 0;
    for (const p of this.wheelParts[this.car] ?? []) {
      p.node.position.y = p.baseY + Math.min(p.hang, Math.max(-p.hang, -rest - s.droop[p.wheel])) + s.lift;
    }
    this.poseLinks(this.car);
  }

  private warmed = false;
  /**
   * Ask for the shaders of what is hidden until something happens in a flight (the flame, the smoke, the boost's
   * trail, the flash of a ring: whatever is marked `userData.warm`), on the first frame of Rings. Left to their
   * first use, each holds the picture while it compiles, in the middle of a boost or at a ring.
   */
  private warmShaders() {
    if (this.warmed) return;
    this.warmed = true;
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => { if (o.userData.warm) hidden.push(o); });
    for (const o of hidden) this.renderer.compile(o, this.cams.rings, this.scene);
  }

  /** Move the smoke and the dust on and puff them out under the tyres, where the player's car is drawn now. */
  private stepSmoke() {
    const tyres = this.rearTyres[this.car] ?? [];
    // A landing raises its dust on the first frame in which time passes: a pause holds it back.
    const thud = this.smokeDt > 0 ? this.dustDue : 0, dusty = thud > 0 && this.player.visible && !this.lowDetail;
    const jumpBurst = this.smokeDt > 0 && this.jumpBurstDue && this.player.visible && !this.lowDetail;
    if ((this.smokeAmount > 0 && tyres.length) || dusty || jumpBurst) {
      this.player.updateMatrixWorld(true);
      this.vUp.set(0, 1, 0).applyQuaternion(this.player.quaternion).normalize();
      const r = this.wheelRadius[this.car] ?? 0.4;
      const under = (tyre: THREE.Object3D, out: THREE.Vector3) => tyre.getWorldPosition(out).addScaledVector(this.vUp, -r * 0.75);
      for (let i = 0; i < Math.min(tyres.length, this.smokeAt.length); i++) under(tyres[i], this.smokeAt[i]);
      if (dusty) {
        const all = [...tyres, ...(this.frontTyres[this.car] ?? [])], count = Math.min(all.length, this.dustAt.length);
        for (let i = 0; i < count; i++) under(all[i], this.dustAt[i]);
        this.dust.burst(Math.round(DUST_PUFFS[0] + (DUST_PUFFS[1] - DUST_PUFFS[0]) * thud), thud, this.dustAt, count);
      }
      if (jumpBurst) {
        this.player.getWorldPosition(this.jumpAt).addScaledVector(this.vUp, -FLIGHT.carRestHeight);
        this.jumpFire.burstRing(JUMP_THRUST.firePuffs, 1, this.jumpAt, this.vUp);
        this.jumpSmoke.burstRing(JUMP_THRUST.smokePuffs, 1, this.jumpAt, this.vUp);
      }
    }
    if (this.smokeDt > 0) {
      this.dustDue = 0;
      this.jumpBurstDue = false;
      if (this.jumpFlameT > 0) this.jumpFlameT = Math.max(0, this.jumpFlameT - this.smokeDt);
    }
    if (this.jumpFlameT > 0 && this.player.visible) {
      const p = this.jumpFlameT / JUMP_THRUST.durSec;
      const flick = 0.9 + 0.1 * Math.sin(performance.now() * 0.08);
      const sXZ = (0.45 + 0.55 * p) * flick;
      const sY = Math.pow(p, 0.65) * flick;
      this.jumpFlame.visible = true;
      this.jumpFlame.scale.set(sXZ, sY, sXZ);
      for (const m of this.jumpFlameMats) m.mat.opacity = m.baseOpacity * p;
    } else {
      this.jumpFlame.visible = false;
    }
    this.smoke.step(this.smokeDt, this.smokeAmount, this.smokeAt, Math.min(tyres.length, this.smokeAt.length));
    this.dust.step(this.smokeDt, 0, this.dustAt, 0);
    this.jumpFire.step(this.smokeDt, 0, this.dustAt, 0);
    this.jumpSmoke.step(this.smokeDt, 0, this.dustAt, 0);
    // The trail starts where the flame ends. Not in the lighter drawing: it is the one effect here that adds to the picture's fill.
    const burning = this.flame.visible && this.player.visible && !this.lowDetail;
    if (burning) {
      this.flame.updateWorldMatrix(true, false);
      this.flame.localToWorld(this.trailAt[0].set(0, 0, -TRAIL_BACK));
    }
    this.trail.step(this.smokeDt, burning ? 1 : 0, this.trailAt, 1);
    this.smokeDt = 0;
  }

  /** Keep a model's tyres at hand so the ones that have to touch the ball can be lit. */
  private addTyres(m: THREE.Object3D, lit: THREE.Material) {
    m.traverse((o) => { if (o instanceof THREE.Mesh && TYRE.test(o.name)) this.tyres.push({ mesh: o, front: o.position.z > 0, base: o.material as THREE.Material, lit }); });
  }
  /** Light the tyres a touch uses: one pair, all four for a reset, none for the rest. */
  private lightTyres(part: TouchPart | null) {
    for (const w of this.tyres) w.mesh.material = part === 'reset' || (part === 'front' && w.front) || (part === 'rear' && !w.front) ? w.lit : w.base;
  }

  private makePlayer(src: THREE.Object3D) {
    const m = assembleCar(src, true);
    this.addTyres(m, this.tyreLit);
    for (const o of m.children) o.receiveShadow = true;
    m.add(new THREE.LineSegments(joinEdges(src, (n) => !SKIP_EDGE.test(n), EDGE_ANGLE), this.playerLine));
    return m;
  }

  private makeGhost(src: THREE.Object3D) {
    const m = new THREE.Group();
    m.position.copy(src.position);
    const shown = (n: string) => !SKIP_GHOST_EDGE.test(n), marker = (n: string) => n.startsWith('marker');
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => { const o = new THREE.Mesh(geo, mat); o.renderOrder = 2; m.add(o); return o; };
    add(joinShape(src, (n) => shown(n) && !marker(n) && !TYRE.test(n)), this.ghostFill);
    add(joinShape(src, marker), this.ghostMark);
    src.updateMatrixWorld(true);
    src.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !TYRE.test(o.name)) return;
      const t = add(o.geometry, this.ghostFill); // apart: a touch lights single tyres
      t.name = o.name; t.position.copy(o.position); t.quaternion.copy(o.quaternion); t.scale.copy(o.scale);
    });
    const edges = new THREE.LineSegments(joinEdges(src, shown, EDGE_ANGLE), this.ghostLine);
    edges.renderOrder = 3;
    m.add(edges);
    // Shape cues that do not rely on colour: a cone for the nose, a fin for the roof.
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.95, 4), this.noseMark);
    cone.rotation.x = Math.PI / 2; cone.position.set(0, -0.1, 2.7);
    cone.renderOrder = 3;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.9), this.ghostMark);
    fin.position.set(0, 0.95, -0.4);
    for (const x of [cone, fin]) { x.add(new THREE.LineSegments(new THREE.EdgesGeometry(x.geometry), x === cone ? this.noseLine : this.ghostLine)); m.add(x); }
    this.addTyres(m, this.tyreLitGhost);
    return m;
  }

  private makeSolidGhost(src: THREE.Object3D) {
    const m = assembleCar(src, false);
    const faded = new Map<THREE.Material, THREE.Material>();
    m.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      let mat = faded.get(o.material);
      if (!mat) {
        mat = (o.material as THREE.Material).clone();
        mat.transparent = true;
        faded.set(o.material, mat);
        this.solidMats.push(mat);
      }
      o.material = mat;
      o.renderOrder = 1;
    });
    const lit = this.tyreLit.clone();
    lit.transparent = true;
    this.solidMats.push(lit);
    this.addTyres(m, lit);
    return m;
  }

  setCar(kind: CarKind) {
    this.car = kind;
    if (this.halfExtents[kind]) {
      this.flame.position.set(this.middle[kind].x, this.middle[kind].y, this.middle[kind].z - this.halfExtents[kind].z - 0.05);
      const bellyY = -FLIGHT.carRestHeight + (this.bodyClear[kind] ?? 0.25) + 0.02;
      this.jumpFlame.position.set(this.middle[kind].x, bellyY, this.middle[kind].z);
    }
    this.flameBase.copy(this.flame.position);
    this.jumpFlameBase.copy(this.jumpFlame.position);
    this.sonic.position.copy(this.flame.position);
    for (const k of CAR_KINDS) if (this.hulls[k]) this.hulls[k].visible = this.outline !== 'out' && k === kind;
    for (const k of CAR_KINDS) if (this.ghostSolid[k]) this.ghostSolid[k].visible = k === kind && this.solidAmount > 0.02;
    for (const k of CAR_KINDS) {
      if (this.playerModels[k]) this.playerModels[k].visible = k === kind;
      if (this.ghostModels[k]) this.ghostModels[k].visible = k === kind;
    }
  }
  /** Show the supersonic streaks off the rear wheels. */
  setSupersonic(on: boolean) {
    this.sonic.visible = on;
    if (on) this.sonic.scale.z = 0.85 + 0.15 * Math.sin(performance.now() * 0.02);
  }
  /** Show the boost flame. It flickers a little so it reads as fire, not as a fixed part of the car. */
  setBoost(on: boolean) {
    this.flame.visible = on;
    if (!on) return;
    const f = 0.85 + 0.15 * Math.sin(performance.now() * 0.045) * Math.cos(performance.now() * 0.031);
    this.flame.scale.set(f, f, 0.8 + 0.4 * f);
  }
  setPlayer(q: Quat, visible = true, pos: Vec3 = [0, 0, 0]) {
    this.player.visible = visible;
    this.player.quaternion.set(q[0], q[1], q[2], q[3]);
    this.player.position.set(...pos);
    // The light keeps its direction and follows the car, so the shadow map can stay small and sharp.
    this.key.target.position.copy(this.player.position);
    this.key.position.copy(this.player.position).addScaledVector(KEY_DIR, KEY_DISTANCE);
  }
  setGhost(q: Quat, pos: Vec3, visible = true) {
    this.ghost.visible = visible;
    this.ghost.quaternion.set(q[0], q[1], q[2], q[3]);
    this.ghost.position.set(...pos);
    const d = Math.hypot(pos[0], pos[1], pos[2]);
    const k = Math.min(1, Math.max(0, (d - 4) / 12)), s = k * k * (3 - 2 * k);
    // Far: the car in its real colours. Near: the cyan see-through ghost.
    this.solidAmount = s;
    this.ghostFill.opacity = 0.28 * (1 - s);
    for (const m of this.solidMats) { m.opacity = s; m.depthWrite = s > 0.6; }
    for (const kind of CAR_KINDS) if (this.ghostSolid[kind]) this.ghostSolid[kind].visible = kind === this.car && s > 0.02;
  }
  /**
   * Show the safe zone for a target pose. The box is the car's own box grown by what a turn
   * of `tolDeg` can add on each side. It is a visual aid: the pass rule is the angle, and the
   * colour follows that same rule.
   */
  setZone(z: { q: Quat; tolDeg: number } | null) {
    const h = this.halfExtents[this.car];
    this.zone.visible = !!z && !!h;
    if (!z || !h) return;
    const a = (z.tolDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    this.zone.scale.set(h.x * c + Math.max(h.y, h.z) * s, h.y * c + Math.max(h.x, h.z) * s, h.z * c + Math.max(h.x, h.y) * s);
    this.zone.quaternion.set(z.q[0], z.q[1], z.q[2], z.q[3]);
    this.zone.position.copy(this.middle[this.car]).applyQuaternion(this.zone.quaternion);
  }
  /**
   * A football: truncated icosahedron, black pentagons on white hexagons, smooth shaded.
   * Children stay `[body, lines, patch, widePatch]`: the rest of the scene indexes them.
   */
  private makeBall() {
    const { geo, seams } = ballGeometry();
    // The map multiplies the vertex colours: the pentagons show it once painted white, the hexagons read a white pixel.
    const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, map: this.skinMaps.classic, vertexColors: true, roughness: 0.45, metalness: 0.05, transparent: true }));
    body.receiveShadow = true;
    const lines = new THREE.LineSegments(seams, new THREE.LineBasicMaterial({ color: BALL.line, transparent: true, opacity: 0.8 }));
    lines.scale.setScalar(1.004);
    // Painted contact zone: a cap on the side that meets the car. Hidden unless asked for.
    const cap = (a: number) => {
      const patch = new THREE.Mesh(new THREE.SphereGeometry(1.02, 24, 8, 0, Math.PI * 2, 0, a), new THREE.MeshBasicMaterial({ color: PATCH.out, transparent: true, opacity: 0.92 }));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(Math.sin(a) * 1.02, 0.025, 6, 40), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      rim.rotation.x = Math.PI / 2; rim.position.y = Math.cos(a) * 1.02;
      patch.add(rim);
      patch.visible = false;
      return patch;
    };
    const g = new THREE.Group();
    g.add(body, lines, cap(0.62), cap(0.95));
    g.visible = false;
    return g;
  }
  /** Print `skin` on both balls. A flag still loading shows the classic ball until it is ready. */
  setBallSkin(skin: BallSkin) {
    this.ballSkin = skin;
    let map = this.skinMaps[skin];
    if (!map) { this.loadSkin(skin as Exclude<BallSkin, 'classic'>); map = this.skinMaps.classic!; }
    for (const g of [this.ball, this.ballOut]) ((g.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial).map = map;
    // Both balls share the geometry, so this paints the pentagons of both: black on the classic ball, white under a flag.
    const want = map === this.skinMaps.classic ? BLACK : WHITE;
    if (this.pentPaint !== want) { this.pentPaint = want; paintPentagons(ballGeometry(), want); }
  }
  private pentPaint = BLACK;
  private loadSkin(skin: Exclude<BallSkin, 'classic'>) {
    this.skinMaps[skin] = this.skinMaps.classic; // one request only
    const img = new Image();
    img.onload = () => {
      this.skinMaps[skin] = flagTexture(img, this.renderer.capabilities.getMaxAnisotropy());
      if (this.ballSkin === skin) this.setBallSkin(skin);
    };
    img.src = `${import.meta.env.BASE_URL}${SKIN_FLAG[skin]}`;
  }
  /** A skin tile: only the ball, at the origin, turned by `spin`, for the `ballpick` camera. */
  previewBall(skin: BallSkin, spin: number) {
    this.setBallSkin(skin);
    this.setEnv(false);
    this.player.visible = this.ghost.visible = this.path.visible = this.zone.visible = this.ballOut.visible = false;
    this.ball.visible = true;
    this.ball.position.set(0, 0, 0);
    this.ball.scale.setScalar(BALL_RADIUS);
    const [body, lines, small, wide] = this.ball.children as [THREE.Mesh, THREE.LineSegments, THREE.Mesh, THREE.Mesh];
    small.visible = wide.visible = false;
    body.rotation.set(0.35, spin, 0); lines.rotation.copy(body.rotation);
  }
  /** Centre of a ball resting on the hitbox of a car at the origin; `real` goes from a perfect touch (0) to the pose the car is in (1). */
  private ballOffset(b: BallView, real = 1): THREE.Vector3 {
    const ideal = contactDistance(PART_AXIS[b.part]);
    return new THREE.Vector3(...b.dir).multiplyScalar(b.car ? ideal + (contactDistance(fromCar(b.car, b.dir)) - ideal) * real : ideal);
  }
  /** The player's hitbox: green once the touch is good. */
  setHitbox(state: ZoneState | null) {
    this.hitbox.visible = !!state;
    if (state) this.hitbox.material.color.setHex(ZONE[state]);
  }
  /**
   * Show the ball next to a ghost at `at`, or hide it. It turns as it travels.
   * `patch` paints the zone the car has to meet: amber, or green once the car is lined up.
   */
  setBall(b: BallView | null, at: Vec3 = [0, 0, 0], patch: 'out' | 'in' | null = null) {
    this.ball.visible = !!b;
    this.lightTyres(b?.part ?? null);
    if (!b) return;
    const d = Math.hypot(at[0], at[1], at[2]);
    // Only near contact does the ball follow the car's real pose, so it does not bob while far away.
    this.ball.position.copy(this.ballOffset(b, Math.max(0, 1 - d / 8))).add(new THREE.Vector3(...at));
    this.ball.scale.setScalar(BALL_RADIUS);
    const [body, lines, small, wide] = this.ball.children as [THREE.Mesh, THREE.LineSegments, THREE.Mesh, THREE.Mesh];
    const mark = WIDE[b.part] ? wide : small;
    small.visible = wide.visible = false;
    body.rotation.set(d * 0.16, d * 0.05, 0); lines.rotation.copy(body.rotation);
    mark.visible = !!patch;
    if (!patch) return;
    mark.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-b.dir[0], -b.dir[1], -b.dir[2]));
    (mark.material as THREE.MeshBasicMaterial).color.setHex(PATCH[patch]);
  }
  /** Screen point just above the ball in the play view (CSS pixels), for its label. Call after render. */
  ballAnchor(): { x: number; y: number } | null {
    if (!this.ball.visible) return null;
    const p = this.ball.position.clone();
    p.y += BALL_RADIUS * 1.12;
    p.project(this.view);
    if (p.z > 1) return null;
    return { x: (p.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (-p.y * 0.5 + 0.5) * this.canvas.clientHeight };
  }
  /**
   * What the ball does after contact: on a hit it is knocked away along the contact line,
   * on a miss it drops away and fades in red.
   */
  ballFx(hit: boolean, b: BallView) {
    const vel = new THREE.Vector3(...b.dir).multiplyScalar(hit ? 40 : 5);
    if (!hit) vel.y -= 15;
    this.ballFxState = { hit, start: performance.now(), from: this.ballOffset(b), vel };
    this.ballOut.scale.setScalar(BALL_RADIUS);
    this.ballOut.children[0].rotation.copy(this.ball.children[0].rotation);
    this.ballOut.children[1].rotation.copy(this.ball.children[0].rotation);
  }
  clearBallFx() { this.ballFxState = null; this.ballOut.visible = false; }
  /** Called for every view: the outgoing ball belongs to the play view only. */
  showBallFx(v: boolean) {
    const f = this.ballFxState;
    const DUR = 0.75;
    const t = f ? (performance.now() - f.start) / 1000 : DUR;
    if (f && t >= DUR) this.ballFxState = null;
    this.ballOut.visible = v && !!f && t < DUR;
    if (!this.ballOut.visible || !f) return;
    const k = t / DUR;
    this.ballOut.position.copy(f.from).addScaledVector(f.vel, t * (1 - 0.35 * k));
    const [body, lines] = this.ballOut.children as unknown as [THREE.Mesh, THREE.LineSegments];
    const bm = body.material as THREE.MeshStandardMaterial, lm = lines.material as THREE.LineBasicMaterial;
    bm.color.setHex(f.hit ? ZONE.in : ZONE.fail).lerp(new THREE.Color(BALL.body), f.hit ? Math.min(1, k * 1.6) : 0);
    bm.opacity = lm.opacity = 1 - k * k;
    bm.depthWrite = k < 0.5;
  }
  /** Start the contact effect. `still` keeps it to a colour flash (reduced motion). */
  ringFx(hit: boolean, still = false) { this.fx = { hit, start: performance.now(), still }; }
  private updateFx() {
    const r = this.ring;
    if (!r) return;
    const m = r.material as THREE.MeshBasicMaterial;
    const f = this.fx, t = f ? (performance.now() - f.start) / 1000 : 9;
    const DUR = 0.7;
    r.visible = !!f && f.hit && t < DUR;
    if (!f || t >= DUR) {
      this.fx = null;
      m.color.setHex(0xffb238); m.opacity = 0.55;
      r.position.set(0, 0, 0); r.rotation.z = 0; r.scale.setScalar(1);
      for (const b of this.bursts) b.visible = false;
      return;
    }
    const k = t / DUR;
    m.color.setHex(f.hit ? ZONE.in : ZONE.fail); m.opacity = 0.55 + 0.45 * (1 - k);
    if (f.still) return;
    if (f.hit) {
      // pop, then two rings blow outwards and fade
      r.scale.setScalar(1 + 0.14 * Math.sin(Math.min(1, k * 2.2) * Math.PI));
      this.bursts.forEach((b, i) => {
        const kb = Math.min(1, Math.max(0, (t - i * 0.12) / (DUR - 0.12)));
        const e = 1 - (1 - kb) * (1 - kb) * (1 - kb);
        b.visible = kb > 0 && kb < 1;
        b.scale.setScalar(1 + 1.7 * e);
        (b.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - kb);
      });
    } else {
      // quick decaying shake
      const d = (1 - k) * (1 - k);
      r.position.x = Math.sin(t * 62) * 0.34 * d;
      r.rotation.z = Math.sin(t * 47) * 0.05 * d;
    }
  }
  setOutline(state: ZoneState) {
    this.outline = state;
    const on = state !== 'out';
    this.playerLine.color.setHex(on ? ZONE[state] : COLORS.player);
    this.playerLine.opacity = on ? 1 : 0.55;
    this.hullMat.color.setHex(on ? ZONE[state] : ZONE.in);
    for (const k of CAR_KINDS) if (this.hulls[k]) this.hulls[k].visible = on && k === this.car;
  }
  setTint(t: Tint) {
    this.ghostLine.color.setHex(COLORS[t]); this.ghostFill.color.setHex(COLORS[t]); this.ghostMark.color.setHex(COLORS[t]);
  }
  /** Dashed approach line. With `ball` it follows the ball instead of the ghost car. */
  setPath(from: Vec3 | null, ball: BallView | null = null) {
    this.path.visible = !!from;
    if (!from) return;
    const end = ball ? this.ballOffset(ball) : new THREE.Vector3();
    this.path.geometry.setFromPoints([new THREE.Vector3(...from).add(end), end]);
    this.path.computeLineDistances();
  }
  setEnv(v: boolean) { this.arena.visible = v; this.arrival.visible = v; }
  /** Drive the dynamic Rings camera directly with no fixed-camera easing. */
  setRingsCamera(pos: Vec3, lookAt: Vec3, fov = 58) {
    const c = this.cams.rings;
    c.position.set(...pos);
    c.lookAt(...lookAt);
    c.fov = fov;
    this.fly = null;
    this.viewCam = 'rings';
  }
  /** Switch between the default dark void theme and an environment-specific theme (e.g. glacier sky). */
  setTheme(theme: { bg: number; fogNear: number; fogFar: number; light?: LightRig } | null) {
    this.setLight(theme?.light ?? ROOM_LIGHT);
    const key = theme ? `${theme.bg}:${theme.fogNear}:${theme.fogFar}` : 'default';
    if (key === this.themeKey) return;
    this.themeKey = key;
    const bg = theme?.bg ?? COLORS.bg;
    this.renderer.setClearColor(bg);
    this.scene.fog = new THREE.Fog(bg, theme?.fogNear ?? 40, theme?.fogFar ?? 130);
  }

  /**
   * The colours and strengths of the three lights and the grade that goes with them (light-rig.ts). Only
   * numbers the shaders already read change, so nothing is compiled and it may be called every frame,
   * as the Gauntlet does while one world turns into the next.
   */
  setLight(l: LightRig) {
    this.key.color.setHex(l.key);
    // With the world's shadows the sun is stronger and the light of the sky weaker: what is in the shade reads as shaded.
    this.lightNow = l;
    this.key.intensity = l.keyPower * (this.wideShadow ? SUNLIT.key : 1);
    this.fill.color.setHex(l.sky);
    this.fill.groundColor.setHex(l.ground);
    this.fill.intensity = l.fillPower * (this.wideShadow ? SUNLIT.fill : 1);
    this.rim.color.setHex(l.rim);
    this.rim.intensity = l.rimPower;
    setGrade(this.renderer, l);
  }

  /**
   * Ease the full-screen camera into its next fixed camera instead of cutting. With `intro`
   * it starts pulled back and high, still inside the fog, and sweeps down onto the car.
   */
  flyTo(cam: CamId, intro = false) {
    const to = this.cams[cam];
    const from = this.viewCam ? this.view : to; // mid-flight the view is where it is: start there
    const pos = from.position.clone(), quat = from.quaternion.clone();
    if (intro) {
      pos.copy(to.position).multiplyScalar(2.3).setY(to.position.y + 14);
      const look = new THREE.Vector3(2.6, 0, 0);
      quat.setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, look, new THREE.Vector3(0, 1, 0)));
    } else if (this.viewCam === cam) return;
    this.fly = { pos, quat, fov: intro ? to.fov + 8 : from.fov, start: performance.now(), dur: intro ? 1.6 : 0.85, intro };
    this.viewCam = cam;
  }
  /** Jump straight to a camera. Used when the fly is cut short or motion is reduced. */
  cutTo(cam: CamId) { this.fly = null; this.viewCam = cam; }
  private updateView(cam: CamId) {
    const to = this.cams[cam];
    if (this.viewCam !== cam) { if (this.motion && this.viewCam) this.flyTo(cam); else this.cutTo(cam); }
    const f = this.fly;
    const t = f ? (performance.now() - f.start) / 1000 / f.dur : 1;
    if (!f || t >= 1) {
      this.fly = null;
      this.view.position.copy(to.position); this.view.quaternion.copy(to.quaternion); this.view.fov = to.fov;
      return;
    }
    // intro: strong ease-out, the sweep lands softly; moves: ease-in-out so it leaves and arrives at rest
    const k = f.intro ? 1 - Math.pow(1 - t, 3) : t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    this.view.position.lerpVectors(f.pos, to.position, k);
    this.view.quaternion.slerpQuaternions(f.quat, to.quaternion, k);
    this.view.fov = f.fov + (to.fov - f.fov) * k;
  }

  /**
   * Inset views (thumbnails, previews, review panes) are drawn first into a corner of the
   * WebGL canvas and copied into a 2D canvas inside their element, so they sit above the
   * HTML panels. Full-screen views are drawn last.
   */
  /** Draw the lighter version: asked for in Settings, no graphics card, or the machine is already at its lowest resolutions. */
  get lowDetail(): boolean {
    return !this.effects || this.software || this.detail.low;
  }

  /** The sharpest pixel ratio drawn: the display's own, capped at 2. */
  private fullPixelRatio(): number {
    return Math.min(devicePixelRatio, 2);
  }

  /**
   * Stop or resume the cast shadow. Off, the map is not drawn and its matrix puts every point outside
   * it, so the shaders skip the lookups. Nothing recompiles after the first time it is on, so it can
   * switch in the middle of a run.
   */
  private setShadow(on: boolean) {
    const s = this.key.shadow;
    if (on) this.key.castShadow = true; // for good: taking it back would recompile every lit shader
    if (s.autoUpdate === on) return;
    s.autoUpdate = on;
    if (!on) s.matrix.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 1);
  }

  private wideShadow = false;
  /** Whether the last frame was drawn as the realistic picture: the setting is on and nothing stood in its way. The Rings world has its meshes cast and take shadows by it. */
  get realisticOn(): boolean {
    return this.wideShadow;
  }
  private lightNow: LightRig = ROOM_LIGHT;
  private readonly vAhead = new THREE.Vector3();
  /**
   * The shadow map for the car alone (as ever) or for the world round it (the realistic picture). Only numbers and
   * the size of the map change: no shader is compiled. three.js makes the map again at its new size on the next frame.
   */
  private setShadowReach(wide: boolean) {
    if (wide === this.wideShadow) return;
    this.wideShadow = wide;
    const s = this.key.shadow, c = s.camera, to = wide ? WORLD_SHADOW : CAR_SHADOW;
    const half = wide ? WORLD_SHADOW.half : SHADOW_HALF;
    c.left = c.bottom = -half; c.right = c.top = half;
    c.near = to.near; c.far = to.far;
    c.updateProjectionMatrix();
    // The world's own meshes are on the first layer: they are drawn into the map only while they cast.
    if (wide) c.layers.enable(0); else c.layers.set(SHADOW_LAYER);
    s.mapSize.set(to.size, to.size);
    s.radius = to.radius; s.bias = to.bias; s.normalBias = to.normalBias;
    this.setLight(this.lightNow);
  }

  /**
   * Stand the wide shadow map over the world ahead of the car, as `cam` looks. It moves by whole points of the map,
   * along the map's own right and up, so a shadow's edge does not crawl while the car moves.
   */
  private aimWorldShadow(cam: THREE.Camera) {
    const ahead = cam.getWorldDirection(this.vAhead);
    ahead.y = 0;
    if (ahead.lengthSq() < 1e-6) ahead.set(0, 0, 1);
    const at = ahead.normalize().multiplyScalar(WORLD_SHADOW.half * WORLD_SHADOW.lead).add(this.player.position);
    const step = (2 * WORLD_SHADOW.half) / WORLD_SHADOW.size;
    const x = Math.round(at.dot(KEY_RIGHT) / step) * step, y = Math.round(at.dot(KEY_UP) / step) * step, z = at.dot(KEY_DIR);
    this.key.target.position.set(0, 0, 0).addScaledVector(KEY_RIGHT, x).addScaledVector(KEY_UP, y).addScaledVector(KEY_DIR, z);
    this.key.position.copy(this.key.target.position).addScaledVector(KEY_DIR, WORLD_SHADOW.distance);
  }

  /**
   * The frame about to be drawn was held up by work that is not drawing (a level being made): it is left out of the
   * count that sets the resolution. Fewer pixels would not have made it any shorter.
   */
  excuseFrame(): void {
    this.excused = true;
  }
  private excused = false;
  /** Only with `?diag` in the address: what the picture is drawn with, written in a corner. */
  private diag = diagReadout();

  render(views: View[]) {
    // Draw fewer pixels when frames run long, so slower graphics hardware keeps its frame rate.
    const now = performance.now();
    const building = this.excused;
    if (this.excused) this.excused = false;
    else if (!this.diag?.fixed && this.dynRes.update(now - this.lastRenderAt)) {
      this.renderer.setPixelRatio(Math.max(0.5, this.fullPixelRatio() * this.dynRes.scale));
    }
    this.detail.update(this.dynRes.scale, views.every((v) => v.cam === 'menu'));
    this.diag?.frame(now, now - this.lastRenderAt, this.dynRes.scale, this.lowDetail, building);
    this.lastRenderAt = now;
    // The realistic picture is for a frame that is the Rings drive and nothing else: a small preview drawn in the same
    // frame (the car picker, opened from the pause) is lit by the room's light and must look as it always has.
    const drive = views.length > 0 && views.every((v) => !v.el && v.cam === 'rings');
    this.budget.update(this.dynRes.scale, this.wideShadow, views.every((v) => v.cam === 'menu'));
    this.setShadowReach(this.realistic && !this.lowDetail && !this.budget.shed && drive);
    // The setting was turned off: its buffers, as large as the screen and several times over, are given back.
    if (!this.realistic && this.post) { this.post.dispose(); this.post = null; this.postAsked = false; }
    this.setShadow(!this.lowDetail);
    if (this.key.shadow.autoUpdate) this.ensureCaster();
    this.updateFx();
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
    // Tyre smoke, the boost's trail and the dust of a landing belong to the Rings drive only.
    this.smoke.points.visible = false;
    this.trail.points.visible = false;
    this.dust.points.visible = false;
    this.jumpFire.points.visible = false;
    this.jumpSmoke.points.visible = false;
    for (const v of views) {
      if (v.el) continue;
      v.before?.();
      if (v.cam === 'rings') {
        this.warmShaders();
        this.smoke.setScale(h * pr * 0.5);
        this.trail.setScale(h * pr * 0.5);
        this.dust.setScale(h * pr * 0.5);
        this.jumpFire.setScale(h * pr * 0.5);
        this.jumpSmoke.setScale(h * pr * 0.5);
        this.stepSmoke();
      }
      this.updateView(v.cam);
      const cam = this.view;
      cam.aspect = w / h;
      cam.zoom = v.cam === 'rings'
        ? Math.min(1, Math.max(0.62, cam.aspect / 1.25))
        : Math.min(1, Math.max(0.5, cam.aspect / 1.5)); // keep the horizontal framing on narrow screens
      if (v.shiftX || v.shiftY) cam.setViewOffset(w, h, -Math.round((v.shiftX ?? 0) * w), -Math.round((v.shiftY ?? 0) * h), w, h); else if (cam.view?.enabled) cam.clearViewOffset();
      cam.updateProjectionMatrix();
      if (this.wideShadow) this.aimWorldShadow(cam);
      const post = v.cam === 'rings' && this.wideShadow ? this.realisticPass() : null;
      if (post) post.render(r, this.scene, cam); else r.render(this.scene, cam);
    }
  }

  /** The effects of the realistic picture, fetched the first time they are wanted: until they arrive the picture is the plain one. */
  private realisticPass(): RealisticPass | null {
    if (!this.postAsked) {
      this.postAsked = true;
      void import('./realistic.ts').then((m) => { if (!this.disposed) this.post = new m.RealisticPass(this.renderer); }, () => { this.postAsked = false; });
    }
    return this.post;
  }

  private disposed = false;
  /**
   * Release what this scene owns on the GPU and stop using the canvas: geometries, materials and
   * textures of everything in the scene graph and of the models kept aside, then the renderer.
   * Left alone: whatever is marked `userData.shared` and the ball geometry, which are built once
   * per session and shared with the next scene. The WebGL context is not thrown away, so a new
   * `Scene3D` can be made on the same canvas. Idempotent; the scene must not be used afterwards.
   */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const keep = (x: { userData: Record<string, unknown> }) => !!x.userData.shared || x === ballGeo?.geo || x === ballGeo?.seams;
    const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>(), texs = new Set<THREE.Texture>();
    const take = (o: THREE.Object3D) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points || o instanceof THREE.Sprite)) return;
      geos.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
    };
    this.scene.traverse(take);
    // Materials that are swapped in and out, so they may not be on a mesh right now.
    for (const m of [this.tyreLit, this.tyreLitGhost, this.hullMat, this.playerLine, this.ghostLine, this.ghostFill, this.ghostMark, this.noseMark, this.noseLine, this.zoneFill, this.zoneLine, ...this.solidMats]) mats.add(m);
    for (const w of this.tyres) { mats.add(w.base); mats.add(w.lit); }
    for (const t of Object.values(this.skinMaps)) if (t) texs.add(t);
    if (this.scene.environment) texs.add(this.scene.environment);
    for (const m of mats) for (const v of Object.values(m)) if (v instanceof THREE.Texture) texs.add(v);
    for (const g of geos) if (!keep(g)) g.dispose();
    for (const m of mats) if (!keep(m)) m.dispose();
    for (const t of texs) if (!keep(t)) t.dispose();
    this.key.dispose(); // and with it the shadow map
    this.post?.dispose();
    this.post = null;
    this.envTarget.dispose(); // the reflections map: a render target, not freed by its texture alone
    this.scene.environment = null;
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.resetState(); // the next renderer on this canvas starts from the default GL state
    this.renderer.dispose();
  }
}

function isSoftware(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  let name = String(gl.getParameter(gl.RENDERER));
  if (name === 'WebKit WebGL') { // Chromium and Safari keep the real name in the extension
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) name = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  }
  return SOFTWARE_GL.test(name);
}

let ballGeo: { geo: THREE.BufferGeometry; seams: THREE.BufferGeometry; pentVerts: number } | null = null;
const WHITE = [0.94, 0.95, 0.98], BLACK = [0.08, 0.09, 0.13];
/** A pentagon's bounding box with one corner up, in units of its circumradius. */
const COS36 = Math.cos(Math.PI / 5), PENT_W = 2 * Math.sin((2 * Math.PI) / 5), PENT_H = 1 + COS36;
/**
 * Truncated icosahedron on the unit sphere: 60 corners, 12 pentagons, 20 hexagons, 90 seams.
 * Each panel is fanned from its centre and split twice more, every point pushed back onto the
 * sphere, so the ball reads round while the panel edges stay crisp. Built once, shared.
 */
function ballGeometry() {
  if (ballGeo) return ballGeo;
  const phi = (1 + Math.sqrt(5)) / 2;
  const V: THREE.Vector3[] = [];
  for (const a of [-1, 1]) for (const b of [-phi, phi]) { V.push(new THREE.Vector3(0, a, b), new THREE.Vector3(a, b, 0), new THREE.Vector3(b, 0, a)); }
  const edgeLen = 2;
  const near = (a: THREE.Vector3, b: THREE.Vector3) => Math.abs(a.distanceTo(b) - edgeLen) < 1e-6;
  const edges: [number, number][] = [];
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) if (near(V[i], V[j])) edges.push([i, j]);
  // Corner of the ball: the point one third along edge (i -> j), keyed by the ordered pair.
  const corners: THREE.Vector3[] = [], onEdge: number[] = [];
  const cornerAt = new Map<string, number>();
  edges.forEach(([i, j], e) => {
    cornerAt.set(`${i}-${j}`, corners.push(V[i].clone().lerp(V[j], 1 / 3)) - 1); onEdge.push(e);
    cornerAt.set(`${j}-${i}`, corners.push(V[j].clone().lerp(V[i], 1 / 3)) - 1); onEdge.push(e);
  });
  const panels: { idx: number[]; black: boolean }[] = [];
  // Pentagons: the five corners that sit next to each icosahedron vertex.
  for (let i = 0; i < 12; i++) panels.push({ idx: edges.filter((e) => e.includes(i)).map((e) => cornerAt.get(`${i}-${e[0] === i ? e[1] : e[0]}`)!), black: true });
  // Hexagons: the six corners on the three edges of each icosahedron face.
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
    if (!(near(V[i], V[j]) && near(V[j], V[k]) && near(V[i], V[k]))) continue;
    panels.push({ idx: [i, j, k].flatMap((a) => [i, j, k].filter((b) => b !== a).map((b) => cornerAt.get(`${a}-${b}`)!)), black: false });
  }
  const pos: number[] = [], col: number[] = [], uv: number[] = [], seam: number[] = [];
  let pentVerts = -1;
  // Texture frame of the panel being built: a pentagon's bounding box, one corner up, maps onto
  // the whole texture; a hexagon reads one pixel of the white band above the flag.
  let frame: ((p: THREE.Vector3) => [number, number]) | null = null;
  const push = (p: THREE.Vector3, c: number[]) => { const n = p.clone().normalize(); pos.push(n.x, n.y, n.z); col.push(...c); uv.push(...(frame ? frame(p) : [0.5, 0.99])); };
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: number[], depth = 2) => {
    // two subdivisions: sixteen triangles per fan slice, so the panel bulges with the sphere
    if (depth === 0) { for (const p of [a, b, c]) push(p, color); return; }
    const ab = a.clone().lerp(b, 0.5), bc = b.clone().lerp(c, 0.5), ca = c.clone().lerp(a, 0.5);
    for (const t of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) tri(t[0], t[1], t[2], color, depth - 1);
  };
  const seamLine = (a: THREE.Vector3, b: THREE.Vector3) => { // four segments, each end pushed onto the sphere
    for (let i = 0; i < 4; i++) { const p = a.clone().lerp(b, i / 4).normalize(), q = a.clone().lerp(b, (i + 1) / 4).normalize(); seam.push(p.x, p.y, p.z, q.x, q.y, q.z); }
  };
  for (const { idx, black } of panels) {
    const pts = idx.map((i) => corners[i]);
    const centre = pts.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(pts.length);
    const n = centre.clone().normalize();
    const u = pts[0].clone().sub(centre).projectOnPlane(n).normalize(), v = n.clone().cross(u);
    const sorted = pts.map((p) => ({ p, a: Math.atan2(p.clone().sub(centre).dot(v), p.clone().sub(centre).dot(u)) })).sort((x, y) => x.a - y.a).map((x) => x.p);
    const c = black ? BLACK : WHITE;
    const R = pts[0].distanceTo(centre);
    // Pentagon frame: corner pts[0] points up (v2 = u), so right is u2 = -v. Seen from outside,
    // u2 points right and v2 up, so the flag is not mirrored. The box is 2 sin 72° wide and 1 + cos 36° tall.
    frame = !black ? null : (p) => { const d = p.clone().sub(centre); return [0.5 - d.dot(v) / (PENT_W * R), (d.dot(u) + COS36 * R) / (PENT_H * R)]; };
    if (!black && pentVerts < 0) pentVerts = pos.length / 3; // pentagons come first: their vertices are a prefix
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i], b = sorted[(i + 1) % sorted.length];
      tri(centre, a, b, c);
      if (black) seamLine(a, b); // pentagon edges: 60 seams, each shared with one hexagon, drawn here once
    }
    if (!black) {
      // seams between two hexagons: both corners sit on the same icosahedron edge
      for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i], b = sorted[(i + 1) % sorted.length];
        const ia = corners.indexOf(a), ib = corners.indexOf(b);
        if (onEdge[ia] !== onEdge[ib] || ia > ib) continue; // pentagon seam, or already drawn by the other hexagon
        seamLine(a, b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos, 3)); // unit sphere: normal is the position
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const seams = new THREE.BufferGeometry();
  seams.setAttribute('position', new THREE.Float32BufferAttribute(seam, 3));
  ballGeo = { geo, seams, pentVerts };
  return ballGeo;
}
/** Vertex colour of the pentagons: black on the classic ball, white under a flag so the print shows true. */
function paintPentagons(g: { geo: THREE.BufferGeometry; pentVerts: number }, c: number[]) {
  const a = g.geo.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < g.pentVerts; i++) a.setXYZ(i, c[0], c[1], c[2]);
  a.needsUpdate = true;
}

/** Soft radial glow for the boost flame. */
function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,200,120,0.9)');
  grad.addColorStop(0.6, 'rgba(255,120,30,0.35)');
  grad.addColorStop(1, 'rgba(255,100,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function whiteTexture(): THREE.Texture {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}
/**
 * A pentagon's texture: the flag, at its own proportions, as wide as the panel's bounding box
 * and centred on white, so the top corner and the bottom edge of the panel stay white.
 */
function flagTexture(img: HTMLImageElement, anisotropy: number): THREE.Texture {
  const W = 1024, H = Math.round((W * PENT_H) / PENT_W);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const fh = (W * img.naturalHeight) / img.naturalWidth;
  g.drawImage(img, 0, (H - fh) / 2, W, fh);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}
