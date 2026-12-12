import * as THREE from 'three';
import { RING_GEOM, type IceObstacle, type RingsMapId, type WorldProp } from '../../core/rings/index.ts';

export interface RingsWorldTheme {
  id: RingsMapId;
  sky: number;
  fogNear: number;
  fogFar: number;
  floorColor: number;
  floorEmissive: number;
  floorRoughness: number;
  gridMain: number;
  gridSub: number;
  padStart: number;
  padEnd: number;
  padRimStart: number;
  padRimEnd: number;
  padCol: number;
  ringNext: number;
  ringNextGlow: number;
  ringCheckpoint: number;
  ringUpcoming: number;
  ringUpcomingEmissive: number;
  ringPassed: number;
  ringPassedEmissive: number;
  pillar: number;
  beacon: number;
  guideLine: number;
  particleColor: number;
  particleRise: number;
}

export const RINGS_THEMES: Record<RingsMapId, RingsWorldTheme> = {
  beach: {
    id: 'beach',
    sky: 0x165578,
    fogNear: 115,
    fogFar: 600,
    floorColor: 0x0c667d,
    floorEmissive: 0x03222b,
    floorRoughness: 0.28,
    gridMain: 0x52e5d5,
    gridSub: 0x0d5066,
    padStart: 0x7d6042,
    padEnd: 0x8f6b43,
    padRimStart: 0x2ee6c5,
    padRimEnd: 0xffc857,
    padCol: 0x5c4835,
    ringNext: 0x2ee6c5,
    ringNextGlow: 0xa6fff0,
    ringCheckpoint: 0xffb74d,
    ringUpcoming: 0x3582a1,
    ringUpcomingEmissive: 0x0a2e3d,
    ringPassed: 0x4be39a,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x7c654b,
    beacon: 0xffd166,
    guideLine: 0x8cf7e6,
    particleColor: 0xd9fff8,
    particleRise: 2.2,
  },
  ice: {
    id: 'ice',
    sky: 0x0b1a2e,
    fogNear: 95,
    fogFar: 520,
    floorColor: 0x0d2744,
    floorEmissive: 0x020c18,
    floorRoughness: 0.35,
    gridMain: 0x2e6f9e,
    gridSub: 0x133457,
    padStart: 0x162b48,
    padEnd: 0x1e2b42,
    padRimStart: 0x4fe3ff,
    padRimEnd: 0xffb238,
    padCol: 0x152c47,
    ringNext: 0x4fe3ff,
    ringNextGlow: 0x9ef4ff,
    ringCheckpoint: 0xffb238,
    ringUpcoming: 0x4b7ea8,
    ringUpcomingEmissive: 0x091d33,
    ringPassed: 0x3ddc97,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x2a577d,
    beacon: 0xffc857,
    guideLine: 0x6be8ff,
    particleColor: 0xcceeff,
    particleRise: -3.5,
  },
  forest: {
    id: 'forest',
    sky: 0x0d2219,
    fogNear: 85,
    fogFar: 480,
    floorColor: 0x112b1b,
    floorEmissive: 0x04120a,
    floorRoughness: 0.78,
    gridMain: 0x347849,
    gridSub: 0x163622,
    padStart: 0x3b2c1e,
    padEnd: 0x423322,
    padRimStart: 0x56e37a,
    padRimEnd: 0xffcc4d,
    padCol: 0x2e2116,
    ringNext: 0x56e37a,
    ringNextGlow: 0xb8ffca,
    ringCheckpoint: 0xffc857,
    ringUpcoming: 0x3a6e52,
    ringUpcomingEmissive: 0x0a2417,
    ringPassed: 0x8ef5a8,
    ringPassedEmissive: 0x123d21,
    pillar: 0x523925,
    beacon: 0xffe066,
    guideLine: 0x88f7a6,
    particleColor: 0xc8ff70,
    particleRise: 1.8,
  },
  fire: {
    id: 'fire',
    sky: 0x1c0a0a,
    fogNear: 85,
    fogFar: 480,
    floorColor: 0x3d0f06,
    floorEmissive: 0x4d1404,
    floorRoughness: 0.45,
    gridMain: 0xff6229,
    gridSub: 0x2b0a06,
    padStart: 0x21191d,
    padEnd: 0x2c1b1d,
    padRimStart: 0xff6b35,
    padRimEnd: 0xffd54f,
    padCol: 0x1c1215,
    ringNext: 0xff6b35,
    ringNextGlow: 0xffcc88,
    ringCheckpoint: 0xffd54f,
    ringUpcoming: 0x8a3b2c,
    ringUpcomingEmissive: 0x330d05,
    ringPassed: 0x3ddc97,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x3a2426,
    beacon: 0xffe082,
    guideLine: 0xff9a5c,
    particleColor: 0xff8a33,
    particleRise: 7.5,
  },
};

/**
 * Populates lightweight instanced scenery for each world (2-4 draw calls total per level)
 * so every biome looks rich while staying locked at 60-120 FPS in the browser.
 */
export function buildWorldScenery(mapId: RingsMapId, props: readonly WorldProp[], target: THREE.Group): void {
  if (!props.length) return;
  const dummy = new THREE.Object3D();

  if (mapId === 'beach') {
    // 1. Sandy atoll islands + coastal rock stacks
    const islandProps = props.filter((p) => p.variant < 0.72);
    const rockProps = props.filter((p) => p.variant >= 0.72);

    if (islandProps.length) {
      const sandGeo = new THREE.CylinderGeometry(0.65, 1.0, 1, 7);
      const sandMat = new THREE.MeshStandardMaterial({ color: 0xdec082, roughness: 0.85, flatShading: true });
      const sandInst = new THREE.InstancedMesh(sandGeo, sandMat, islandProps.length);

      const trunkGeo = new THREE.CylinderGeometry(0.45, 0.9, 1, 6);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5436, roughness: 0.9, flatShading: true });
      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, islandProps.length);

      const crownGeo = new THREE.ConeGeometry(1, 0.55, 7);
      const crownMat = new THREE.MeshStandardMaterial({ color: 0x2ea85a, roughness: 0.65, flatShading: true });
      const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, islandProps.length);

      islandProps.forEach((p, i) => {
        const duneH = 4 + (p.variant * 8);
        dummy.position.set(p.pos[0], RING_GEOM.waterY + duneH * 0.35, p.pos[2]);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(p.radius * 0.95, duneH, p.radius * 0.95);
        dummy.updateMatrix();
        sandInst.setMatrixAt(i, dummy.matrix);

        // Palm tree anchored slightly off center on the island
        const treeH = 14 + p.height * 0.25;
        const lean = 0.14;
        dummy.position.set(p.pos[0] + Math.cos(p.yaw) * p.radius * 0.2, RING_GEOM.waterY + duneH * 0.7 + treeH * 0.5, p.pos[2] + Math.sin(p.yaw) * p.radius * 0.2);
        dummy.rotation.set(lean * Math.sin(p.yaw), p.yaw, lean * Math.cos(p.yaw));
        dummy.scale.set(1.2, treeH, 1.2);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(
          p.pos[0] + Math.cos(p.yaw) * (p.radius * 0.2 + treeH * lean),
          RING_GEOM.waterY + duneH * 0.7 + treeH + 1.2,
          p.pos[2] + Math.sin(p.yaw) * (p.radius * 0.2 + treeH * lean),
        );
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(7.5 + p.variant * 4, 8, 7.5 + p.variant * 4);
        dummy.updateMatrix();
        crownInst.setMatrixAt(i, dummy.matrix);
      });
      sandInst.instanceMatrix.needsUpdate = true;
      trunkInst.instanceMatrix.needsUpdate = true;
      crownInst.instanceMatrix.needsUpdate = true;
      target.add(sandInst, trunkInst, crownInst);
    }

    if (rockProps.length) {
      const rockGeo = new THREE.ConeGeometry(1, 1, 6);
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f7c82, roughness: 0.8, flatShading: true });
      const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockProps.length);
      rockProps.forEach((p, i) => {
        dummy.position.set(p.pos[0], RING_GEOM.waterY + p.height * 0.35, p.pos[2]);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(p.radius * 0.75, p.height * 0.75, p.radius * 0.75);
        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
      });
      rockInst.instanceMatrix.needsUpdate = true;
      target.add(rockInst);
    }
    return;
  }

  if (mapId === 'forest') {
    const treeProps = props.filter((p) => p.variant < 0.78);
    const boulderProps = props.filter((p) => p.variant >= 0.78);

    if (treeProps.length) {
      const trunkGeo = new THREE.CylinderGeometry(0.45, 0.85, 1, 6);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x573923, roughness: 0.9, flatShading: true });
      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeProps.length);

      const lowerGeo = new THREE.ConeGeometry(1, 1, 6);
      const lowerMat = new THREE.MeshStandardMaterial({ color: 0x1b5731, roughness: 0.75, flatShading: true });
      const lowerInst = new THREE.InstancedMesh(lowerGeo, lowerMat, treeProps.length);

      const upperGeo = new THREE.ConeGeometry(0.8, 1, 6);
      const upperMat = new THREE.MeshStandardMaterial({ color: 0x2c7846, roughness: 0.7, flatShading: true });
      const upperInst = new THREE.InstancedMesh(upperGeo, upperMat, treeProps.length);

      treeProps.forEach((p, i) => {
        const trunkH = p.height * 0.45;
        const canopyW = p.radius * 0.55;
        const canopyH = p.height * 0.55;

        dummy.position.set(p.pos[0], RING_GEOM.waterY + trunkH * 0.5, p.pos[2]);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(canopyW * 0.25, trunkH, canopyW * 0.25);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.pos[0], RING_GEOM.waterY + trunkH + canopyH * 0.35, p.pos[2]);
        dummy.scale.set(canopyW, canopyH * 0.75, canopyW);
        dummy.updateMatrix();
        lowerInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.pos[0], RING_GEOM.waterY + trunkH + canopyH * 0.82, p.pos[2]);
        dummy.scale.set(canopyW * 0.85, canopyH * 0.65, canopyW * 0.85);
        dummy.updateMatrix();
        upperInst.setMatrixAt(i, dummy.matrix);
      });
      trunkInst.instanceMatrix.needsUpdate = true;
      lowerInst.instanceMatrix.needsUpdate = true;
      upperInst.instanceMatrix.needsUpdate = true;
      target.add(trunkInst, lowerInst, upperInst);
    }

    if (boulderProps.length) {
      const bGeo = new THREE.DodecahedronGeometry(1, 0);
      const bMat = new THREE.MeshStandardMaterial({ color: 0x4b5c50, roughness: 0.88, flatShading: true });
      const bInst = new THREE.InstancedMesh(bGeo, bMat, boulderProps.length);
      boulderProps.forEach((p, i) => {
        const r = p.radius * 0.52;
        dummy.position.set(p.pos[0], RING_GEOM.waterY + r * 0.55, p.pos[2]);
        dummy.rotation.set(p.variant * 1.4, p.yaw, 0);
        dummy.scale.set(r, r * 0.75, r);
        dummy.updateMatrix();
        bInst.setMatrixAt(i, dummy.matrix);
      });
      bInst.instanceMatrix.needsUpdate = true;
      target.add(bInst);
    }
    return;
  }

  if (mapId === 'fire') {
    // Jagged volcanic peaks with glowing lava crater rims
    const peakGeo = new THREE.CylinderGeometry(0.24, 1.0, 1, 6);
    const peakMat = new THREE.MeshStandardMaterial({
      color: 0x291a1d,
      emissive: 0x260804,
      emissiveIntensity: 0.45,
      roughness: 0.75,
      flatShading: true,
    });
    const peakInst = new THREE.InstancedMesh(peakGeo, peakMat, props.length);

    const craterGeo = new THREE.CylinderGeometry(0.22, 0.25, 0.08, 6);
    const craterMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
    const craterInst = new THREE.InstancedMesh(craterGeo, craterMat, props.length);

    props.forEach((p, i) => {
      const h = p.height * 1.1;
      dummy.position.set(p.pos[0], RING_GEOM.waterY + h * 0.46, p.pos[2]);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(p.radius, h, p.radius);
      dummy.updateMatrix();
      peakInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.pos[0], RING_GEOM.waterY + h * 0.96, p.pos[2]);
      dummy.scale.set(p.radius * 0.96, 12, p.radius * 0.96);
      dummy.updateMatrix();
      craterInst.setMatrixAt(i, dummy.matrix);
    });
    peakInst.instanceMatrix.needsUpdate = true;
    craterInst.instanceMatrix.needsUpdate = true;
    target.add(peakInst, craterInst);
    return;
  }

  // Default: Ice — faceted glacial icebergs
  const bergGeo = new THREE.ConeGeometry(1, 1, 5);
  const bergMat = new THREE.MeshStandardMaterial({
    color: 0x6ea8cf,
    roughness: 0.55,
    metalness: 0.08,
    flatShading: true,
  });
  const inst = new THREE.InstancedMesh(bergGeo, bergMat, props.length);
  props.forEach((b, i) => {
    dummy.position.set(b.pos[0], b.pos[1] + b.height * 0.42, b.pos[2]);
    dummy.rotation.set(0, b.yaw, 0);
    dummy.scale.set(b.radius, b.height, b.radius);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  });
  inst.instanceMatrix.needsUpdate = true;
  target.add(inst);
}

export interface CameraOccluder {
  obj: THREE.Object3D;
  x: number;
  z: number;
  minY: number;
  maxY: number;
  radius: number;
}

/** Builds themed hazard pillars (sea rocks, ice spires, giant redwood trunks, or obsidian magma spikes). */
export function buildWorldObstacles(
  mapId: RingsMapId,
  obstacles: readonly IceObstacle[],
  target: THREE.Group,
  occluders: CameraOccluder[],
): void {
  if (!obstacles.length) return;

  if (mapId === 'forest') {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3b22, roughness: 0.88, flatShading: true });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x25693c, roughness: 0.72, flatShading: true });
    for (const ob of obstacles) {
      const grp = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(ob.baseRadius * 0.55, ob.baseRadius, ob.height, 7), trunkMat);
      trunk.position.set(ob.base[0], ob.base[1] + ob.height / 2, ob.base[2]);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(ob.baseRadius * 1.45, ob.baseRadius * 2.4, 6), leafMat);
      cap.position.set(ob.base[0], ob.base[1] + ob.height + ob.baseRadius * 0.9, ob.base[2]);
      grp.add(trunk, cap);
      target.add(grp);
      occluders.push({
        obj: grp,
        x: ob.base[0],
        z: ob.base[2],
        minY: ob.base[1],
        maxY: ob.base[1] + ob.height + ob.baseRadius * 2.1,
        radius: ob.baseRadius * 1.5,
      });
    }
    return;
  }

  const style =
    mapId === 'beach'
      ? { color: 0x7a7669, emissive: 0x1a1814, intensity: 0.15 }
      : mapId === 'fire'
        ? { color: 0x26171a, emissive: 0x8a2208, intensity: 0.65 }
        : { color: 0x8ad8ff, emissive: 0x0e3854, intensity: 0.35 };

  const mat = new THREE.MeshStandardMaterial({
    color: style.color,
    emissive: style.emissive,
    emissiveIntensity: style.intensity,
    roughness: 0.35,
    metalness: mapId === 'fire' ? 0.25 : 0.12,
    flatShading: true,
  });
  for (const ob of obstacles) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(ob.baseRadius, ob.height, 6), mat);
    cone.position.set(ob.base[0], ob.base[1] + ob.height / 2, ob.base[2]);
    target.add(cone);
    occluders.push({
      obj: cone,
      x: ob.base[0],
      z: ob.base[2],
      minY: ob.base[1],
      maxY: ob.base[1] + ob.height,
      radius: ob.baseRadius,
    });
  }
}
