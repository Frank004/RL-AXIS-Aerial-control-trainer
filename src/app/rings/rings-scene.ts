import * as THREE from 'three';
import { RAD, qRotate, qSlerp, type Quat, type Vec3 } from '../../core/math.ts';
import { stateQuat } from '../../core/physics.ts';
import {
  PLATFORM_GEOM,
  RING_GEOM,
  type RingPlatform,
  type RingsCamera,
  type RingsLevel,
  type RingsMapId,
  type RingsSim,
} from '../../core/rings/index.ts';
import {
  GROUND_CLUTTER,
  RINGS_THEMES,
  buildWorldObstacles,
  buildWorldScenery,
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
}

const PARTICLE_COUNT = 140;
const PARTICLE_SPAN = 180;
const PARTICLE_HEIGHT = 95;

/** Rocket League Car Cam / Ring Cam parameters (rigidly anchored to the car, zero position lag). */
const RL_CAM = {
  distance: 14.8,
  height: 4.5,
  lookHeight: 2.8,
  lookForward: 3.6,
  swivelRate: 7.5,
  beaconTurnRate: 8.0,
  pitchBiasRate: 5.5,
  airSwivelMinSpeed: 6,
  teleportSq: 225,
} as const;

/**
 * Dedicated Three.js renderer for all 6 Rings worlds (Beach, Ice, Forest, Fire, Caves, Jungle).
 *
 * Uses `InstancedMesh` for environment landmarks, opaque ring toruses (zero full-screen
 * transparent overdraw when passing rings), a single `THREE.Points` ambient particle layer,
 * and pre-allocated scratch vectors for silky 60-120 FPS in the browser.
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

  private ringBundles: RingMeshBundle[] = [];
  private occluders: CameraOccluder[] = [];
  private beaconMesh: THREE.Mesh | null = null;
  private beaconHalo: THREE.Mesh | null = null;
  private guideLine: THREE.Line | null = null;

  private builtKey = '';
  private activeMap: RingsMapId = 'ice';
  private lowDetail = false;

  // Rocket League-style car-locked camera state + reusable scratch vectors (zero per-frame GC allocations)
  private camPos = new THREE.Vector3(0, 26, -24);
  private camLook = new THREE.Vector3(0, 22, 20);
  private smoothAim = new THREE.Vector3(0, 26, 60);
  private lastCarPos = new THREE.Vector3();
  private camInit = false;
  private heading = new THREE.Vector3(0, 0, 1);
  private beaconDir = new THREE.Vector3(0, 0, 1);
  private pitchBias = 0;
  private readonly tmpCar = new THREE.Vector3();
  private readonly tmpCur = new THREE.Vector3();
  private readonly tmpNext = new THREE.Vector3();
  private readonly tmpAim = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    this.root.visible = false;
    this.buildFloor('ice');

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

    this.root.add(this.floorGroup, this.levelGroup, this.particles);
    this.scene.add(this.root);
  }

  private buildFloor(mapId: RingsMapId): void {
    const th = RINGS_THEMES[mapId];
    if (!this.floorMat) {
      this.floorMat = new THREE.MeshStandardMaterial({
        color: th.floorColor,
        emissive: th.floorEmissive,
        roughness: th.floorRoughness,
        metalness: 0.2,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), this.floorMat);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = RING_GEOM.waterY;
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
    const grid = new THREE.GridHelper(2400, 96, th.gridMain, th.gridSub);
    grid.position.y = RING_GEOM.waterY + 0.08;
    const gmat = grid.material as THREE.Material;
    gmat.transparent = true;
    gmat.opacity = 0.45;
    this.floorGrid = grid;
    this.floorGroup.add(grid);
  }

  setActive(v: boolean): void {
    this.root.visible = v;
    if (!v) this.camInit = false;
  }

  /**
   * Sheds the purely decorative ground clutter. Called when dynamic resolution has already
   * fallen to its lowest steps, so a struggling machine spends what it has on the course.
   */
  setLowDetail(low: boolean): void {
    if (low === this.lowDetail) return;
    this.lowDetail = low;
    const clutter = this.levelGroup.getObjectByName(GROUND_CLUTTER);
    if (clutter) clutter.visible = !low;
  }

  /** Returns the sky/fog configuration for `mapId` so Scene3D matches the world atmosphere. */
  static themeFor(mapId: RingsMapId): { bg: number; fogNear: number; fogFar: number } {
    const th = RINGS_THEMES[mapId];
    return { bg: th.sky, fogNear: th.fogNear, fogFar: th.fogFar };
  }

  /** Rebuild 3D geometry for `level` in its themed biome. */
  loadLevel(level: RingsLevel): void {
    const key = `${level.mapId}:${level.number}`;
    if (this.builtKey === key) return;
    this.clearLevel();
    this.builtKey = key;
    this.camInit = false;

    const th = RINGS_THEMES[level.mapId];
    if (this.activeMap !== level.mapId) {
      this.activeMap = level.mapId;
      this.buildFloor(level.mapId);
      this.particleMat.color.setHex(th.particleColor);
    }

    // 1. Drivable Start & Checkpoint Platforms
    for (const plat of level.platforms) {
      this.buildPlatformMesh(plat, th);
    }

    // 2. Rings (opaque toruses to avoid transparent overdraw when passing camera edges)
    const zAxis = new THREE.Vector3(0, 0, 1);
    const pillarMat = level.rings.some((r) => r.hasPillar)
      ? new THREE.MeshStandardMaterial({
          color: th.pillar,
          roughness: 0.65,
          metalness: 0.15,
        })
      : null;

    for (const r of level.rings) {
      const g = new THREE.Group();
      g.position.set(...r.center);
      const normal = new THREE.Vector3(...r.normal).normalize();
      g.quaternion.setFromUnitVectors(zAxis, normal);

      const tube = Math.max(RING_GEOM.minTubeRadius, r.radius * RING_GEOM.tubeRatio);
      const outerMat = new THREE.MeshStandardMaterial({
        color: r.isCheckpoint ? th.ringCheckpoint : th.ringUpcoming,
        emissive: r.isCheckpoint ? 0x553300 : th.ringUpcomingEmissive,
        emissiveIntensity: 0.65,
        roughness: 0.28,
        metalness: 0.22,
      });
      const outer = new THREE.Mesh(new THREE.TorusGeometry(r.radius, tube, 10, 34), outerMat);

      const innerMat = new THREE.MeshBasicMaterial({
        color: r.isCheckpoint ? th.ringCheckpoint : th.ringNextGlow,
      });
      const inner = new THREE.Mesh(
        new THREE.TorusGeometry(Math.max(1, r.radius - tube * 0.9), tube * 0.24, 6, 34),
        innerMat,
      );

      g.add(outer, inner);
      this.levelGroup.add(g);

      if (r.hasPillar && pillarMat) {
        const bottomY = r.center[1] - r.radius;
        if (bottomY > RING_GEOM.waterY + 1) {
          const h = bottomY - RING_GEOM.waterY;
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.75, h, 8), pillarMat);
          p.position.set(r.center[0], RING_GEOM.waterY + h / 2, r.center[2]);
          this.levelGroup.add(p);
          this.occluders.push({ obj: p, x: r.center[0], z: r.center[2], minY: RING_GEOM.waterY, maxY: bottomY, radius: 1.2 });
        }
      }

      this.ringBundles.push({
        group: g,
        outer,
        inner,
        outerMat,
        innerMat,
        radius: r.radius,
        isCheckpoint: r.isCheckpoint,
        visualState: 'none',
      });
    }

    // 3. Smooth flight guide line
    const pts: THREE.Vector3[] = [
      new THREE.Vector3(
        level.startPlatform.center[0],
        level.startPlatform.surfaceY + 4,
        level.startPlatform.center[2] + level.startPlatform.halfLength * 0.7,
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
      opacity: 0.35,
    });
    this.guideLine = new THREE.Line(guideGeo, guideMat);
    this.guideLine.computeLineDistances();
    this.levelGroup.add(this.guideLine);

    // 4. Goal Beacon Orb
    this.beaconMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(3.8, 1),
      new THREE.MeshStandardMaterial({
        color: th.beacon,
        emissive: th.beacon,
        emissiveIntensity: 0.85,
        roughness: 0.2,
      }),
    );
    this.beaconMesh.position.set(...level.beaconPos);

    this.beaconHalo = new THREE.Mesh(
      new THREE.TorusGeometry(6.4, 0.22, 8, 36),
      new THREE.MeshBasicMaterial({ color: th.beacon, transparent: true, opacity: 0.7 }),
    );
    this.beaconHalo.position.set(...level.beaconPos);
    this.levelGroup.add(this.beaconMesh, this.beaconHalo);

    // 5. Themed hazard pillars & instanced world landmarks
    buildWorldObstacles(level, this.levelGroup, this.occluders);
    buildWorldScenery(level, this.levelGroup);

    const clutter = this.levelGroup.getObjectByName(GROUND_CLUTTER);
    if (clutter) clutter.visible = !this.lowDetail;

    // Everything in a level is fixed in place except the spinning beacon: freeze the rest so
    // the renderer stops recomputing some hundred transforms every frame.
    this.levelGroup.traverse((o) => {
      if (o === this.levelGroup || o === this.beaconMesh || o === this.beaconHalo) return;
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
  }

  private buildPlatformMesh(plat: RingPlatform, th: RingsWorldTheme): void {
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

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, l),
      new THREE.MeshStandardMaterial({
        color: deckHex,
        roughness: 0.45,
        metalness: 0.22,
      }),
    );
    deck.position.y = -h / 2;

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
    // Only the start pad stands on a column; the finish pad floats.
    if (isStart) {
      const colH = Math.max(2, plat.surfaceY - h - RING_GEOM.waterY);
      const colR = Math.min(w, l) * 0.34;
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(Math.min(w, l) * 0.22, colR, colH, 6),
        new THREE.MeshStandardMaterial({ color: th.padCol, roughness: 0.7, metalness: 0.1 }),
      );
      col.position.y = -h - colH / 2;
      this.occluders.push({ obj: col, x: plat.center[0], z: plat.center[2], minY: RING_GEOM.waterY, maxY: plat.surfaceY - h, radius: colR });
      g.add(col);
    }
    this.levelGroup.add(g);
  }

  private clearLevel(): void {
    while (this.levelGroup.children.length) {
      const child = this.levelGroup.children[0];
      this.levelGroup.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose(); // frees the per-instance buffers
        if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
          // Scenery models and their material are cached for the session (see rings-props.ts).
          if (!o.geometry.userData.shared) o.geometry.dispose();
          const m = o.material;
          for (const x of Array.isArray(m) ? m : [m]) if (!x.userData.shared) x.dispose();
        }
      });
    }
    this.ringBundles = [];
    this.occluders = [];
    this.beaconMesh = null;
    this.beaconHalo = null;
    this.guideLine = null;
    this.builtKey = '';
  }

  sync(
    sim: RingsSim,
    alpha: number,
    cameraMode: RingsCamera,
    timeSec: number,
    dtSec = 1 / 60,
  ): { playerPos: Vec3; playerQuat: Quat; camPos: Vec3; camLook: Vec3; fov: number } {
    const lvl = sim.currentLevel;
    this.loadLevel(lvl);
    const th = RINGS_THEMES[lvl.mapId];
    const dt = Math.min(0.05, Math.max(0.001, dtSec));

    const a = sim.phase === 'flying' ? Math.max(0, Math.min(1, alpha)) : 1;
    const px = sim.prev.pos[0] + (sim.state.pos[0] - sim.prev.pos[0]) * a;
    const py = sim.prev.pos[1] + (sim.state.pos[1] - sim.prev.pos[1]) * a;
    const pz = sim.prev.pos[2] + (sim.state.pos[2] - sim.prev.pos[2]) * a;
    const playerPos: Vec3 = [px, py, pz];
    const playerQuat = qSlerp(stateQuat(sim.prev.rot), stateQuat(sim.state.rot), a);

    this.floorGroup.position.set(Math.round(px / 25) * 25, 0, Math.round(pz / 25) * 25);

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

    // Update ring materials only on state changes + gentle emissive pulse on active ring
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.2);
    for (let i = 0; i < this.ringBundles.length; i++) {
      const b = this.ringBundles[i];
      const want: RingMeshBundle['visualState'] =
        i < sim.ringIndex ? 'passed' : i === sim.ringIndex ? 'active' : 'upcoming';
      if (b.visualState !== want) {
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
    }

    if (this.beaconMesh && this.beaconHalo) {
      this.beaconMesh.rotation.y = timeSec * 1.1;
      this.beaconMesh.rotation.x = timeSec * 0.6;
      this.beaconHalo.rotation.y = -timeSec * 0.9;
      this.beaconHalo.rotation.x = Math.PI * 0.35;
    }

    // Rocket League-style camera: always locked directly to the car (zero position lag),
    // only smoothing horizontal swivel / beacon aim direction so the car never drifts out of frame.
    const carVec = this.tmpCar.set(px, py, pz);
    const curRing = this.tmpCur.set(...sim.activeRing.center);
    const nextPos = sim.ringIndex + 1 < lvl.rings.length ? lvl.rings[sim.ringIndex + 1].center : lvl.beaconPos;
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
      this.beaconDir.subVectors(curRing, carVec);
      if (this.beaconDir.lengthSq() > 1e-4) this.beaconDir.normalize();
      else this.beaconDir.copy(this.heading);
      this.pitchBias = 0;
      this.camInit = true;
    } else {
      this.smoothAim.lerp(rawAim, 1 - Math.exp(-7 * dt));
    }

    if (cameraMode === 'beacon') {
      const dir = this.tmpDir.subVectors(this.smoothAim, carVec);
      if (dir.lengthSq() > 0.25) {
        dir.normalize();
        this.beaconDir.lerp(dir, 1 - Math.exp(-RL_CAM.beaconTurnRate * dt)).normalize();
      }
      this.camPos.set(
        carVec.x - this.beaconDir.x * RL_CAM.distance,
        Math.max(RING_GEOM.waterY + 2.8, carVec.y - this.beaconDir.y * RL_CAM.distance * 0.45 + RL_CAM.height),
        carVec.z - this.beaconDir.z * RL_CAM.distance,
      );
      this.camLook.set(
        carVec.x + this.beaconDir.x * 10,
        carVec.y + this.beaconDir.y * 10 + 1.8,
        carVec.z + this.beaconDir.z * 10,
      );
    } else {
      const hDir = this.tmpDir;
      let hasTargetHeading = false;
      if (sim.state.grounded) {
        const nLen = Math.hypot(nose[0], nose[2]);
        if (nLen > 1e-3) {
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

      const wantPitchBias = sim.state.grounded ? 0 : Math.max(-2.0, Math.min(2.2, vel[1] * 0.045));
      this.pitchBias += (wantPitchBias - this.pitchBias) * (1 - Math.exp(-RL_CAM.pitchBiasRate * dt));

      this.camPos.set(
        carVec.x - this.heading.x * RL_CAM.distance,
        Math.max(RING_GEOM.waterY + 2.8, carVec.y + RL_CAM.height - this.pitchBias * 0.55),
        carVec.z - this.heading.z * RL_CAM.distance,
      );
      this.camLook.set(
        carVec.x + this.heading.x * RL_CAM.lookForward,
        carVec.y + RL_CAM.lookHeight + this.pitchBias,
        carVec.z + this.heading.z * RL_CAM.lookForward,
      );
    }

    // Keep camera sightline 100% clear: hide any obstacle/pillar/column that clips the camera or sits between camera and car
    this.updateCameraSightline(this.camPos.x, this.camPos.y, this.camPos.z, px, py, pz);

    const fov = 60 + Math.min(10, spd * 0.11);
    return {
      playerPos,
      playerQuat,
      camPos: [this.camPos.x, this.camPos.y, this.camPos.z],
      camLook: [this.camLook.x, this.camLook.y, this.camLook.z],
      fov,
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
   * Take the world out of the scene and free what it owns on the GPU: the level in place, the
   * floor and the particles. Scenery models cached for the session (`userData.shared`, see
   * rings-props.ts) are left for the next world. Idempotent; the world must not be used afterwards.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearLevel();
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points)) return;
      if (!o.geometry.userData.shared) o.geometry.dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (!m.userData.shared) m.dispose();
    });
    this.floorGrid = null;
    this.root.clear();
    this.scene.remove(this.root);
  }
}
