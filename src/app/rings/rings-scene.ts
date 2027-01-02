import * as THREE from 'three';
import { OFF, cellSteps, cullCells, type Cell } from './rings-cells.ts';
import { behind, beyond, bringCopies, meets, partSlices, setCopies, unseen, type Part, type Sight } from './rings-stream.ts';
import { drain, type Slices, type Step } from './rings-steps.ts';
import { diagAsked } from '../diag.ts';
import { blendCamera, stepCamBlend, stepFreeLook, type CamTurn, type FreeLook, CEILING_CAM, ceilingDrop, FACE_CAM, facePivotUp, facePitchWanted, RING_NUDGE, ringNudgeWanted, turnSight } from '../../core/rings/camera.ts';
import { RAD, qRotate, qSlerp, type Quat, type Vec3 } from '../../core/math.ts';
import { stateQuat } from '../../core/physics.ts';
import {
  FLIGHT,
  PLATFORM_GEOM,
  RING_GEOM,
  RL_SCALE,
  makeSettle,
  makeSuspension,
  platformUnder,
  presentedPose,
  reachToward,
  releaseSettle,
  resetSuspension,
  startSettle,
  stepSettle,
  stepSuspension,
  SUSPENSION,
  WHEELS,
  type RingPlatform,
  type RingsCamera,
  type RingsLevel,
  type RingsMapId,
  type RingsRoute,
  type RingsSim,
  type SuspensionInput,
} from '../../core/rings/index.ts';
import { DT } from '../../core/physics.ts';
import { sampleSurface, type Surface } from '../../core/rings/surfaces.ts';
import type { SuspensionView } from '../scene.ts';
import type { Beside } from './gauntlet-land.ts';
import { buildCoursePieces, type PiecesHandle } from './rings-pieces.ts';
import { GAUNTLET_WORLDS, atmosphereAt, lightAt, worldMixAt } from './gauntlet-worlds.ts';
import { ROOM_LIGHT, type LightRig } from '../light-rig.ts';
import { buildBackdrop, lastRow, placeBackdrop, type HorizonId } from './rings-backdrop.ts';
import { sceneryDetail } from './scenery-detail.ts';
import { GroundMist } from './ground-mist.ts';
import { TideMist } from './tide-mist.ts';
import { moveSurf } from './shore-surf.ts';
import { showCavernHaze } from './rings-cavern.ts';
import { buildRanges, hasRanges } from './rings-ranges.ts';
import { contactMap, repeatUv, roughnessMap } from '../surface-maps.ts';
import {
  LANDSCAPE,
  TRIM,
  LOW,
  RINGS_THEMES,
  themeOf,
  buildWorldObstacles,
  worldKitStep,
  worldScenerySteps,
  type CameraOccluder,
  type RingsWorldTheme,
} from './rings-themes.ts';

interface RingMeshBundle {
  group: THREE.Group;
  outer: THREE.Mesh;
  inner: THREE.Mesh;
  outerMat: THREE.MeshStandardMaterial;
  innerMat: THREE.MeshBasicMaterial;
  radius: number;
  isCheckpoint: boolean;
  visualState: 'none' | 'passed' | 'active' | 'upcoming';
  /** Drawn in full detail right now. */
  fine: boolean;
  /** The boost wall: a translucent disc across the opening with a bolt, shown with the boost tank on until the ring is passed. */
  wall: THREE.Group;
}

/**
 * One level's geometry in the scene: its rings, guide, beacon, obstacles and scenery. Its pads
 * are not here: a pad can belong to two levels at once (see `pads`), so they live apart.
 */
interface Segment {
  key: string;
  level: RingsLevel;
  group: THREE.Group;
  ringBundles: RingMeshBundle[];
  occluders: CameraOccluder[];
  beaconMesh: THREE.Mesh | null;
  /** The dashed line through its rings. On Endless it is drawn from when its level begins, and fades in. */
  guide: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial> | null;
  beaconHalo: THREE.Mesh | null;
  /** Build steps still to run, in order; empty once the segment is complete. */
  steps: Step[];
  /** A long step that is part done: the rest of its work. */
  running: Slices | null;
  /** Its scenery in cells, each left out when it cannot be seen (rings-cells.ts). */
  cells: Cell[];
  /** Its rings, each left out once it is behind the last row of the horizon. */
  rings: Cell[];
  /** On Endless, everything in it that comes and goes out of sight, in the scene or not; empty until it is made. */
  parts: Part[];
  /** The Gauntlet's moving hazards in this level, if it has any pieces. */
  pieces: PiecesHandle | null;
}

/** How near the camera may come to a slab's face before it is held off it. */
const CAM_SLAB_CLEARANCE = 0.8;

interface PadEntry {
  group: THREE.Group;
  /** The whole pad, as one of the things that come and go out of sight. */
  part: Part;
  occluder: CameraOccluder | null;
  deckMat: THREE.MeshStandardMaterial;
}

/** The line through a level's rings: how clear it is, and how long it takes to come up. */
const GUIDE = { opacity: 0.35, fadeSec: 0.8 };
/** How many levels apart two may be and still be in the scene at once. */
const TOGETHER = 4;
const GAUNTLET_FAR = Math.max(...GAUNTLET_WORLDS.map((w) => w.theme.fogFar));
const apart = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** From a level's start to its end, ring by ring (u). */
function lengthOf(level: RingsLevel): number {
  let at: readonly number[] = level.startPlatform.center, way = 0;
  for (const r of level.rings) { way += apart(at, r.center); at = r.center; }
  return way + apart(at, level.endPlatform.center);
}

/** The car's height over its rest at which the contact patch is gone. */
const CONTACT_FADE = 2.2;
/** Segments around a ring up close; rings further off draw half. */
const RING_SEGMENTS = 64;
/** Rings drawn in full detail: the active one and this many after it. */
const FINE_AHEAD = 1;
/** The big surfaces are drawn after the other opaque things, so what those cover is never shaded. */
const DECK_ORDER = 0.5;
const FLOOR_ORDER = 0.6;
/** How far back the floor is drawn from where it lies: by the slope of its depth across a pixel, and in the smallest steps of the depth buffer. */
const FLOOR_BACK = { slope: 4, steps: 4 };
const PARTICLE_COUNT = 140;
const PARTICLE_SPAN = 180;
const PARTICLE_HEIGHT = 95;

/** Where a mesh keeps whether it took a shadow before the realistic picture was turned on. */
const OWN_SHADOW = 'ownShadow';
/** Frames between two looks for newly made pieces that have yet to join the shadows. */
const SHADE_EVERY = 15;
/** Rings built per step when a level is prepared in the background, so no frame builds a whole level. */
const RING_BATCH = 6;
/**
 * Time a frame may spend making a level in the background (ms). The work comes in steps and the long steps in
 * slices: a frame does as many as fit in this, and always one, so short work is soon done and long work never
 * holds a frame up for long. A phone is several times slower than a desktop at this work: the time is what is
 * fixed, not how much gets done in it.
 */
export const BUILD_BUDGET_MS = 4;
/** How much more of a frame the work may have as the car closes on the level being made: two rings off, one, and waiting on its pad. */
const HURRY = { two: 1.5, one: 2.5, pad: 4, back: 2 };
/**
 * On Endless, a level is made once its start is this much farther along the course than the fog lets one see (u),
 * so that it stands complete before any of it can be in the picture. The Gauntlet's scenery is some ten times the
 * work of a generated map's (a third of a second of it on a fast desktop, and a phone is several times slower):
 * at a few milliseconds a frame it needs the longer way.
 */
const PREPARE_LEAD = { gauntlet: 1000, other: 400 };
/** Room left round the picture where levels are brought in and taken out: the camera may have turned by the next frame. */
const SIGHT_ROOM = 1.1;

/** The boost walls' colour: the HUD's amber, the colour of the boost bar and the flame. */
const BOOST_WALL_COLOR = 0xffb238;
/** The bolt's height as a share of the ring's inner radius. */
const BOOST_BOLT_SCALE = 0.46;

/** A lightning bolt, centred, 1 unit tall, in the plane the discs lie in. Shared by every ring. */
function makeBoltGeometry(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.12, 0.5);
  s.lineTo(-0.22, -0.02);
  s.lineTo(-0.02, -0.02);
  s.lineTo(-0.12, -0.5);
  s.lineTo(0.22, 0.06);
  s.lineTo(0.02, 0.06);
  s.closePath();
  const g = new THREE.ShapeGeometry(s);
  g.userData.shared = true;
  return g;
}

/**
 * A torus with two levels of detail in one buffer: the whole mesh first in the index, then one that
 * takes every second segment around the ring (and every `skip`-th around the tube). `setFine`
 * chooses between them by moving the draw range, so a ring changes detail for free.
 */
/** The flash on the next ring: how long it plays, how far past the ring it opens (in the ring's radii), how bright it starts. */
const FLASH_SEC = 0.35, FLASH_GROW = 0.4, FLASH_OPACITY = 0.85;
/** A thin ring of radius 1, scaled to each ring it flashes on. */
const FLASH_GEOM = new THREE.TorusGeometry(1, 0.022, 6, 64);
FLASH_GEOM.userData.shared = true;

function makeRingGeometry(radius: number, tube: number, around: number, skip: number): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(radius, tube, around, RING_SEGMENTS);
  const row = RING_SEGMENTS + 1, index: number[] = Array.from(g.index!.array);
  const fine = index.length;
  for (let j = 0; j < around; j += skip) for (let i = 0; i < RING_SEGMENTS; i += 2) {
    const a = j * row + i, b = (j + skip) * row + i;
    index.push(b, a, b + 2, a, a + 2, b + 2);
  }
  g.setIndex(index);
  g.userData.fine = fine;
  setFine(g, false);
  return g;
}
function setFine(g: THREE.BufferGeometry, fine: boolean): void {
  const n = g.userData.fine as number;
  if (fine) g.setDrawRange(0, n);
  else g.setDrawRange(n, g.index!.count - n);
}

/** A unit disc, scaled per ring to its opening. Shared by every ring. */
function makeDiscGeometry(): THREE.CircleGeometry {
  const g = new THREE.CircleGeometry(1, 40);
  g.userData.shared = true;
  return g;
}

const BOLT_GEOM = makeBoltGeometry();
const DISC_GEOM = makeDiscGeometry();

/** The player's camera, in Rocket League's settings and units: degrees across the screen, uu, uu, degrees, 0..1. */
export interface RingsCamSettings { fov: number; distance: number; height: number; angle: number; stiffness: number; swivel: number; transition: number; invertSwivel: boolean }
/** The game's factory camera. */
export const RL_CAM_DEFAULT: RingsCamSettings = { fov: 90, distance: 270, height: 100, angle: -3, stiffness: 0, swivel: 2.5, transition: 1, invertSwivel: false };

/** Rocket League Car Cam / Ring Cam parameters (rigidly anchored to the car, zero position lag). */
const RL_CAM = {
  /** How much further back a camera with no stiffness sits at top speed, as a share of its distance. */
  looseFallBack: 0.2,
  /** How far the view follows a climb or a dive, degrees per u/s of vertical speed, and its limits. */
  pitchFollow: 0.14,
  pitchFollowMax: 7,
  swivelRate: 7.5,
  /** Seconds to move between the car camera and the ring camera at Transition Speed 1 (this game's choice). */
  transitionSec: 0.6,
  pitchBiasRate: 5.5,
  airSwivelMinSpeed: 6,
  teleportSq: 225,
} as const;

/**
 * Frees what a scene object owns on the GPU, leaving the models cached for the session (`userData.shared`).
 * All of it in the one frame: a frame that frees anything pays for it in its drawing, about the same for one
 * buffer as for hundreds, so a level left behind is not freed a share a frame (measured: that cost a dozen
 * slow frames for the one).
 */
function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose(); // frees the per-instance buffers
    if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
      if (!o.geometry.userData.shared) o.geometry.dispose();
      const m = o.material;
      for (const x of Array.isArray(m) ? m : [m]) if (!x.userData.shared) x.dispose();
    }
  });
}

/**
 * Dedicated Three.js renderer for all 6 Rings worlds (Beach, Ice, Forest, Fire, Caves, Jungle).
 *
 * Uses `InstancedMesh` for environment landmarks, opaque ring toruses (zero full-screen
 * transparent overdraw when passing rings), a single `THREE.Points` ambient particle layer,
 * and pre-allocated scratch vectors for silky 60-120 FPS in the browser.
 *
 * Level by level, one level is in the scene at a time and is built the frame it is needed. On
 * Endless the levels are joined, and nothing may come or go in plain sight: the current level and the
 * one behind it are whole; the next ones are made in small steps over many frames, well before the fog
 * lets them be seen, and brought in a part at a time where it does not show; the oldest are taken out
 * the same way (`stream`). Pads are shared between neighbouring levels and
 * have their own lifetime: one is built once and goes when no level in the scene stands on it.
 */
export class RingsWorld {
  readonly root = new THREE.Group();
  private levelGroup = new THREE.Group();
  private floorGroup = new THREE.Group();
  private particles: THREE.Points;
  private particleMat: THREE.PointsMaterial;
  private particleOffsets: Float32Array;

  private floorMat!: THREE.MeshStandardMaterial;
  private floorGrid: THREE.GridHelper | null = null;

  private segments = new Map<string, Segment>();
  private pads = new Map<RingPlatform, PadEntry>();
  /** The occluders of every segment and pad in the scene, joined; rebuilt when that set changes. */
  private occluders: CameraOccluder[] = [];

  private activeTheme: RingsWorldTheme = RINGS_THEMES.ice;
  /** The Gauntlet's blended sky, fog and ground this frame. */
  /** The far rows on the horizon of each Gauntlet world met so far. */
  private readonly backdrops = new Map<HorizonId, THREE.Mesh>();
  /** The range between the horizon and the land, where a map has one (the Fire, in mid poly). */
  private ranges: THREE.Mesh | null = null;
  private readonly atmo = { sky: new THREE.Color(), floor: new THREE.Color(), floorEmissive: new THREE.Color(), particle: new THREE.Color(), fogNear: 0, fogFar: 0 };
  /**
   * The flash that says which ring is next: when one is passed, a thin ring opens out from the one after it and
   * fades in a third of a second. One mesh for every ring, drawn only while it plays and never in low detail.
   * Its material is set up like the boost flame's, so the two share one shader and the flash adds none.
   */
  private readonly flash = new THREE.Mesh(FLASH_GEOM, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  private flashStart = -Infinity;
  /** The clock of the frame being drawn, in seconds. */
  private now = 0;
  private flashRadius = 1;
  /** The light where the car is this frame; in the Gauntlet the blend of two worlds', kept in `mixedLight`. */
  private light: LightRig = ROOM_LIGHT;
  private readonly mixedLight: LightRig = { ...ROOM_LIGHT };
  /** The run spends boost: the rings show their boost walls. Read from the sim each frame. */
  private boostWalls = false;
  /** Translucent, drawn after the opaque world and never writing depth, so they cost no sorting trouble. */
  private wallDiscMat = new THREE.MeshBasicMaterial({ color: BOOST_WALL_COLOR, transparent: true, opacity: 0.16, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
  private wallBoltMat = new THREE.MeshBasicMaterial({ color: BOOST_WALL_COLOR, transparent: true, opacity: 0.9, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
  /** Ambient occlusion under the car: a soft dark patch on the deck that fades as the car leaves it. */
  private contact = new THREE.Mesh(
    new THREE.PlaneGeometry(3.1, 5.4).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactMap(), transparent: true, depthWrite: false }),
  );
  private lowDetail = false;
  private realistic = false;
  private shadeIn = 0;
  /** Left out of this frame's picture, as the fog or the far rows hide them. */
  private readonly fogged: THREE.Object3D[] = [];
  private landscape = true;
  private misty = false;
  private readonly mist = new GroundMist();
  private readonly tide = new TideMist();

  // Rocket League-style car-locked camera state + reusable scratch vectors (zero per-frame GC allocations)
  /** Time a frame may give to a level being made in the background (ms); at 0 it is one whole step a frame, however long. */
  buildBudgetMs = BUILD_BUDGET_MS;
  /** The clock that time is read from. */
  clock: () => number = () => performance.now();
  /** Whether this frame did some of the work of making a level. */
  private built = false;
  private camPos = new THREE.Vector3(0, 26, -24);
  private readonly ahead = new THREE.Vector3();
  /** What the camera takes in this frame, with room to spare. */
  private readonly sight: Sight = { pos: this.camPos, ahead: this.ahead, right: new THREE.Vector3(), up: new THREE.Vector3(), tanH: 1, tanV: 1, far: Infinity };
  /** The picture of this frame does not follow from the last one: a start, a respawn. */
  private sceneCut = true;
  private curKey = '';
  private camLook = new THREE.Vector3(0, 22, 20);
  private smoothAim = new THREE.Vector3(0, 26, 60);
  private lastCarPos = new THREE.Vector3();
  private camInit = false;
  private heading = new THREE.Vector3(0, 0, 1);
  /** How far the ring camera's view is turned toward the next ring, degrees. */
  private ringNudge = { yaw: 0, pitch: 0 };
  private pitchBias = 0;
  /** On a wall or ceiling: which way the point the camera hangs from stands off the car, and how far the view tilts with the nose (degrees). */
  private readonly camUp = new THREE.Vector3(0, 1, 0);
  private facePitch = 0;
  /** How far the camera is lowered for a ceiling over the car or just ahead of it (u). */
  private ceilDrop = 0;
  /** 0 the car camera, 1 the ring camera, and in between while it moves. */
  private camBlend = 0;
  private camTurn: CamTurn = { orbit: 0, look: 0 };
  private freeLook: FreeLook = { yaw: 0, pitch: 0 };
  private readonly ringPos = new THREE.Vector3();
  private readonly ringLook = new THREE.Vector3();
  /** The landing being played out over the sim's pose (landing.ts), and the landing it is from. */
  private readonly settle = makeSettle();
  private readonly suspension = makeSuspension();
  private readonly drive: SuspensionInput = { forwardAccel: 0, rightAccel: 0, grounded: false, gaps: [0, 0, 0, 0] };
  private readonly susp: SuspensionView = { pitch: 0, roll: 0, droop: this.suspension.droop, lift: 0, heave: 0 };
  /** The last face the wheels were on, so a jump off a wall keeps the wheels on it as long as they reach. */
  private lastFace: Surface | null = null;
  private lastLandSeq = 0;
  private readonly tmpCar = new THREE.Vector3();
  private readonly tmpCur = new THREE.Vector3();
  private readonly tmpNext = new THREE.Vector3();
  private readonly tmpAim = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    this.root.visible = false;
    // One pair of materials for every boost wall in the world: a dropped level must not dispose them.
    this.wallDiscMat.userData.shared = true;
    this.wallBoltMat.userData.shared = true;
    this.buildFloor(RINGS_THEMES.ice);

    // Single lightweight ambient particle layer (sparkles / snow / fireflies / volcanic embers)
    const pGeo = new THREE.BufferGeometry();
    const pos = new Float32Array(PARTICLE_COUNT * 3);
    this.particleOffsets = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const ox = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const oy = (Math.sin(i * 78.233) * 24634.6345) % 1;
      const oz = (Math.sin(i * 39.425) * 18423.1279) % 1;
      this.particleOffsets[i * 3] = (Math.abs(ox) - 0.5) * PARTICLE_SPAN;
      this.particleOffsets[i * 3 + 1] = Math.abs(oy) * PARTICLE_HEIGHT;
      this.particleOffsets[i * 3 + 2] = (Math.abs(oz) - 0.5) * PARTICLE_SPAN;
      pos[i * 3] = this.particleOffsets[i * 3];
      pos[i * 3 + 1] = this.particleOffsets[i * 3 + 1];
      pos[i * 3 + 2] = this.particleOffsets[i * 3 + 2];
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.particleMat = new THREE.PointsMaterial({
      color: RINGS_THEMES.ice.particleColor,
      size: 0.7,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.particles = new THREE.Points(pGeo, this.particleMat);
    this.particles.frustumCulled = false;

    this.contact.visible = false;
    this.levelGroup.name = 'rings-levels';
    this.flash.visible = false;
    this.flash.userData.warm = true; // its shader is made ready on the way into Rings, not at the first ring (scene.ts)
    this.flash.renderOrder = 3;
    this.root.add(this.floorGroup, this.levelGroup, this.particles, this.contact, this.flash, this.mist.mesh, this.tide.mesh);
    this.scene.add(this.root);
  }

  private buildFloor(th: RingsWorldTheme): void {
    if (!this.floorMat) {
      // The floor of the simulator room is one colour under its grid: no picture on it, in any detail.
      // It is drawn a little further back than it lies, more so the flatter it is looked along: what is laid on it
      // (its grid, the Gauntlet's painted shadows, the feet of the land) stands a hair above it, and far off, or seen
      // from high up, a hair is less than the depth buffer can tell apart. Nothing is under the floor to be hidden by this.
      this.floorMat = new THREE.MeshStandardMaterial({
        color: th.floorColor,
        emissive: th.floorEmissive,
        roughness: th.floorRoughness,
        metalness: 0.2,
        polygonOffset: true,
        polygonOffsetFactor: FLOOR_BACK.slope,
        polygonOffsetUnits: FLOOR_BACK.steps,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), this.floorMat);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = RING_GEOM.waterY;
      plane.renderOrder = FLOOR_ORDER;
      this.floorGroup.add(plane);
    } else {
      this.floorMat.color.setHex(th.floorColor);
      this.floorMat.emissive.setHex(th.floorEmissive);
      this.floorMat.roughness = th.floorRoughness;
    }

    if (this.floorGrid) {
      this.floorGroup.remove(this.floorGrid);
      this.floorGrid.geometry.dispose();
      const gm = this.floorGrid.material;
      if (Array.isArray(gm)) gm.forEach((m) => m.dispose());
      else gm.dispose();
    }
    // One colour for every line. The grid follows the car in steps of a cell, which no one sees while its lines are
    // all alike: the helper's two centre lines in a colour of their own (`gridMain`) made a cross that hopped a
    // cell at a time under the car.
    const grid = new THREE.GridHelper(2400, 96, th.gridSub, th.gridSub);
    grid.position.y = RING_GEOM.waterY + 0.08;
    const gmat = grid.material as THREE.Material;
    gmat.transparent = true;
    gmat.opacity = 0.45;
    // Its lines hide nothing: left in the depth buffer they stood between the floor and a shadow painted on it, and
    // the shadow came and went along them.
    gmat.depthWrite = false;
    this.floorGrid = grid;
    this.floorGroup.add(grid);
  }

  setActive(v: boolean): void {
    this.root.visible = v;
    if (!v) {
      this.camInit = false;
      this.flashStart = -Infinity;
      // The sky a Gauntlet world painted goes back to the scene's own.
      if (this.scene.background === this.atmo.sky) this.scene.background = null;
    }
  }

  /**
   * Sheds what is purely decorative: the contact patch, ground clutter and the jungle's ropes, the roughness map on the big surfaces and the
   * extra detail of the near rings. (Scene3D stops the cast shadow at the same point.) Called when dynamic resolution has already
   * fallen to its lowest steps, so a struggling machine spends what it has on the course.
   */
  setLowDetail(low: boolean): void {
    if (low === this.lowDetail) return;
    this.lowDetail = low;
    for (const pad of this.pads.values()) this.setRoughnessMap(pad.deckMat);
    for (const seg of this.segments.values()) this.dress(seg.group.children);
  }

  /**
   * The realistic picture (realistic.ts): everything solid in the world casts a shadow and takes the shadows of the rest,
   * where without it only the decks take one, the car's. Scene3D widens the shadow map at the same point. The flags cost
   * nothing by themselves: every lit shader already reads the map, and each object says in a number whether it looks.
   */
  setRealistic(on: boolean): void {
    if (on === this.realistic) return;
    this.realistic = on;
    this.shade();
  }

  private shade(): void {
    const on = this.realistic;
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m: THREE.Material = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!(m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshStandardMaterial) || m.transparent || !m.depthWrite) return;
      // What it takes without the setting: kept the first time, given back when the setting goes.
      if (o.userData[OWN_SHADOW] === undefined) o.userData[OWN_SHADOW] = o.receiveShadow;
      o.receiveShadow = on || o.userData[OWN_SHADOW] === true;
      o.castShadow = on && o.parent !== this.floorGroup && o.userData[LOW] !== true; // the floor is under everything; the low clutter is too small to be worth the pass
    });
  }

  /**
   * Shows or hides the far landscape, by the player's setting: the land round a generated map's
   * course with what grows on it, and the rows on the horizon of every map. The Gauntlet keeps its
   * land: its scenery stands on it.
   */
  setLandscape(on: boolean): void {
    if (on === this.landscape) return;
    this.landscape = on;
    for (const seg of this.segments.values()) this.dress(seg.group.children);
    if (!on) for (const m of [...this.backdrops.values(), ...(this.ranges ? [this.ranges] : [])]) m.visible = false;
  }

  /** Shows or hides the mist on the floor and under the Caves' roof, by the player's setting, in the maps that have it. */
  setMist(on: boolean): void { this.misty = on; showCavernHaze(on); }

  /** What of a level's dressing is drawn: not the trim in low detail, not the landscape when it is off. */
  private dress(objects: readonly THREE.Object3D[]): void {
    for (const o of objects) {
      const trim = TRIM.has(o.name), land = o.userData[LANDSCAPE] === true;
      if (!trim && !land) continue;
      const off = (trim && this.lowDetail) || (land && !this.landscape);
      // A cell is shown or hidden every frame by where the camera is: it is only told that it is off.
      o.userData[OFF] = off;
      o.visible = !off;
    }
  }

  private setRoughnessMap(m: THREE.MeshStandardMaterial): void {
    m.roughnessMap = this.lowDetail ? null : roughnessMap();
    m.needsUpdate = true;
  }

  /** Returns the sky/fog configuration for `mapId` so Scene3D matches the world atmosphere. */
  static themeFor(level: { mapId: RingsMapId; number: number }): { bg: number; fogNear: number; fogFar: number; light: LightRig } {
    const th = themeOf(level);
    return { bg: th.sky, fogNear: th.fogNear, fogFar: th.fogFar, light: th.light };
  }

  /** Levels of the two routes never share a key: a joined level sits elsewhere than the original. */
  private static keyOf(route: RingsRoute, level: RingsLevel): string {
    // Low and mid poly are two worlds: a level built one way is not taken for the other.
    return `${route}:${level.mapId}:${level.number}:${sceneryDetail()}`;
  }

  /** The levels in the scene by number, how many of them are complete, and the pads. For tests and tuning. */
  get loaded(): { levels: number[]; complete: number; pads: number } {
    const levels: number[] = [];
    let complete = 0;
    for (const s of this.segments.values()) {
      levels.push(s.level.number);
      if (!s.steps.length && !s.running) complete++;
    }
    return { levels: levels.sort((a, b) => a - b), complete, pads: this.pads.size };
  }

  private useMap(level: RingsLevel): void {
    const th = themeOf(level);
    if (this.activeTheme === th) return;
    this.activeTheme = th;
    this.buildFloor(th);
    this.particleMat.color.setHex(th.particleColor);
  }

  /**
   * The Gauntlet's sky, fog and ground for where the car is in its level: across the last stretch of a
   * world they turn into the next world's, so the worlds run into one another instead of cutting.
   */
  private paintAtmosphere(level: RingsLevel, ringIndex: number): void {
    const atmo = this.atmo;
    this.light = level.mapId === 'gauntlet' ? lightAt(level.number, ringIndex / Math.max(1, level.rings.length), this.mixedLight) : themeOf(level).light;
    if (level.mapId !== 'gauntlet') {
      // Another map after the Gauntlet in the same session: its own sky comes back.
      if (this.scene.background === atmo.sky) this.scene.background = null;
      return;
    }
    atmosphereAt(level.number, ringIndex / Math.max(1, level.rings.length), atmo);
    this.scene.background = atmo.sky;
    const fog = this.scene.fog;
    if (fog instanceof THREE.Fog) {
      fog.color.copy(atmo.sky);
      fog.near = atmo.fogNear;
      fog.far = atmo.fogFar;
    }
    this.floorMat?.color.copy(atmo.floor);
    this.floorMat?.emissive.copy(atmo.floorEmissive);
    this.particleMat.color.copy(atmo.particle);
  }

  /**
   * The far rows round the car at (`x`, `z`), at the height of an eye at `y`: the map's own, and in
   * the Gauntlet the world's, with the next world's coming up through them across the end of a
   * world's last level.
   */
  private paintHorizon(level: RingsLevel, ringIndex: number, x: number, y: number, z: number): void {
    for (const m of this.backdrops.values()) m.visible = false;
    if (this.ranges) this.ranges.visible = false;
    if (!this.landscape) return;
    // The Gauntlet's fog changes along a level; a generated map's is its theme's.
    const th = themeOf(level);
    const fogNear = level.mapId === 'gauntlet' ? this.atmo.fogNear : th.fogNear, fogFar = level.mapId === 'gauntlet' ? this.atmo.fogFar : th.fogFar;
    const show = (id: HorizonId, opacity: number): void => {
      if (opacity < 0.01) return;
      let m = this.backdrops.get(id);
      if (!m) {
        m = buildBackdrop(id);
        this.backdrops.set(id, m);
        // With the rest of the world, so that it is hidden with it when another mode has the scene.
        this.root.add(m);
      }
      m.visible = true;
      (m.material as THREE.MeshBasicMaterial).opacity = opacity;
      // The Gauntlet's rows stand on the floor, as they were drawn for it; a generated map's rise with the car.
      placeBackdrop(m, x, z, fogNear, fogFar, level.mapId === 'gauntlet' ? 0 : y);
    };
    if (level.mapId !== 'gauntlet') {
      show(`map-${level.mapId}`, 1);
      if (sceneryDetail() === 'mid' && hasRanges(level.mapId)) {
        if (!this.ranges) this.root.add(this.ranges = buildRanges(level.mapId));
        this.ranges.visible = true;
        placeBackdrop(this.ranges, x, z, fogNear, fogFar, y);
      }
      return;
    }
    const mix = worldMixAt(level.number, ringIndex / Math.max(1, level.rings.length));
    show(mix.from.id, mix.to === mix.from ? 1 : 1 - mix.k);
    if (mix.to !== mix.from) show(mix.to.id, mix.k);
  }

  /**
   * The segment of `level`, in the scene and complete when `immediate`, otherwise with its build
   * steps queued (or as far along as earlier frames got it).
   */
  private ensureSegment(route: RingsRoute, level: RingsLevel, immediate: boolean, course: readonly RingsLevel[]): Segment {
    const key = RingsWorld.keyOf(route, level);
    let seg = this.segments.get(key);
    if (!seg) {
      this.useMap(level);
      // On Endless the levels stand end to end in one world: scenery has to know its neighbours' rings.
      const at = route === 'endless' ? course.indexOf(level) : -1;
      seg = this.makeSegment(key, level, at < 0 ? null : {
        before: course[at - 1], after: course[at + 1],
        others: course.filter((_, i) => Math.abs(i - at) > 1 && Math.abs(i - at) <= TOGETHER),
      });
      this.segments.set(key, seg);
    }
    if (immediate) while (seg.steps.length || seg.running) this.runStep(seg);
    return seg;
  }

  /** One whole step of a segment's work, to its end: what is left of a long step that is part done, or else the next step. */
  private runStep(seg: Segment): void {
    this.built = true;
    if (seg.running) { drain(seg.running); seg.running = null; return; }
    const slices = seg.steps.shift()?.();
    if (slices) drain(slices);
  }

  /** Some of a segment's work, for a level made in the background: as much as fits in `budget` ms and always one slice. With no budget, one whole step. */
  private advance(seg: Segment, budget: number): void {
    if (!seg.steps.length && !seg.running) return;
    if (!(budget > 0)) { this.runStep(seg); return; }
    this.built = true;
    const until = this.clock() + budget;
    do {
      if (seg.running) {
        if (seg.running.next().done) seg.running = null;
      } else {
        seg.running = seg.steps.shift()?.() ?? null;
      }
    } while ((seg.steps.length || seg.running) && this.clock() < until);
  }

  /** A segment with its group in the scene and every build step queued, none run. */
  private makeSegment(key: string, level: RingsLevel, beside: Beside | null): Segment {
    const th = themeOf(level);
    const seg: Segment = {
      key,
      level,
      group: Object.assign(new THREE.Group(), { name: 'level-' + level.number, visible: false }),
      ringBundles: [],
      occluders: [],
      beaconMesh: null,
      guide: null,
      beaconHalo: null,
      pieces: null,
      steps: [],
      running: null,
      cells: [],
      rings: [],
      parts: [],
    };
    this.levelGroup.add(seg.group);

    // 1. Drivable start, break & checkpoint pads (shared with the neighbouring levels on Endless)
    seg.steps.push(() => {
      for (const plat of level.platforms) this.ensurePad(plat, th);
    });

    // 2. Rings (opaque toruses to avoid transparent overdraw when passing camera edges), a few per step
    const pillarMat = level.rings.some((r) => r.hasPillar)
      ? new THREE.MeshStandardMaterial({ color: th.pillar, roughness: 0.65, metalness: 0.15 })
      : null;
    for (let from = 0; from < level.rings.length; from += RING_BATCH) {
      const to = Math.min(level.rings.length, from + RING_BATCH);
      seg.steps.push(() => {
        for (let i = from; i < to; i++) this.buildRing(seg, level.rings[i], th, pillarMat);
      });
    }

    // 3. Smooth flight guide line and the goal beacon orb on the pad
    seg.steps.push(() => this.buildGuideAndBeacon(seg, th));

    // 4. Themed hazard pillars & instanced world landmarks
    let scenery = 0;
    seg.steps.push(worldKitStep(level.mapId));
    seg.steps.push(() => {
      scenery = seg.group.children.length;
      buildWorldObstacles(level, seg.group, seg.occluders, beside);
      this.refreshOccluders();
    });
    for (const step of worldScenerySteps(level, seg.group, beside)) seg.steps.push(step);
    // The scenery is put in cells, a batch a step, before anything else is built: the obstacles stay whole,
    // the camera hides those one by one.
    seg.steps.push(() => {
      if (diagAsked() === 'nocells') return; // looking into a report: the scenery left whole, as before cells
      const keep = new Set(seg.occluders.map((o) => o.obj));
      seg.steps.unshift(...cellSteps(seg.group, scenery, keep, seg.cells), () => this.dress(seg.group.children));
    });

    // 4b. The Gauntlet's slabs, panels and hazards (none on the generated maps)
    seg.steps.push(() => { seg.pieces = buildCoursePieces(level, seg.group); });

    // 5. Everything in a level is fixed in place except the spinning beacon: freeze the rest so
    //    the renderer stops recomputing some hundred transforms every frame. Moving hazards are
    //    frozen too: their handle writes their matrices itself each frame.
    seg.steps.push(() => {
      seg.group.traverse((o) => {
        if (o === seg.group || o === seg.beaconMesh || o === seg.beaconHalo) return;
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      });
    });

    // 6. On Endless, where each part of it lies, for bringing it in and taking it out unseen. It is kept
    //    out of the scene until then; a level needed at once is put in whole by `showWhole`.
    if (beside) {
      const later = [beside.after, ...(beside.others ?? [])].filter((l) => !!l && l.number > level.number)
        .map((l) => ({ number: l!.number, line: l!.rings.slice(l === beside.after ? 2 : 0).map((r) => r.center).concat([l!.endPlatform.center]) }));
      seg.steps.push(() => this.partsOf(seg, later));
    }
    return seg;
  }

  private *partsOf(seg: Segment, later: readonly { number: number; line: readonly (readonly number[])[] }[]): Slices {
    const parts: Part[] = [];
    for (const o of seg.group.children) {
      if (o === seg.guide) continue;
      yield* partSlices(o, parts);
      yield;
    }
    for (const p of parts) {
      if (p.obj.userData[LANDSCAPE] !== true && !TRIM.has(p.obj.name)) for (const l of later) if (meets(p, l.line)) p.blocks.add(l.number);
    }
    for (const p of parts) { this.putPart(seg, p, false); setCopies(p, false); }
    if (seg.guide) seg.guide.visible = false;
    seg.parts = parts;
    seg.group.visible = true;
  }

  /** Puts a part of a level in the scene, or takes it out. What is out is kept: it is freed with its level. */
  private putPart(seg: Segment, p: Part, on: boolean): void {
    if (p.on === on) return;
    p.on = on;
    if (!on) { seg.group.remove(p.obj); return; }
    this.dress([p.obj]); // the settings may have changed while it was out
    p.obj.matrixWorldNeedsUpdate = true;
    seg.group.add(p.obj);
  }

  /** All of a level in the scene, made to its end first if it was not. */
  private showWhole(seg: Segment): void {
    while (seg.steps.length || seg.running) this.runStep(seg);
    for (const p of seg.parts) { setCopies(p, true); this.putPart(seg, p, true); }
    seg.group.visible = true;
    if (seg.guide && !seg.guide.visible) { seg.guide.visible = true; seg.guide.material.opacity = this.sceneCut ? GUIDE.opacity : 0; }
    for (const plat of seg.level.platforms) { const pad = this.pads.get(plat); if (pad) pad.part.on = pad.group.visible = true; }
  }

  private buildRing(seg: Segment, r: RingsLevel['rings'][number], th: RingsWorldTheme, pillarMat: THREE.MeshStandardMaterial | null): void {
    const g = new THREE.Group();
    g.position.set(...r.center);
    const normal = new THREE.Vector3(...r.normal).normalize();
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);

    const tube = Math.max(RING_GEOM.minTubeRadius, r.radius * RING_GEOM.tubeRatio);
    const outerMat = new THREE.MeshStandardMaterial({
      color: r.isCheckpoint ? th.ringCheckpoint : th.ringUpcoming,
      emissive: r.isCheckpoint ? 0x553300 : th.ringUpcomingEmissive,
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.22,
    });
    const outer = new THREE.Mesh(makeRingGeometry(r.radius, tube, 16, 2), outerMat);

    const innerMat = new THREE.MeshBasicMaterial({
      color: r.isCheckpoint ? th.ringCheckpoint : th.ringNextGlow,
    });
    const inner = new THREE.Mesh(
      makeRingGeometry(Math.max(1, r.radius - tube * 0.9), tube * 0.24, 6, 1),
      innerMat,
    );

    g.add(outer, inner);
    seg.group.add(g);

    // The boost wall: a disc across the opening and a bolt upright in it. Its own group, aimed
    // along the normal with its up to the world's, so the bolt does not roll with the torus.
    const wall = new THREE.Group();
    wall.position.set(...r.center);
    const up = Math.abs(normal.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    wall.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), normal, up));
    const opening = Math.max(1, r.radius - tube);
    const disc = new THREE.Mesh(DISC_GEOM, this.wallDiscMat);
    disc.scale.setScalar(opening);
    disc.renderOrder = 1;
    const bolt = new THREE.Mesh(BOLT_GEOM, this.wallBoltMat);
    bolt.scale.setScalar(opening * BOOST_BOLT_SCALE);
    bolt.position.z = 0.05;
    bolt.renderOrder = 2;
    wall.add(disc, bolt);
    wall.visible = this.boostWalls;
    seg.group.add(wall);

    if (r.hasPillar && pillarMat) {
      const bottomY = r.center[1] - r.radius;
      if (bottomY > RING_GEOM.waterY + 1) {
        const h = bottomY - RING_GEOM.waterY;
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.75, h, 14), pillarMat);
        p.position.set(r.center[0], RING_GEOM.waterY + h / 2, r.center[2]);
        seg.group.add(p);
        seg.occluders.push({ obj: p, x: r.center[0], z: r.center[2], minY: RING_GEOM.waterY, maxY: bottomY, radius: 1.2 });
        this.refreshOccluders();
      }
    }

    seg.rings.push({ obj: g, x: r.center[0], y: r.center[1], z: r.center[2], r: r.radius + tube * 2 });
    seg.ringBundles.push({
      group: g,
      outer,
      inner,
      outerMat,
      innerMat,
      radius: r.radius,
      isCheckpoint: r.isCheckpoint,
      visualState: 'none',
      fine: false,
      wall,
    });
  }

  private buildGuideAndBeacon(seg: Segment, th: RingsWorldTheme): void {
    const level = seg.level;
    const start = level.startPlatform;
    const fwd = -start.yawDeg * RAD; // the pad's heading, as platformUnder and the sim read it
    const pts: THREE.Vector3[] = [
      new THREE.Vector3(
        start.center[0] + Math.sin(fwd) * start.halfLength * 0.7,
        start.surfaceY + 4,
        start.center[2] + Math.cos(fwd) * start.halfLength * 0.7,
      ),
      ...level.rings.map((r) => new THREE.Vector3(...r.center)),
      new THREE.Vector3(...level.beaconPos),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const guideGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(Math.min(180, level.rings.length * 7)));
    const guideMat = new THREE.LineDashedMaterial({
      color: th.guideLine,
      dashSize: 3.5,
      gapSize: 3.5,
      transparent: true,
      opacity: GUIDE.opacity,
    });
    const guideLine = new THREE.Line(guideGeo, guideMat);
    guideLine.computeLineDistances();
    seg.group.add(guideLine);
    seg.guide = guideLine;

    seg.beaconMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(3.8, 2),
      new THREE.MeshStandardMaterial({
        color: th.beacon,
        emissive: th.beacon,
        emissiveIntensity: 0.85,
        roughness: 0.2,
      }),
    );
    seg.beaconMesh.position.set(...level.beaconPos);

    seg.beaconHalo = new THREE.Mesh(
      new THREE.TorusGeometry(6.4, 0.22, 8, 56),
      new THREE.MeshBasicMaterial({ color: th.beacon, transparent: true, opacity: 0.7 }),
    );
    seg.beaconHalo.position.set(...level.beaconPos);
    seg.group.add(seg.beaconMesh, seg.beaconHalo);
  }

  /** The pad's mesh, built on first use; a pad shared by two levels is built once. */
  private ensurePad(plat: RingPlatform, th: RingsWorldTheme): void {
    if (this.pads.has(plat)) return;
    const g = new THREE.Group();
    g.position.set(plat.center[0], plat.surfaceY, plat.center[2]);
    g.rotation.y = -plat.yawDeg * RAD;

    const w = plat.halfWidth * 2;
    const l = plat.halfLength * 2;
    const h = PLATFORM_GEOM.thickness;
    const isStart = plat.kind === 'start';
    const isBreak = plat.kind === 'break';
    const rimHex = isStart ? th.padRimStart : isBreak ? th.padRimBreak : th.padRimEnd;
    const deckHex = isStart ? th.padStart : isBreak ? th.padBreak : th.padEnd;

    const deckMat = new THREE.MeshStandardMaterial({
      color: deckHex,
      roughness: 0.6,
      roughnessMap: this.lowDetail ? null : roughnessMap(),
      metalness: 0.22,
    });
    const deck = new THREE.Mesh(repeatUv(new THREE.BoxGeometry(w, h, l), w / 12, l / 12), deckMat);
    deck.position.y = -h / 2;
    deck.receiveShadow = true;
    deck.renderOrder = DECK_ORDER;

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.15, h + 0.06, l + 0.15)),
      new THREE.LineBasicMaterial({ color: rimHex }),
    );
    edges.position.y = -h / 2;

    const grid = new THREE.GridHelper(Math.max(w, l), 10, rimHex, th.gridSub);
    grid.scale.set(w / Math.max(w, l), 1, l / Math.max(w, l));
    grid.position.y = 0.05;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.45;

    if (isStart) {
      const lip = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.72, 0.12, 1.8),
        new THREE.MeshBasicMaterial({ color: rimHex }),
      );
      lip.position.set(0, 0.06, plat.halfLength - PLATFORM_GEOM.startLineInset); // the start line: the run clock starts here
      g.add(lip);
    } else if (isBreak) {
      // Mid-course break/rest pad: twin takeoff strips so players spot the landing & relaunch direction immediately
      const stripMat = new THREE.MeshBasicMaterial({ color: rimHex });
      const frontStrip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.1, 1.4), stripMat);
      frontStrip.position.set(0, 0.06, plat.halfLength - PLATFORM_GEOM.startLineInset);
      const midStrip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.36, 0.08, 1.0), stripMat);
      midStrip.position.set(0, 0.05, 0);
      g.add(frontStrip, midStrip);
    }

    g.add(deck, edges, grid);
    let occluder: CameraOccluder | null = null;
    // Only the start pad stands on a column; the finish pad floats.
    if (isStart) {
      const colH = Math.max(2, plat.surfaceY - h - RING_GEOM.waterY);
      const colR = Math.min(w, l) * 0.34;
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(Math.min(w, l) * 0.22, colR, colH, 12),
        new THREE.MeshStandardMaterial({ color: th.padCol, roughness: 0.7, metalness: 0.1 }),
      );
      col.position.y = -h - colH / 2;
      occluder = { obj: col, x: plat.center[0], z: plat.center[2], minY: RING_GEOM.waterY, maxY: plat.surfaceY - h, radius: colR };
      g.add(col);
    }
    g.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });
    this.levelGroup.add(g);
    // Out of the picture until its level is shown, or until it can come in unseen.
    const parts: Part[] = [];
    drain(partSlices(g, parts));
    parts[0].on = g.visible = false;
    this.pads.set(plat, { group: g, part: parts[0], occluder, deckMat });
    this.refreshOccluders();
  }

  /** Takes a level out of the scene, and with it any pad no remaining level stands on. */
  private dropSegment(key: string): void {
    const seg = this.segments.get(key);
    if (!seg) return;
    this.segments.delete(key);
    this.levelGroup.remove(seg.group);
    disposeObject(seg.group);
    for (const p of seg.parts) if (!p.on) disposeObject(p.obj);
    for (const [plat, pad] of this.pads) {
      let used = false;
      for (const s of this.segments.values()) if (s.level.platforms.includes(plat)) { used = true; break; }
      if (used) continue;
      this.pads.delete(plat);
      this.levelGroup.remove(pad.group);
      disposeObject(pad.group);
    }
    this.refreshOccluders();
  }

  private clearAll(): void {
    for (const key of this.segments.keys()) this.dropSegment(key); // a Map iterates safely over its own deletions
  }

  private refreshOccluders(): void {
    const all: CameraOccluder[] = [];
    for (const seg of this.segments.values()) for (const o of seg.occluders) all.push(o);
    for (const pad of this.pads.values()) if (pad.occluder) all.push(pad.occluder);
    this.occluders = all;
  }

  /**
   * Which levels the scene holds this frame, and how far the background build of the next one
   * gets. Returns the current level's segment.
   */
  private syncSegments(sim: RingsSim): Segment {
    this.built = false;
    const route = sim.route;
    const lvl = sim.currentLevel;
    const curKey = RingsWorld.keyOf(route, lvl);

    if (route !== 'endless') {
      // One level at a time, built whole the frame it is first shown. A new level means a spawn.
      const have = this.segments.get(curKey);
      if (have) return have;
      this.clearAll();
      this.camInit = false;
      const seg = this.ensureSegment(route, lvl, true, sim.course);
      this.showWhole(seg);
      return seg;
    }

    // Another map, or the same one flown level by level: none of it belongs in this run, and the picture starts anew.
    for (const [key, seg] of this.segments) {
      if (key === RingsWorld.keyOf(route, seg.level) && seg.level.mapId === lvl.mapId) continue;
      this.dropSegment(key);
      this.camInit = false;
    }

    const pos = sim.state.pos;
    this.sceneCut = !this.camInit || this.lastCarPos.distanceToSquared(this.tmpCar.set(...pos)) > RL_CAM.teleportSq;
    const isNew = !this.segments.has(curKey);
    const cur = this.ensureSegment(route, lvl, true, sim.course);
    if (isNew || this.curKey !== curKey || this.sceneCut) this.showWhole(cur);
    this.curKey = curKey;

    // The levels ahead, by how far along the course their start is. Made one at a time, the nearest first.
    const far = this.fogFarOf(lvl), lead = lvl.mapId === 'gauntlet' ? PREPARE_LEAD.gauntlet : PREPARE_LEAD.other;
    const ahead = new Set<string>();
    let way = this.wayLeft(sim), busy = false;
    for (let i = sim.level; i < sim.course.length && (way < far + lead || (i === sim.level && lvl.mapId !== 'gauntlet')); i++) {
      const level = sim.course[i], key = RingsWorld.keyOf(route, level);
      ahead.add(key);
      const seg = this.ensureSegment(route, level, false, sim.course);
      // Nothing was in the picture before a cut: what can be seen after it is there from its first frame.
      if (this.sceneCut && way < far) this.showWhole(seg);
      if (!busy && (seg.steps.length || seg.running)) {
        busy = true;
        // It has to be whole when the car lands on its pad: the nearer the car, the more of a frame it gets.
        const left = lvl.rings.length - sim.ringIndex;
        this.advance(seg, this.buildBudgetMs * (i > sim.level ? 1 : sim.awaitingPad ? HURRY.pad : left <= 1 ? HURRY.one : left <= 2 ? HURRY.two : 1));
      }
      way += lengthOf(level);
    }

    // The level behind stays whole for as long as the car is in this one. After a start further on it is made the
    // same way, as its gold ring, right behind the pad, is still solid in the simulation.
    const prev = sim.previousLevel;
    if (prev) {
      const had = this.segments.has(RingsWorld.keyOf(route, prev));
      const seg = this.ensureSegment(route, prev, false, sim.course);
      if (!had || this.sceneCut) this.showWhole(seg);
    }

    // A level ahead that is so no longer (the run began again) is dropped with the cut that did it.
    if (this.sceneCut) for (const [key, seg] of this.segments) if (seg.level.number > lvl.number && !ahead.has(key)) this.dropSegment(key);
    return cur;
  }

  /** How far the fog lets one see in `level` (u): in the Gauntlet, in the clearest of its worlds. */
  private fogFarOf(level: RingsLevel): number {
    return level.mapId === 'gauntlet' ? GAUNTLET_FAR : themeOf(level).fogFar;
  }

  /** From the car to the next level's start, ring by ring (u). */
  private wayLeft(sim: RingsSim): number {
    const lvl = sim.currentLevel;
    let at: readonly number[] = sim.state.pos, way = 0;
    for (let i = sim.ringIndex; i < lvl.rings.length; i++) {
      way += apart(at, lvl.rings[i].center);
      at = lvl.rings[i].center;
    }
    return way + apart(at, lvl.endPlatform.center);
  }

  /**
   * Brings in what is ready of the levels ahead and takes out what is left of the old ones, a part at a time and
   * only where it does not show: see rings-stream.ts. The level the car is in and the one behind it are whole.
   * The one before those goes as its parts fall behind the fog whichever way one looks, and not while they are in
   * the picture: the fog is measured along the view, so it closes later at the picture's sides. Any older, as soon as
   * they are not in the picture, as a map's levels may pass over one another.
   */
  private stream(level: number, sight: Sight, dt: number): void {
    for (const [key, seg] of this.segments) {
      const by = seg.level.number - level;
      if (by === 0 && seg.guide) seg.guide.material.opacity = Math.min(GUIDE.opacity, seg.guide.material.opacity + (GUIDE.opacity / GUIDE.fadeSec) * dt);
      if (by === 0) continue;
      if (by < 0) {
        // A rock or a ring of a level behind that stands where the car is going is in the way: it goes at the first chance.
        for (const p of seg.parts) if (p.on && p.blocks.has(level) && unseen(p, sight)) this.putPart(seg, p, false);
        if (by === -1) continue;
      }
      if (by > 0) {
        for (const p of seg.parts) {
          if (p.copies) {
            if (p.copies.left) { bringCopies(p, sight); this.putPart(seg, p, p.copies.left < p.copies.in.length); }
          } else if (!p.on && unseen(p, sight)) this.putPart(seg, p, true);
        }
        for (const plat of seg.level.platforms) {
          const pad = this.pads.get(plat);
          if (pad && !pad.part.on) pad.part.on = pad.group.visible = unseen(pad.part, sight);
        }
        continue;
      }
      const gone = (p: Part): boolean => (by !== -2 || beyond(p, sight.pos, sight.far)) && (this.sceneCut || unseen(p, sight));
      let left = false;
      for (const p of seg.parts) {
        if (!p.on) continue;
        if (gone(p)) this.putPart(seg, p, false); else left = true;
      }
      if (left || seg.level.platforms.some((plat) => !this.padShared(plat, seg) && !gone(this.pads.get(plat)!.part))) continue;
      // Freeing a level and making one are each a good part of a frame: never both in the same one.
      if (this.built && !this.sceneCut) continue;
      this.dropSegment(key);
      this.built = true; // and one level at most
    }
  }

  /** Whether a level other than `seg` stands on `plat` too. */
  private padShared(plat: RingsLevel['platforms'][number], seg: Segment): boolean {
    for (const s of this.segments.values()) if (s !== seg && s.level.platforms.includes(plat)) return true;
    return !this.pads.has(plat);
  }

  /** Colours a segment's rings for the active ring index: before it passed, after it upcoming. */
  private startFlash(b: RingMeshBundle, th: RingsWorldTheme): void {
    const f = this.flash;
    f.position.copy(b.group.position);
    f.quaternion.copy(b.group.quaternion);
    (f.material as THREE.MeshBasicMaterial).color.setHex(b.isCheckpoint ? th.ringCheckpoint : th.ringNextGlow);
    this.flashRadius = b.radius;
    this.flashStart = this.now;
  }

  /** Open the flash out and fade it; hidden once it has played, so it costs a draw only while it is seen. */
  private playFlash(): void {
    const f = this.flash, t = (this.now - this.flashStart) / FLASH_SEC;
    f.visible = t >= 0 && t < 1 && !this.lowDetail;
    if (!f.visible) return;
    f.scale.setScalar(this.flashRadius * (1 + FLASH_GROW * (1 - (1 - t) * (1 - t))));
    (f.material as THREE.MeshBasicMaterial).opacity = FLASH_OPACITY * (1 - t) * (1 - t);
  }

  private paintRings(seg: Segment, activeIndex: number, th: RingsWorldTheme, pulse: number): void {
    for (let i = 0; i < seg.ringBundles.length; i++) {
      const b = seg.ringBundles[i];
      const want: RingMeshBundle['visualState'] =
        i < activeIndex ? 'passed' : i === activeIndex ? 'active' : 'upcoming';
      const fine = !this.lowDetail && activeIndex >= 0 && i >= activeIndex && i <= activeIndex + FINE_AHEAD;
      if (b.fine !== fine) { b.fine = fine; setFine(b.outer.geometry, fine); setFine(b.inner.geometry, fine); }
      if (b.visualState !== want) {
        // The ring flown through is behind the camera by now: the flash is on the one it hands over to. Only a
        // pass does it: not a level shown already cleared, nor a respawn.
        if (want === 'passed' && b.visualState === 'active' && !this.lowDetail && i + 1 < seg.ringBundles.length) this.startFlash(seg.ringBundles[i + 1], th);
        b.visualState = want;
        if (want === 'passed') {
          b.outerMat.color.setHex(th.ringPassed);
          b.outerMat.emissive.setHex(th.ringPassedEmissive);
          b.outerMat.emissiveIntensity = 0.35;
          b.innerMat.color.setHex(th.ringPassed);
        } else if (want === 'active') {
          const col = b.isCheckpoint ? th.ringCheckpoint : th.ringNext;
          b.outerMat.color.setHex(col);
          b.outerMat.emissive.setHex(col);
          b.innerMat.color.setHex(b.isCheckpoint ? 0xffe49e : th.ringNextGlow);
        } else {
          b.outerMat.color.setHex(b.isCheckpoint ? th.ringCheckpoint : th.ringUpcoming);
          b.outerMat.emissive.setHex(b.isCheckpoint ? 0x3b2600 : th.ringUpcomingEmissive);
          b.outerMat.emissiveIntensity = 0.35;
          b.innerMat.color.setHex(b.isCheckpoint ? th.ringCheckpoint : th.ringNext);
        }
      }
      if (want === 'active') {
        b.outerMat.emissiveIntensity = 0.55 + pulse * 0.4;
      }
      // A passed ring has given its charge: its wall is gone until a respawn brings the ring back.
      b.wall.visible = this.boostWalls && want !== 'passed';
    }
  }

  /** Level `at` of an Endless course, made whole as the run would make it, for tests. */
  wholeLevel(course: readonly RingsLevel[], at: number): THREE.Group {
    const seg = this.ensureSegment('endless', course[at], true, course);
    this.showWhole(seg);
    return seg.group;
  }

  /** How many boost walls a segment shows, for tests. */
  wallsShown(levelNumber: number): number {
    let n = 0;
    for (const seg of this.segments.values()) {
      if (seg.level.number !== levelNumber) continue;
      for (const b of seg.ringBundles) if (b.wall.visible) n++;
    }
    return n;
  }

  /**
   * Narrows `gaps` to the face with unit normal `n` that the pivot of a car in pose `q` is `d` from.
   * A face turned away from the wheels, or one a wheel is already well past, is not one to reach.
   */
  private wheelGaps(q: Quat, n: Vec3, d: number, gaps: number[]): void {
    const up = qRotate(q, [0, 1, 0]);
    const axle = qRotate(q, [1, 0, 0]);
    const facing = up[0] * n[0] + up[1] * n[1] + up[2] * n[2];
    if (facing <= SUSPENSION.faceAlign) return;
    // A tyre is round and wide, so tilted it reaches further than the point under its axle does.
    const across = axle[0] * n[0] + axle[1] * n[1] + axle[2] * n[2];
    const reach = SUSPENSION.tyreRadius * (Math.sqrt(Math.max(0, 1 - across * across)) - facing) + SUSPENSION.tyreHalfWidth * Math.abs(across);
    for (let i = 0; i < WHEELS.length; i++) {
      const p = qRotate(q, WHEELS[i] as Vec3);
      const gap = (d + p[0] * n[0] + p[1] * n[1] + p[2] * n[2] - reach) / facing;
      if (gap > -SUSPENSION.under && gap < gaps[i]) gaps[i] = gap;
    }
  }

  /** The suspension for this frame: what the drive does to the body and how far the wheels hang. */
  private stepBody(sim: RingsSim, shown: { quat: Quat; pos: Vec3 }, deckY: number | null, dt: number): SuspensionView {
    const st = sim.state;
    const dip = this.settle.dip;
    if (sim.phase === 'ready' || sim.phase === 'resetting') {
      resetSuspension(this.suspension);
      this.lastFace = null;
    }
    if (st.contact) this.lastFace = st.contact;
    else if (st.grounded) this.lastFace = null;

    // How far each wheel is from the face under it, using the presented pose (including `dip`) so
    // each wheel compresses independently where it meets the deck or surface while airborne wheels
    // stay unaffected.
    const drive = this.drive;
    drive.gaps.fill(Infinity);
    const face = st.contact ?? (st.grounded ? null : this.lastFace);
    if (face) {
      const at = sampleSurface(face, shown.pos);
      if (at.edge <= 0) this.wheelGaps(shown.quat, at.n, at.d - (deckY === null ? dip : 0), drive.gaps);
    }
    if (!st.contact && !st.grounded && sim.currentLevel.surfaces.length) {
      for (const s of sim.currentLevel.surfaces) {
        if (!s.drivable || s === face) continue;
        const at = sampleSurface(s, shown.pos);
        if (at.edge <= 0 && at.d < 3) this.wheelGaps(shown.quat, at.n, at.d, drive.gaps);
      }
    }
    if (!st.contact && deckY !== null) this.wheelGaps(shown.quat, [0, 1, 0], shown.pos[1] - deckY, drive.gaps);

    // What the wheels did to the body over the sim's last tick: its change of velocity less
    // gravity, so it holds on any face and through a pause.
    drive.grounded = st.grounded;
    drive.forwardAccel = drive.rightAccel = 0;
    if (st.grounded && sim.prev.grounded && sim.phase === 'flying') {
      const ax = (st.vel[0] - sim.prev.vel[0]) / DT;
      const ay = (st.vel[1] - sim.prev.vel[1]) / DT + FLIGHT.gravity;
      const az = (st.vel[2] - sim.prev.vel[2]) / DT;
      const fwd = qRotate(shown.quat, [0, 0, 1]);
      const right = qRotate(shown.quat, [-1, 0, 0]);
      // Nothing on the ground pushes harder than the brakes; past that it is a bump.
      const max = FLIGHT.brakeAccel;
      drive.forwardAccel = Math.max(-max, Math.min(max, ax * fwd[0] + ay * fwd[1] + az * fwd[2]));
      drive.rightAccel = Math.max(-max, Math.min(max, ax * right[0] + ay * right[1] + az * right[2]));
    }
    stepSuspension(this.suspension, drive, dt);

    const out = this.susp;
    out.pitch = this.suspension.pitch;
    out.roll = this.suspension.roll;
    // Per-wheel `droop` already encodes each wheel's independent compression against the surface,
    // so no uniform 4-wheel `lift` overrides the wheels on an angled landing.
    out.lift = 0;
    out.heave = deckY !== null ? 0 : -dip;
    return out;
  }

  /** Lay the contact patch under the car, turned with it; `deckY` is null with no deck below. */
  private placeContact(q: Quat, x: number, y: number, z: number, deckY: number | null): void {
    const gap = deckY === null ? Infinity : y - deckY;
    const k = 1 - (gap - FLIGHT.carRestHeight) / CONTACT_FADE;
    this.contact.visible = !this.lowDetail && gap > 0 && k > 0;
    if (!this.contact.visible || deckY === null) return;
    const nose = qRotate(q, [0, 0, 1]);
    this.contact.position.set(x, deckY + 0.07, z);
    this.contact.rotation.y = Math.atan2(nose[0], nose[2]);
    this.contact.material.opacity = 0.62 * Math.min(1, k);
  }

  sync(
    sim: RingsSim,
    alpha: number,
    cameraMode: RingsCamera,
    timeSec: number,
    dtSec = 1 / 60,
    cam: RingsCamSettings = RL_CAM_DEFAULT,
    stick: { x: number; y: number } = { x: 0, y: 0 },
  ): { playerPos: Vec3; playerQuat: Quat; susp: SuspensionView; camPos: Vec3; camLook: Vec3; fov: number; building: boolean; light: LightRig } {
    this.now = timeSec;
    // A level is made piece by piece while another is flown: what has arrived since the last look joins in.
    if (this.realistic && --this.shadeIn <= 0) { this.shadeIn = SHADE_EVERY; this.shade(); }
    const lvl = sim.currentLevel;
    this.boostWalls = sim.boostTank;
    const cur = this.syncSegments(sim);
    const th = themeOf(lvl);
    this.useMap(lvl);
    this.paintAtmosphere(lvl, sim.ringIndex);
    const dt = Math.min(0.05, Math.max(0.001, dtSec));

    const a = sim.phase === 'flying' ? Math.max(0, Math.min(1, alpha)) : 1;
    const px = sim.prev.pos[0] + (sim.state.pos[0] - sim.prev.pos[0]) * a;
    const py = sim.prev.pos[1] + (sim.state.pos[1] - sim.prev.pos[1]) * a;
    const pz = sim.prev.pos[2] + (sim.state.pos[2] - sim.prev.pos[2]) * a;
    this.paintHorizon(lvl, sim.ringIndex, px, py, pz);
    const playerPos: Vec3 = [px, py, pz];

    // With its wheels in reach of the deck the sim puts the car flat on it; the settle plays the
    // last of the lean out from there. That lean is the whole of the settle, so on that tick the
    // sim's own pose is taken whole too, not part way from the airborne one before it.
    const st = sim.state;
    const landed = st.landSeq !== this.lastLandSeq;
    if (sim.phase === 'ready' || sim.phase === 'resetting') {
      // A spawn: the car is placed, not landed.
      this.settle.active = false;
      this.lastLandSeq = st.landSeq;
    } else if (landed) {
      this.lastLandSeq = st.landSeq;
      startSettle(this.settle, st);
    }
    const rotA = st.landSeq !== sim.prev.landSeq ? 1 : a;
    const playerQuat = qSlerp(stateQuat(sim.prev.rot), stateQuat(st.rot), rotA);
    if (st.grounded) stepSettle(this.settle, dt);
    else releaseSettle(this.settle, dt);
    // On a wall, ramp or ceiling the car is held by that face, not by a pad it may be over.
    const deck = st.contact ? null : platformUnder(px, pz, lvl.platforms);
    const shown = presentedPose(this.settle, playerQuat, playerPos, deck ? deck.surfaceY : null);
    if (st.contact && this.settle.active) {
      // Settling onto a wall, ramp or ceiling: no tyre or corner goes into the face while the tilt plays out.
      const at = sampleSurface(st.contact, shown.pos);
      const lift = reachToward(shown.quat, at.n) - at.d;
      if (lift > 0) shown.pos = [shown.pos[0] + at.n[0] * lift, shown.pos[1] + at.n[1] * lift, shown.pos[2] + at.n[2] * lift];
    }

    const susp = this.stepBody(sim, shown, deck ? deck.surfaceY : null, dt);

    // Hammers and rotors, at the hazards' clock for this frame.
    const hazardSec = sim.hazardSec + (sim.phase === 'flying' ? a * DT : 0);
    for (const seg of this.segments.values()) seg.pieces?.update(hazardSec);

    this.placeContact(playerQuat, px, py, pz, deck ? deck.surfaceY : null);

    this.floorGroup.position.set(Math.round(px / 25) * 25, 0, Math.round(pz / 25) * 25);

    this.mist.update(lvl.mapId, this.misty, timeSec);
    this.tide.update(lvl.mapId, this.misty, timeSec);
    moveSurf(timeSec);

    // Subtle ambient particles wrapped in a box around the car (1 draw call)
    const pAttr = this.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
    const pArr = pAttr.array as Float32Array;
    const driftY = timeSec * th.particleRise;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const idx = i * 3;
      const baseY = this.particleOffsets[idx + 1] + driftY;
      const wrappedY = ((baseY % PARTICLE_HEIGHT) + PARTICLE_HEIGHT) % PARTICLE_HEIGHT;
      pArr[idx] = px + this.particleOffsets[idx] + Math.sin(timeSec * 0.7 + i) * 2.2;
      pArr[idx + 1] = Math.max(RING_GEOM.waterY + 1, py - PARTICLE_HEIGHT * 0.35 + wrappedY);
      pArr[idx + 2] = pz + this.particleOffsets[idx + 2] + Math.cos(timeSec * 0.6 + i) * 2.2;
    }
    pAttr.needsUpdate = true;

    // Update ring materials only on state changes + gentle emissive pulse on the active ring.
    // A level already cleared shows all its rings passed; one still ahead shows them all upcoming.
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.2);
    for (const seg of this.segments.values()) {
      const activeIndex = seg === cur ? sim.ringIndex : seg.level.number < lvl.number ? seg.ringBundles.length : -1;
      this.paintRings(seg, activeIndex, themeOf(seg.level), pulse);
      if (seg.beaconMesh && seg.beaconHalo) {
        seg.beaconMesh.rotation.y = timeSec * 1.1;
        seg.beaconMesh.rotation.x = timeSec * 0.6;
        seg.beaconHalo.rotation.y = -timeSec * 0.9;
        seg.beaconHalo.rotation.x = Math.PI * 0.35;
      }
    }
    this.playFlash();

    // Rocket League-style camera: always locked directly to the car (zero position lag),
    // only smoothing horizontal swivel / beacon aim direction so the car never drifts out of frame.
    // Past the gold ring the target is the pad ahead, not the ring just left behind.
    const carVec = this.tmpCar.set(px, py, pz);
    const next = sim.route === 'endless' && sim.level < sim.course.length ? sim.course[sim.level] : null;
    const curPos = sim.awaitingPad ? lvl.beaconPos : sim.activeRing.center;
    const nextPos = sim.awaitingPad
      ? (next ? next.rings[0].center : lvl.beaconPos)
      : sim.ringIndex + 1 < lvl.rings.length ? lvl.rings[sim.ringIndex + 1].center : lvl.beaconPos;
    const curRing = this.tmpCur.set(...curPos);
    const nextRing = this.tmpNext.set(...nextPos);
    const nose = qRotate(playerQuat, [0, 0, 1]);
    const vel = sim.state.vel;
    const spd = Math.hypot(vel[0], vel[1], vel[2]);

    const teleported = !this.camInit || this.lastCarPos.distanceToSquared(carVec) > RL_CAM.teleportSq;
    this.lastCarPos.copy(carVec);

    const distToCur = carVec.distanceTo(curRing);
    const lookAheadBlend = Math.max(0, Math.min(1, (28 - distToCur) / 22));
    const rawAim = this.tmpAim.lerpVectors(curRing, nextRing, lookAheadBlend * lookAheadBlend);

    if (teleported) {
      this.smoothAim.copy(curRing);
      const nLen = Math.hypot(nose[0], nose[2]);
      if (nLen > 1e-3) this.heading.set(nose[0] / nLen, 0, nose[2] / nLen);
      else this.heading.set(0, 0, 1);
      this.ringNudge = { yaw: 0, pitch: 0 };
      this.pitchBias = 0;
      this.camUp.set(0, 1, 0);
      this.facePitch = 0;
      this.ceilDrop = 0;
      this.freeLook = { yaw: 0, pitch: 0 };
      this.camInit = true;
    } else {
      this.smoothAim.lerp(rawAim, 1 - Math.exp(-7 * dt));
    }

    // The game's units to the world's; a camera with no stiffness falls back as the car speeds up.
    const camHeight = cam.height * RL_SCALE;
    const camDistance = cam.distance * RL_SCALE * (1 + (1 - cam.stiffness) * RL_CAM.looseFallBack * Math.min(1, spd / FLIGHT.maxSpeed));

    // Both cameras are worked out every frame, so a switch moves between two live ones.
    // The car camera.
    // On a wall or ceiling the picture stays upright: only the point the camera hangs from moves off the face.
    const faceN = st.contact ? sampleSurface(st.contact, playerPos).n : null;
    {
      const hDir = this.tmpDir;
      let hasTargetHeading = false;
      if (sim.state.grounded) {
        const nLen = Math.hypot(nose[0], nose[2]);
        // Driving straight up or down a wall the nose has no compass direction: the view holds the one it had.
        if (nLen > (faceN ? FACE_CAM.minHeading : 1e-3)) {
          hDir.set(nose[0] / nLen, 0, nose[2] / nLen);
          hasTargetHeading = true;
        }
      } else {
        const hSpd = Math.hypot(vel[0], vel[2]);
        if (hSpd > RL_CAM.airSwivelMinSpeed) {
          const vx = vel[0] / hSpd;
          const vz = vel[2] / hSpd;
          // Follow flight heading when flying forward/turning, but hold steady on direct head-on rebounds
          if (vx * this.heading.x + vz * this.heading.z > -0.35) {
            hDir.set(vx, 0, vz);
            hasTargetHeading = true;
          }
        }
      }
      if (hasTargetHeading) {
        this.heading.lerp(hDir, 1 - Math.exp(-RL_CAM.swivelRate * dt));
        this.heading.y = 0;
        if (this.heading.lengthSq() > 1e-6) this.heading.normalize();
      }

      // `pitchBias` is in degrees here: how far the view leans with a climb or a dive.
      const wantPitchBias = sim.state.grounded ? 0 : Math.max(-RL_CAM.pitchFollowMax, Math.min(RL_CAM.pitchFollowMax, vel[1] * RL_CAM.pitchFollow));
      this.pitchBias += (wantPitchBias - this.pitchBias) * (1 - Math.exp(-RL_CAM.pitchBiasRate * dt));

      // The game's car camera: a point `height` over the car, and the camera `distance` behind it
      // along the line of sight, which runs with the car's heading tilted by `angle`. The car sits
      // under the middle of the picture, not on it.
      // Free look swings that line of sight round the point over the car.
      this.freeLook = stepFreeLook(this.freeLook, stick.x, stick.y, cam.swivel, cam.invertSwivel, dt);
      const kFace = teleported ? 1 : 1 - Math.exp(-FACE_CAM.rate * dt);
      const upWant = facePivotUp(faceN);
      this.camUp.x += (upWant[0] - this.camUp.x) * kFace;
      this.camUp.y += (upWant[1] - this.camUp.y) * kFace;
      this.camUp.z += (upWant[2] - this.camUp.z) * kFace;
      this.facePitch += (facePitchWanted(faceN, nose) - this.facePitch) * kFace;
      const tilt = (cam.angle + this.pitchBias + this.facePitch - this.freeLook.pitch) * (Math.PI / 180);
      const cosT = Math.cos(tilt), sinT = Math.sin(tilt);
      const turnY = this.freeLook.yaw * (Math.PI / 180), cosY = Math.cos(turnY), sinY = Math.sin(turnY);
      const hx = this.heading.x * cosY - this.heading.z * sinY, hz = this.heading.z * cosY + this.heading.x * sinY;
      const sx = hx * cosT, sy = sinT, sz = hz * cosT;
      this.camPos.set(
        carVec.x + this.camUp.x * camHeight - sx * camDistance,
        Math.max(RING_GEOM.waterY + 2.8, carVec.y + this.camUp.y * camHeight - sy * camDistance),
        carVec.z + this.camUp.z * camHeight - sz * camDistance,
      );
      this.camLook.set(this.camPos.x + sx * 10, this.camPos.y + sy * 10, this.camPos.z + sz * 10);
      // Looking up drops the camera: the pad under the car, or under the camera, stops it.
      if (this.freeLook.pitch < 0) {
        for (const deck of [platformUnder(px, pz, lvl.platforms), platformUnder(this.camPos.x, this.camPos.z, lvl.platforms)]) {
          if (!deck || py < deck.surfaceY) continue;
          const lift = deck.surfaceY + CAM_SLAB_CLEARANCE - this.camPos.y;
          if (lift > 0) { this.camPos.y += lift; this.camLook.y += lift; }
        }
      }
      this.tmpDir.set(sx, sy, sz);
    }

    // The ring camera: the car camera with its view turned a little toward the next ring. It hints
    // at where the ring is and never takes the view off where the car is going.
    {
      const sight = this.tmpDir;
      const want = ringNudgeWanted(
        [sight.x, sight.y, sight.z],
        [this.smoothAim.x - carVec.x, this.smoothAim.y - carVec.y, this.smoothAim.z - carVec.z],
      );
      const k = 1 - Math.exp(-RING_NUDGE.rate * dt);
      this.ringNudge.yaw += (want.yaw - this.ringNudge.yaw) * k;
      this.ringNudge.pitch += (want.pitch - this.ringNudge.pitch) * k;
      const s = turnSight([sight.x, sight.y, sight.z], this.ringNudge.yaw, this.ringNudge.pitch);
      this.ringPos.set(
        carVec.x + this.camUp.x * camHeight - s[0] * camDistance,
        Math.max(RING_GEOM.waterY + 2.8, carVec.y + this.camUp.y * camHeight - s[1] * camDistance),
        carVec.z + this.camUp.z * camHeight - s[2] * camDistance,
      );
      this.ringLook.set(this.ringPos.x + s[0] * 10, this.ringPos.y + s[1] * 10, this.ringPos.z + s[2] * 10);
    }

    // A ceiling over the car, or where the car will be shortly: both cameras come down under it ahead of time.
    {
      const unders: number[] = [];
      const lead = CEILING_CAM.aheadSec;
      for (const s of lvl.surfaces) {
        if (s.kind !== 'quad' || s.n[1] > -0.7) continue;
        for (const k of [0, 0.5, 1]) {
          const at = sampleSurface(s, [px + vel[0] * lead * k, py, pz + vel[2] * lead * k]);
          // Only a slab the car is under counts, and not one far overhead.
          if (at.edge === 0 && at.d > 0 && at.d < 30) { unders.push(py + at.d); break; }
        }
      }
      const want = Math.max(ceilingDrop(this.camPos.y, unders), ceilingDrop(this.ringPos.y, unders));
      this.ceilDrop = teleported ? want : this.ceilDrop + (want - this.ceilDrop) * (1 - Math.exp(-CEILING_CAM.rate * dt));
      if (this.ceilDrop > 1e-3) {
        const floorY = RING_GEOM.waterY + 2.8;
        for (const [pos, look] of [[this.camPos, this.camLook], [this.ringPos, this.ringLook]] as const) {
          const d = Math.min(this.ceilDrop, Math.max(0, pos.y - floorY));
          pos.y -= d;
          look.y -= d;
        }
      }
    }

    const ring = cameraMode === 'beacon';
    this.camBlend = teleported ? (ring ? 1 : 0) : stepCamBlend(this.camBlend, ring, RL_CAM.transitionSec, cam.transition, dt);
    if (this.camBlend <= 0 || this.camBlend >= 1) {
      this.camTurn = { orbit: 0, look: 0 };
      if (this.camBlend >= 1) {
        this.camPos.copy(this.ringPos);
        this.camLook.copy(this.ringLook);
      }
    } else {
      const mid = blendCamera(
        [px, py, pz],
        { pos: [this.camPos.x, this.camPos.y, this.camPos.z], look: [this.camLook.x, this.camLook.y, this.camLook.z] },
        { pos: [this.ringPos.x, this.ringPos.y, this.ringPos.z], look: [this.ringLook.x, this.ringLook.y, this.ringLook.z] },
        this.camBlend,
        this.camTurn,
      );
      this.camTurn = mid.turn;
      this.camPos.set(...mid.pos);
      this.camLook.set(mid.pos[0] + mid.dir[0] * 10, mid.pos[1] + mid.dir[1] * 10, mid.pos[2] + mid.dir[2] * 10);
    }

    // A slab the car is in front of keeps the camera on the car's side of it (a ceiling, a wall on a turn).
    for (const s of lvl.surfaces) {
      if (s.role === 'tube') continue;
      const atCam = sampleSurface(s, [this.camPos.x, this.camPos.y, this.camPos.z]);
      if (atCam.edge > 0 || atCam.d >= CAM_SLAB_CLEARANCE) continue;
      if (sampleSurface(s, playerPos).d <= 0) continue;
      const push = CAM_SLAB_CLEARANCE - atCam.d;
      this.camPos.x += atCam.n[0] * push;
      this.camPos.y += atCam.n[1] * push;
      this.camPos.z += atCam.n[2] * push;
    }

    for (const o of this.fogged) o.visible = true;
    this.fogged.length = 0;
    // Keep camera sightline 100% clear: hide any obstacle/pillar/column that clips the camera or sits between camera and car
    this.updateCameraSightline(this.camPos.x, this.camPos.y, this.camPos.z, px, py, pz);

    // Scenery wholly past the fog is not drawn.
    const fog = this.scene.fog;
    this.ahead.subVectors(this.camLook, this.camPos).normalize();
    const far = fog instanceof THREE.Fog ? fog.far : Infinity;
    // A ring is a shape against the far rows even where the fog has closed: it goes only behind the last of them.
    const last = fog instanceof THREE.Fog && this.landscape ? lastRow(fog.near, fog.far) : far;
    // The Gauntlet's tall pieces still show against its far rows past the fog.
    const hid = this.lowDetail && lvl.mapId !== 'gauntlet' ? far : last;
    for (const seg of this.segments.values()) {
      cullCells(seg.cells, this.camPos, this.ahead, far);
      cullCells(seg.rings, this.camPos, this.ahead, last);
      // So with the rest of a level: what the far rows hide, or in low detail what the fog does, costs nothing.
      for (const p of seg.parts) {
        if (!p.on || !p.obj.visible || p.obj.userData[LANDSCAPE] === true || !behind(p, this.camPos, this.ahead, hid)) continue;
        p.obj.visible = false;
        this.fogged.push(p.obj);
      }
    }

    // The game gives its field of view across a 16:9 picture; the renderer wants it top to bottom.
    const tanV = Math.tan((cam.fov * Math.PI) / 360) * (9 / 16);
    const fov = 2 * Math.atan(tanV) * (180 / Math.PI);
    if (sim.route === 'endless') {
      const s = this.sight;
      s.right.set(-this.ahead.z, 0, this.ahead.x).normalize();
      s.up.crossVectors(s.right, this.ahead);
      // As Scene3D frames it: a picture narrower than 5:4 is drawn from further off, so it takes in more.
      const ratio = typeof innerWidth === 'number' && innerHeight > 0 ? innerWidth / innerHeight : 16 / 9;
      s.tanV = (tanV / Math.min(1, Math.max(0.62, ratio / 1.25))) * SIGHT_ROOM;
      s.tanH = s.tanV * ratio;
      s.far = far;
      this.stream(lvl.number, s, dt);
    }
    return {
      playerPos: shown.pos,
      playerQuat: shown.quat,
      susp,
      camPos: [this.camPos.x, this.camPos.y, this.camPos.z],
      camLook: [this.camLook.x, this.camLook.y, this.camLook.z],
      fov,
      building: this.built,
      light: this.light,
    };
  }

  /**
   * Ensures world objects (spires, trunks, ring pillars, platform columns) never obstruct
   * or clip into the camera without ever altering or pushing the camera's smooth path.
   */
  private updateCameraSightline(cx: number, cy: number, cz: number, px: number, py: number, pz: number): void {
    const abx = px - cx;
    const abz = pz - cz;
    const ab2 = abx * abx + abz * abz;
    const invAb2 = ab2 > 1e-4 ? 1 / ab2 : 0;

    for (let i = 0; i < this.occluders.length; i++) {
      const o = this.occluders[i];
      // Closest point along the horizontal camera -> car segment
      const t = invAb2 > 0 ? Math.max(0, Math.min(1, ((o.x - cx) * abx + (o.z - cz) * abz) * invAb2)) : 0;
      const sx = cx + abx * t;
      const sz = cz + abz * t;
      const sy = cy + (py - cy) * t;
      const clearance = o.radius + 4.5;
      const dx = o.x - sx;
      const dz = o.z - sz;
      const blocksView =
        dx * dx + dz * dz < clearance * clearance &&
        sy >= o.minY - 3 &&
        sy <= o.maxY + 3;
      o.obj.visible = !blocksView;
    }
  }

  private disposed = false;
  /**
   * Take the world out of the scene and free what it owns on the GPU: the levels and pads in
   * place, the far rows, the floor and the particles. Scenery models cached for the session (`userData.shared`,
   * see rings-props.ts) are left for the next world. Idempotent; the world must not be used afterwards.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearAll();
    for (const m of this.backdrops.values()) {
      this.root.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.backdrops.clear();
    if (this.ranges) { this.root.remove(this.ranges); this.ranges.geometry.dispose(); (this.ranges.material as THREE.Material).dispose(); this.ranges = null; }
    this.mist.dispose();
    this.tide.dispose();
    disposeObject(this.root);
    this.wallDiscMat.dispose();
    this.wallBoltMat.dispose();
    this.floorGrid = null;
    this.root.clear();
    this.scene.remove(this.root);
  }
}
