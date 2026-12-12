import * as THREE from 'three';
import { RAD, qRotate, qSlerp, type Quat, type Vec3 } from '../../core/math.ts';
import { stateQuat } from '../../core/physics.ts';
import { PLATFORM_GEOM, RING_GEOM, type RingPlatform, type RingsCamera, type RingsLevel, type RingsSim } from '../../core/rings/index.ts';

const PALETTE = {
  sky: 0x0b1a2e,
  ocean: 0x0d2744,
  oceanGrid1: 0x2e6f9e,
  oceanGrid2: 0x133457,
  iceberg: 0x6ea8cf,
  spire: 0x8ad8ff,
  pad: 0x162b48,
  padRim: 0x4fe3ff,
  ringNext: 0x4fe3ff,
  ringNextGlow: 0x9ef4ff,
  ringCheckpoint: 0xffb238,
  ringUpcoming: 0x4b7ea8,
  ringPassed: 0x3ddc97,
  pillar: 0x2a577d,
  beacon: 0xffc857,
  guideLine: 0x6be8ff,
} as const;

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

/**
 * Dedicated Three.js renderer for the Ice Rings glacier world.
 *
 * Mounts its own root group inside `Scene3D.scene` and attaches a lightweight boost-flame
 * emitter onto the player car group so existing AXIS modes stay untouched.
 */
export class RingsWorld {
  readonly root = new THREE.Group();
  private levelGroup = new THREE.Group();
  private oceanGroup = new THREE.Group();

  private ringBundles: RingMeshBundle[] = [];
  private beaconMesh: THREE.Mesh | null = null;
  private beaconHalo: THREE.Mesh | null = null;
  private guideLine: THREE.Line | null = null;

  private builtLevelNum = -1;
  private active = false;

  // Smoothed camera state + reusable scratch vectors (zero per-frame GC allocations)
  private camPos = new THREE.Vector3(0, 26, -24);
  private camLook = new THREE.Vector3(0, 22, 20);
  private smoothAim = new THREE.Vector3(0, 26, 60);
  private camInit = false;
  private heading = new THREE.Vector3(0, 0, 1);
  private readonly tmpCar = new THREE.Vector3();
  private readonly tmpCur = new THREE.Vector3();
  private readonly tmpNext = new THREE.Vector3();
  private readonly tmpAim = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpDesPos = new THREE.Vector3();
  private readonly tmpDesLook = new THREE.Vector3();

  constructor(private scene: THREE.Scene, _playerGroup?: THREE.Group) {
    this.root.visible = false;
    this.buildOcean();
    this.root.add(this.oceanGroup, this.levelGroup);
    this.scene.add(this.root);
  }

  private buildOcean(): void {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(3600, 3600),
      new THREE.MeshStandardMaterial({
        color: PALETTE.ocean,
        roughness: 0.35,
        metalness: 0.25,
      }),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = RING_GEOM.waterY;

    const grid = new THREE.GridHelper(2400, 96, PALETTE.oceanGrid1, PALETTE.oceanGrid2);
    grid.position.y = RING_GEOM.waterY + 0.08;
    const gmat = grid.material as THREE.Material;
    gmat.transparent = true;
    gmat.opacity = 0.45;

    this.oceanGroup.add(plane, grid);
  }

  setActive(v: boolean): void {
    this.active = v;
    this.root.visible = v;
    if (!v) {
      this.camInit = false;
    }
  }

  isActive(): boolean {
    return this.active;
  }

  /** Rebuild 3D geometry for `level` (rings, launch pad, beacon, ice spires, icebergs). */
  loadLevel(level: RingsLevel): void {
    if (this.builtLevelNum === level.number) return;
    this.clearLevel();
    this.builtLevelNum = level.number;
    this.camInit = false;

    // 1. Drivable Start & Checkpoint Platforms (exact physical deck matching `BattleArena_Plane`)
    for (const plat of level.platforms) {
      this.buildPlatformMesh(plat);
    }

    // 2. Rings
    const zAxis = new THREE.Vector3(0, 0, 1);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: PALETTE.pillar,
      roughness: 0.6,
      metalness: 0.15,
      transparent: true,
      opacity: 0.6,
    });

    for (const r of level.rings) {
      const g = new THREE.Group();
      g.position.set(...r.center);
      const normal = new THREE.Vector3(...r.normal).normalize();
      g.quaternion.setFromUnitVectors(zAxis, normal);

      const tube = Math.max(0.55, r.radius * RING_GEOM.tubeRatio);
      // Keep outer torus opaque (no expensive full-screen transparent overdraw as the ring passes camera edges).
      const outerMat = new THREE.MeshStandardMaterial({
        color: r.isCheckpoint ? PALETTE.ringCheckpoint : PALETTE.ringUpcoming,
        emissive: r.isCheckpoint ? 0x553300 : 0x0b2942,
        emissiveIntensity: 0.65,
        roughness: 0.28,
        metalness: 0.22,
      });
      const outer = new THREE.Mesh(new THREE.TorusGeometry(r.radius, tube, 12, 40), outerMat);

      const innerMat = new THREE.MeshBasicMaterial({
        color: r.isCheckpoint ? PALETTE.ringCheckpoint : PALETTE.ringNextGlow,
      });
      const inner = new THREE.Mesh(new THREE.TorusGeometry(Math.max(1, r.radius - tube * 0.9), tube * 0.24, 6, 40), innerMat);

      g.add(outer, inner);
      this.levelGroup.add(g);

      // Vertical support pillar for lower rings (`ringr` homage)
      if (r.hasPillar) {
        const bottomY = r.center[1] - r.radius;
        if (bottomY > RING_GEOM.waterY + 1) {
          const h = bottomY - RING_GEOM.waterY;
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.75, h, 8), pillarMat);
          p.position.set(r.center[0], RING_GEOM.waterY + h / 2, r.center[2]);
          this.levelGroup.add(p);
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

    // 3. Smooth flight guide line connecting launch pad -> rings -> beacon
    const pts: THREE.Vector3[] = [
      new THREE.Vector3(level.startPlatform.center[0], level.startPlatform.surfaceY + 4, level.startPlatform.center[2] + level.startPlatform.halfLength * 0.7),
      ...level.rings.map((r) => new THREE.Vector3(...r.center)),
      new THREE.Vector3(...level.beaconPos),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const guideGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(level.rings.length * 10));
    const guideMat = new THREE.LineDashedMaterial({
      color: PALETTE.guideLine,
      dashSize: 3.5,
      gapSize: 3.5,
      transparent: true,
      opacity: 0.35,
    });
    this.guideLine = new THREE.Line(guideGeo, guideMat);
    this.guideLine.computeLineDistances();
    this.levelGroup.add(this.guideLine);

    // 4. Goal Beacon Orb (homage to Lethamyr's next-platform Ball-Cam ball)
    this.beaconMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(3.8, 1),
      new THREE.MeshStandardMaterial({
        color: PALETTE.beacon,
        emissive: PALETTE.beacon,
        emissiveIntensity: 0.85,
        roughness: 0.2,
      }),
    );
    this.beaconMesh.position.set(...level.beaconPos);

    this.beaconHalo = new THREE.Mesh(
      new THREE.TorusGeometry(6.4, 0.22, 8, 36),
      new THREE.MeshBasicMaterial({ color: PALETTE.beacon, transparent: true, opacity: 0.7 }),
    );
    this.beaconHalo.position.set(...level.beaconPos);
    this.levelGroup.add(this.beaconMesh, this.beaconHalo);

    // 5. Ice spire obstacles (tapered faceted cones)
    if (level.obstacles.length) {
      const spireMat = new THREE.MeshStandardMaterial({
        color: PALETTE.spire,
        emissive: 0x0e3854,
        emissiveIntensity: 0.35,
        roughness: 0.22,
        metalness: 0.15,
        flatShading: true,
      });
      for (const ob of level.obstacles) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(ob.baseRadius, ob.height, 6), spireMat);
        cone.position.set(ob.base[0], ob.base[1] + ob.height / 2, ob.base[2]);
        this.levelGroup.add(cone);
      }
    }

    // 6. Scenic icebergs via single InstancedMesh draw call
    if (level.icebergs.length) {
      const bergGeo = new THREE.ConeGeometry(1, 1, 5);
      const bergMat = new THREE.MeshStandardMaterial({
        color: PALETTE.iceberg,
        roughness: 0.55,
        metalness: 0.08,
        flatShading: true,
      });
      const inst = new THREE.InstancedMesh(bergGeo, bergMat, level.icebergs.length);
      const dummy = new THREE.Object3D();
      level.icebergs.forEach((b, i) => {
        dummy.position.set(b.pos[0], b.pos[1] + b.height * 0.42, b.pos[2]);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(b.radius, b.height, b.radius);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.levelGroup.add(inst);
    }
  }

  private buildPlatformMesh(plat: RingPlatform): void {
    const g = new THREE.Group();
    g.position.set(plat.center[0], plat.surfaceY, plat.center[2]);
    g.rotation.y = -plat.yawDeg * RAD;

    const w = plat.halfWidth * 2;
    const l = plat.halfLength * 2;
    const h = PLATFORM_GEOM.thickness;
    const isStart = plat.kind === 'start';
    const rimHex = isStart ? PALETTE.padRim : PALETTE.ringCheckpoint;

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, l),
      new THREE.MeshStandardMaterial({
        color: isStart ? PALETTE.pad : 0x1e2b42,
        roughness: 0.42,
        metalness: 0.28,
      }),
    );
    deck.position.y = -h / 2;

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.15, h + 0.06, l + 0.15)),
      new THREE.LineBasicMaterial({ color: rimHex }),
    );
    edges.position.y = -h / 2;

    // Subtle deck grid lines so driving speed and steering feel immediately readable
    const grid = new THREE.GridHelper(Math.max(w, l), 10, rimHex, 0x243b5c);
    grid.scale.set(w / Math.max(w, l), 1, l / Math.max(w, l));
    grid.position.y = 0.05;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.45;

    // Takeoff lip stripe on the front edge of the start platform
    if (isStart) {
      const lip = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.72, 0.12, 1.8),
        new THREE.MeshBasicMaterial({ color: PALETTE.padRim, transparent: true, opacity: 0.85 }),
      );
      lip.position.set(0, 0.06, plat.halfLength - 2.4);
      g.add(lip);
    }

    // Support column down into the glacier ocean
    const colH = Math.max(2, plat.surfaceY - h - RING_GEOM.waterY);
    const col = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.min(w, l) * 0.22, Math.min(w, l) * 0.34, colH, 6),
      new THREE.MeshStandardMaterial({ color: 0x152c47, roughness: 0.7, metalness: 0.1 }),
    );
    col.position.y = -h - colH / 2;

    g.add(deck, edges, grid, col);
    this.levelGroup.add(g);
  }

  private clearLevel(): void {
    while (this.levelGroup.children.length) {
      const child = this.levelGroup.children[0];
      this.levelGroup.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
          o.geometry.dispose();
          const m = o.material;
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m.dispose();
        }
      });
    }
    this.ringBundles = [];
    this.beaconMesh = null;
    this.beaconHalo = null;
    this.guideLine = null;
    this.builtLevelNum = -1;
  }

  /**
   * Synchronize ring highlights, boost flame, ocean centering, and compute the interpolated
   * player pose + camera frame for this render tick.
   */
  sync(
    sim: RingsSim,
    alpha: number,
    cameraMode: RingsCamera,
    timeSec: number,
    dtSec = 1 / 60,
  ): { playerPos: Vec3; playerQuat: Quat; camPos: Vec3; camLook: Vec3; fov: number } {
    this.loadLevel(sim.currentLevel);
    const dt = Math.min(0.05, Math.max(0.001, dtSec));

    // Interpolate player position & rotation cleanly between ticks
    const a = sim.phase === 'flying' ? Math.max(0, Math.min(1, alpha)) : 1;
    const px = sim.prev.pos[0] + (sim.state.pos[0] - sim.prev.pos[0]) * a;
    const py = sim.prev.pos[1] + (sim.state.pos[1] - sim.prev.pos[1]) * a;
    const pz = sim.prev.pos[2] + (sim.state.pos[2] - sim.prev.pos[2]) * a;
    const playerPos: Vec3 = [px, py, pz];
    const playerQuat = qSlerp(stateQuat(sim.prev.rot), stateQuat(sim.state.rot), a);

    // Keep the ocean grid centered near the player so it feels infinite
    this.oceanGroup.position.set(Math.round(px / 25) * 25, 0, Math.round(pz / 25) * 25);

    // Update ring visuals only on state transitions + gentle emissive pulse on the active ring (no scale snap / overdraw)
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.2);
    for (let i = 0; i < this.ringBundles.length; i++) {
      const b = this.ringBundles[i];
      const want: RingMeshBundle['visualState'] =
        i < sim.ringIndex ? 'passed' : i === sim.ringIndex ? 'active' : 'upcoming';
      if (b.visualState !== want) {
        b.visualState = want;
        if (want === 'passed') {
          b.outerMat.color.setHex(PALETTE.ringPassed);
          b.outerMat.emissive.setHex(0x0b3b24);
          b.outerMat.emissiveIntensity = 0.35;
          b.innerMat.color.setHex(PALETTE.ringPassed);
        } else if (want === 'active') {
          const col = b.isCheckpoint ? PALETTE.ringCheckpoint : PALETTE.ringNext;
          b.outerMat.color.setHex(col);
          b.outerMat.emissive.setHex(col);
          b.innerMat.color.setHex(b.isCheckpoint ? 0xffe49e : PALETTE.ringNextGlow);
        } else {
          b.outerMat.color.setHex(b.isCheckpoint ? PALETTE.ringCheckpoint : PALETTE.ringUpcoming);
          b.outerMat.emissive.setHex(b.isCheckpoint ? 0x3b2600 : 0x091d33);
          b.outerMat.emissiveIntensity = 0.35;
          b.innerMat.color.setHex(b.isCheckpoint ? PALETTE.ringCheckpoint : PALETTE.ringNext);
        }
      }
      if (want === 'active') {
        b.outerMat.emissiveIntensity = 0.55 + pulse * 0.4;
      }
    }

    // Animate goal beacon orb
    if (this.beaconMesh && this.beaconHalo) {
      this.beaconMesh.rotation.y = timeSec * 1.1;
      this.beaconMesh.rotation.x = timeSec * 0.6;
      this.beaconHalo.rotation.y = -timeSec * 0.9;
      this.beaconHalo.rotation.x = Math.PI * 0.35;
    }

    // Compute camera position & target with smooth pre-blending past the active ring so passing a ring never hesitates
    const lvl = sim.currentLevel;
    const carVec = this.tmpCar.set(px, py, pz);
    const curRing = this.tmpCur.set(...sim.activeRing.center);
    const nextPos = sim.ringIndex + 1 < lvl.rings.length ? lvl.rings[sim.ringIndex + 1].center : lvl.beaconPos;
    const nextRing = this.tmpNext.set(...nextPos);

    // As the car gets within 28 units of the active ring, smoothly shift camera aim ahead to the next ring!
    const distToCur = carVec.distanceTo(curRing);
    const lookAheadBlend = Math.max(0, Math.min(1, (28 - distToCur) / 22));
    const rawAim = this.tmpAim.lerpVectors(curRing, nextRing, lookAheadBlend * lookAheadBlend);
    const aimAlpha = this.camInit ? 1 - Math.exp(-7 * dt) : 1;
    this.smoothAim.lerp(rawAim, aimAlpha);

    const nose = qRotate(playerQuat, [0, 0, 1]);
    const vel = sim.state.vel;
    const spd = Math.hypot(vel[0], vel[1], vel[2]);

    const desiredPos = this.tmpDesPos;
    const desiredLook = this.tmpDesLook;

    if (cameraMode === 'beacon') {
      // Ball-Cam style: camera tracks the smoothly pre-blended target so crossing a ring plane never snaps or stalls
      const dir = this.tmpDir.subVectors(this.smoothAim, carVec);
      const dist = dir.length();
      if (dist > 0.5) dir.divideScalar(dist);
      else dir.set(nose[0], nose[1], nose[2]).normalize();
      desiredPos.copy(carVec).addScaledVector(dir, -17.5);
      desiredPos.y = Math.max(RING_GEOM.waterY + 3.5, desiredPos.y + 5.2);
      desiredLook.copy(carVec).addScaledVector(dir, 18);
    } else {
      // Rocket League follow cam: locked smoothly behind heading/velocity, never pulled backward by a ring being passed
      const hDir = this.tmpDir;
      if (sim.state.grounded) {
        hDir.set(nose[0], 0, nose[2]);
      } else if (spd > 8) {
        hDir.set(vel[0], vel[1] * 0.2, vel[2]);
      } else {
        hDir.subVectors(this.smoothAim, carVec).setY(0);
      }
      if (hDir.lengthSq() > 0.001) {
        hDir.normalize();
        const hAlpha = this.camInit ? 1 - Math.exp(-6.5 * dt) : 1;
        this.heading.lerp(hDir, hAlpha).normalize();
      }
      desiredPos.copy(carVec).addScaledVector(this.heading, -18.5);
      desiredPos.y = Math.max(RING_GEOM.waterY + 3.5, carVec.y + 5.8);
      // Look smoothly forward along heading (zero backward pull when close to a ring!)
      desiredLook.copy(carVec).addScaledVector(this.heading, 20);
      // Subtle lateral preview toward the far-ahead target only when it is comfortably ahead
      const aimDist = carVec.distanceTo(this.smoothAim);
      if (aimDist > 22) {
        desiredLook.lerp(this.smoothAim, sim.state.grounded ? 0.1 : 0.14);
      }
    }

    if (!this.camInit) {
      this.camPos.copy(desiredPos);
      this.camLook.copy(desiredLook);
      this.camInit = true;
    } else {
      // Frame-rate independent tight follow damping (no rubber-band hesitation)
      this.camPos.lerp(desiredPos, 1 - Math.exp(-14 * dt));
      this.camLook.lerp(desiredLook, 1 - Math.exp(-16 * dt));
    }

    const fov = 56 + Math.min(12, spd * 0.12);
    return {
      playerPos,
      playerQuat,
      camPos: [this.camPos.x, this.camPos.y, this.camPos.z],
      camLook: [this.camLook.x, this.camLook.y, this.camLook.z],
      fov,
    };
  }

  /** Glacier sky/fog palette used by Scene3D while Rings mode is active. */
  static readonly THEME = { bg: PALETTE.sky, fogNear: 95, fogFar: 520 };
}
