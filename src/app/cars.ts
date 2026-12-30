/**
 * Original procedural mid-poly car models. Both share pivot, scale and axes:
 * nose = +Z, roof = +Y, pivot at the visual centre. (In Three's right-handed
 * frame the car's own right-hand side is therefore -X.)
 * Run `npm run cars` to bake them to public/models/*.glb.
 */
import * as THREE from 'three';
import {
  addBoostThruster,
  addMesh,
  addWheelSet,
  airfoilWing,
  beveledBox,
  createCarMaterials,
  finalizeGeometry,
  mergeParts,
  sculptedProfile,
  strutBetween,
  type CarPalette,
  type DeformFn,
} from './car-geometry.ts';

export type CarKind = 'rally' | 'box';
export const CAR_KINDS: CarKind[] = ['rally', 'box'];

const PALETTES: Record<CarKind, CarPalette> = {
  rally: {
    body: 0xe8622c,
    bodyDark: 0xb94518,
    trim: 0x1b1f2e,
    accent: 0xf4f1e6,
    lightFront: 0xfff6d8,
    lightFrontEmissive: 0xfff0c0,
    boost: 0xff8b2e,
  },
  box: {
    body: 0x3566e0,
    bodyDark: 0x2449a8,
    trim: 0x171b29,
    accent: 0xffd23f,
    lightFront: 0xe9fbff,
    lightFrontEmissive: 0xcdf6ff,
    boost: 0x42d4ff,
  },
};

const PIVOT_OFFSET_Y: Record<CarKind, number> = {
  rally: -0.1,
  box: -0.18,
};

/** Clamp helper for smooth sculpting ramps. */
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smoothstep = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

// ---------------------------------------------------------------------------
// Rally — Octane-inspired open-wheel RC buggy: pointed nose, exposed front
// suspension & coilovers, high fastback cabin, exposed engine, big rear wheels,
// giant twin boost thrusters & tall aggressive rear wing.
// ---------------------------------------------------------------------------

function buildRally(): THREE.Group {
  const m = createCarMaterials(PALETTES.rally);
  const g = new THREE.Group();
  g.name = 'car_rally';

  const BOTTOM_Y = -0.83;
  const FRONT_R = 0.435;
  const REAR_R = 0.515;
  // Classic staggered RC buggy stance: agile exposed fronts, wide beefy rears.
  const FRONT_AXLE = { z: 1.32, x: 0.96, y: BOTTOM_Y + FRONT_R, radius: FRONT_R, width: 0.35 };
  const REAR_AXLE = { z: -1.26, x: 1.0, y: BOTTOM_Y + REAR_R, radius: REAR_R, width: 0.47 };

  // 1. Narrow pointed buggy monocoque nose & central tub (pinches sharply toward +Z)
  const tubDeform: DeformFn = (x, y, z) => {
    const noseT = smoothstep((z - 0.35) / 1.85);
    const tailT = smoothstep((-z - 1.15) / 0.85);
    const upperT = smoothstep((y + 0.1) / 0.48);
    // Strong plan-view wedge: wide muscular rear tub narrowing into a pointed buggy nose cone
    const xScale = (1 - 0.52 * noseT) * (1 - 0.14 * tailT) * (1 - 0.08 * upperT);
    const nx = x * xScale;
    const crown = y > -0.08 ? 0.032 * Math.max(0, 1 - (nx / 0.58) ** 2) * upperT : 0;
    return [nx, y + crown, z];
  };

  addMesh(
    g,
    'body',
    sculptedProfile(
      [
        [-1.88, -0.34, 0.06],
        [1.56, -0.36, 0.08],
        [2.16, -0.24, 0.06],
        [2.12, -0.07, 0.05],
        [1.15, 0.14, 0.1],
        [0.45, 0.24, 0.08],
        [-1.25, 0.28, 0.1],
        [-1.92, 0.18, 0.06],
      ],
      1.18,
      { bevel: 0.05, bevelSegments: 3, steps: 4, curveSegments: 10, deform: tubDeform },
    ),
    m.body,
  );

  // Sculpted angular nose hood ridge / cowl spine tapering to the front bumper
  addMesh(
    g,
    'detail_hood_dome',
    sculptedProfile(
      [
        [0.58, 0.21, 0.03],
        [1.92, -0.08, 0.03],
        [1.84, -0.02, 0.03],
        [0.72, 0.27, 0.05],
      ],
      0.52,
      {
        bevel: 0.024,
        bevelSegments: 2,
        steps: 2,
        curveSegments: 4,
        deform: (x, y, z) => {
          const t = smoothstep((z - 0.58) / 1.35);
          return [x * (1 - 0.52 * t), y, z];
        },
      },
    ),
    m.bodyDark,
  );

  // 2. High-peaked compact fastback buggy cabin & wrap-around tinted visor glass
  const cabinDeform: DeformFn = (x, y, z) => {
    const ty = smoothstep((y - 0.18) / 0.58);
    const frontT = smoothstep((z - 0.22) / 0.68);
    const rearT = smoothstep((-z - 0.55) / 0.78);
    const nx = x * (1 - 0.28 * ty) * (1 - 0.16 * frontT) * (1 - 0.16 * rearT);
    const crown = y > 0.44 ? 0.03 * Math.max(0, 1 - (nx / 0.48) ** 2) * smoothstep((y - 0.44) / 0.3) : 0;
    return [nx, y + crown, z];
  };

  addMesh(
    g,
    'cabin',
    sculptedProfile(
      [
        [0.82, 0.16, 0.05],
        [0.16, 0.71, 0.12],
        [-0.48, 0.72, 0.12],
        [-1.32, 0.24, 0.06],
      ],
      1.04,
      { bevel: 0.045, bevelSegments: 3, steps: 4, curveSegments: 10, deform: cabinDeform },
    ),
    m.body,
  );

  // Side cockpit visor windows
  addMesh(
    g,
    'glass',
    sculptedProfile(
      [
        [0.7, 0.24, 0.04],
        [0.18, 0.64, 0.07],
        [-0.44, 0.65, 0.07],
        [-1.02, 0.32, 0.04],
      ],
      1.075,
      { bevel: 0.016, bevelSegments: 2, steps: 4, curveSegments: 10, deform: cabinDeform },
    ),
    m.glass,
  );

  // Flush raked front windshield proud of cabin slope, framed by A-pillars
  addMesh(
    g,
    'glass',
    sculptedProfile(
      [
        [0.77, 0.23, 0.02],
        [0.82, 0.25, 0.02],
        [0.24, 0.69, 0.03],
        [0.18, 0.66, 0.02],
      ],
      0.8,
      { bevel: 0.012, bevelSegments: 2, steps: 4, curveSegments: 6, deform: cabinDeform },
    ),
    m.glass,
  );

  // Flush fastback rear louvers / hatch glass proud of rear slope
  addMesh(
    g,
    'glass',
    sculptedProfile(
      [
        [-0.6, 0.68, 0.03],
        [-0.54, 0.64, 0.02],
        [-1.24, 0.29, 0.02],
        [-1.31, 0.32, 0.02],
      ],
      0.72,
      { bevel: 0.012, bevelSegments: 2, steps: 4, curveSegments: 6, deform: cabinDeform },
    ),
    m.glass,
  );

  // Compact buggy roof scoop & exposed tubular side roll-cage rails
  addMesh(
    g,
    'roof_scoop',
    sculptedProfile(
      [
        [0.02, 0.72, 0.02],
        [-0.06, 0.81, 0.03],
        [-0.52, 0.77, 0.04],
        [-0.56, 0.68, 0.02],
      ],
      0.22,
      { bevel: 0.016, bevelSegments: 2, steps: 1 },
    ),
    m.trim,
  );
  addMesh(g, 'detail_scoop_mouth', beveledBox(0.15, 0.055, 0.045, 0.008), m.chassis, [0, 0.765, 0.0]);

  const cageParts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1] as const) {
    // Tubular roll-cage rails framing the windshield and fastback roofline
    cageParts.push(
      strutBetween([sx * 0.45, 0.23, 0.78], [sx * 0.36, 0.71, 0.16], 0.026, 8),
      strutBetween([sx * 0.36, 0.71, 0.16], [sx * 0.35, 0.72, -0.46], 0.026, 8),
      strutBetween([sx * 0.35, 0.72, -0.46], [sx * 0.44, 0.3, -1.24], 0.026, 8),
    );
  }
  addMesh(g, 'detail_rollcage', mergeParts(cageParts), m.trim);

  // 3. Flared angular Octane sidepods (swept wedge flaring back toward the big rear tyres)
  for (const sx of [-1, 1] as const) {
    const podGeo = sculptedProfile(
      [
        [-0.68, -0.34, 0.04],
        [0.78, -0.35, 0.05],
        [0.64, 0.02, 0.06],
        [-0.56, 0.16, 0.07],
      ],
      0.42,
      {
        bevel: 0.034,
        bevelSegments: 2,
        steps: 2,
        curveSegments: 6,
        deform: (x, y, z) => {
          // Flare outward toward the rear, tucked tightly at the front behind the open front wheels
          const frontTuck = smoothstep((z + 0.1) / 0.9);
          const outward = sx * x > 0 ? 1 - 0.36 * frontTuck : 1;
          return [x * outward, y, z];
        },
      },
    );
    addMesh(g, 'pod', podGeo, m.body, [sx * 0.64, 0, 0]);

    // Recessed forward sidepod intake scoop & dark lower rocker skirt
    addMesh(g, 'detail_pod_intake', beveledBox(0.24, 0.2, 0.07, 0.01), m.chassis, [sx * 0.66, -0.16, 0.72], [-0.42, sx * 0.14, 0]);
    addMesh(g, 'detail_skirt', beveledBox(0.16, 0.065, 1.44, 0.012), m.trim, [sx * 0.76, -0.36, 0.04]);

    // Bold angled side accent flash (classic Octane livery cue along the sidepod)
    addMesh(g, 'detail_side_accent', beveledBox(0.03, 0.075, 0.86, 0.008), m.accent, [sx * 0.84, -0.1, -0.08], [0.14, sx * -0.09, 0]);

    // Muscular rear shoulder haunch / partial cowl ahead of & tucked inside the huge rear tyres
    const rearCowl = sculptedProfile(
      [
        [-1.82, -0.12, 0.05],
        [-0.62, -0.1, 0.05],
        [-0.78, 0.32, 0.07],
        [-1.66, 0.28, 0.06],
      ],
      0.24,
      { bevel: 0.028, bevelSegments: 2, steps: 1, curveSegments: 6 },
    );
    addMesh(g, 'fender', rearCowl, m.bodyDark, [sx * 0.64, 0, 0]);
  }

  // 4. True open-wheel front & rear exposed double-wishbone suspension + prominent RC shock towers
  const wishboneParts: THREE.BufferGeometry[] = [];
  const coilBodyParts: THREE.BufferGeometry[] = [];
  const coilSpringParts: THREE.BufferGeometry[] = [];

  for (const [axle, isFront] of [
    [FRONT_AXLE, true],
    [REAR_AXLE, false],
  ] as const) {
    for (const sx of [-1, 1] as const) {
      const hubX = sx * (axle.x - 0.14);
      const tubX = sx * (isFront ? 0.32 : 0.48);

      // Beefy upper & lower A-arms (fully exposed on the open front wheels!)
      wishboneParts.push(
        strutBetween([tubX, -0.33, axle.z + 0.18], [hubX, axle.y - 0.08, axle.z], 0.028),
        strutBetween([tubX, -0.33, axle.z - 0.18], [hubX, axle.y - 0.08, axle.z], 0.028),
        strutBetween([tubX, -0.12, axle.z + 0.15], [hubX, axle.y + 0.09, axle.z], 0.024),
        strutBetween([tubX, -0.12, axle.z - 0.15], [hubX, axle.y + 0.09, axle.z], 0.024),
      );

      // Steering tie-rod on front axle
      if (isFront) {
        wishboneParts.push(strutBetween([tubX, -0.22, axle.z - 0.12], [hubX, axle.y - 0.01, axle.z - 0.1], 0.018));
      }

      // Prominent steep RC-buggy coilover shocks angling from wheel hubs up into the nose/rear tower
      const shockTop: [number, number, number] = isFront
        ? [sx * 0.34, 0.14, axle.z - 0.06]
        : [sx * 0.56, 0.24, axle.z + 0.04];
      const shockBot: [number, number, number] = [sx * (axle.x - 0.22), axle.y - 0.03, axle.z];
      coilBodyParts.push(strutBetween(shockTop, shockBot, 0.024));
      const midA: [number, number, number] = [
        shockTop[0] * 0.72 + shockBot[0] * 0.28,
        shockTop[1] * 0.72 + shockBot[1] * 0.28,
        shockTop[2] * 0.72 + shockBot[2] * 0.28,
      ];
      const midB: [number, number, number] = [
        shockTop[0] * 0.22 + shockBot[0] * 0.78,
        shockTop[1] * 0.22 + shockBot[1] * 0.78,
        shockTop[2] * 0.22 + shockBot[2] * 0.78,
      ];
      coilSpringParts.push(strutBetween(midA, midB, 0.046, 10));
    }
  }

  // Front shock-tower crossbar arch visible above the narrow nose
  wishboneParts.push(
    strutBetween([-0.35, 0.14, 1.26], [0.35, 0.14, 1.26], 0.026, 8),
    strutBetween([-0.35, 0.14, 1.26], [-0.36, -0.1, 1.26], 0.024, 8),
    strutBetween([0.35, 0.14, 1.26], [0.36, -0.1, 1.26], 0.024, 8),
  );

  addMesh(g, 'detail_suspension', mergeParts(wishboneParts), m.steel);
  addMesh(g, 'detail_shock_rod', mergeParts(coilBodyParts), m.alloy);
  addMesh(g, 'detail_shock_spring', mergeParts(coilSpringParts), m.accent);

  // 5. Staggered mid-poly wheels (preserves exact 'wheel' naming contract)
  addWheelSet(g, m, FRONT_AXLE, REAR_AXLE, 'twin5');

  // 6. Compact angular Octane front bullbar / skid bumper & nose grille
  addMesh(
    g,
    'splitter',
    sculptedProfile(
      [
        [1.7, -0.39, 0.015],
        [2.22, -0.35, 0.025],
        [2.2, -0.27, 0.02],
        [1.74, -0.32, 0.015],
      ],
      0.86,
      {
        bevel: 0.018,
        bevelSegments: 2,
        steps: 2,
        deform: (x, y, z) => {
          const t = smoothstep((z - 1.72) / 0.5);
          return [x * (1 - 0.18 * t), y, z];
        },
      },
    ),
    m.trim,
  );

  // Tubular front bumper bullbar guard ahead of the narrow nose
  const bullbarParts: THREE.BufferGeometry[] = [
    strutBetween([-0.32, -0.18, 2.21], [0.32, -0.18, 2.21], 0.022, 8),
    strutBetween([-0.32, -0.18, 2.21], [-0.38, -0.32, 2.13], 0.022, 8),
    strutBetween([0.32, -0.18, 2.21], [0.38, -0.32, 2.13], 0.022, 8),
    strutBetween([-0.2, -0.18, 2.21], [-0.24, -0.33, 2.16], 0.018, 6),
    strutBetween([0.2, -0.18, 2.21], [0.24, -0.33, 2.16], 0.018, 6),
  ];
  addMesh(g, 'detail_front_aero', mergeParts(bullbarParts), m.steel);
  addMesh(g, 'detail_nose_grille', beveledBox(0.56, 0.11, 0.07, 0.01), m.chassis, [0, -0.25, 2.12]);

  // 7. Exposed rear V-engine bay, metallic headers, rear diffuser & GIANT twin rocket boost thrusters
  addMesh(g, 'detail_engine_bay', beveledBox(0.76, 0.2, 0.72, 0.02), m.chassis, [0, 0.22, -1.46]);

  // Exposed supercharger / twin cylinder banks & metallic exhaust headers
  const engineMetal: THREE.BufferGeometry[] = [];
  const engineIntake = beveledBox(0.32, 0.12, 0.56, 0.018);
  engineIntake.translate(0, 0.36, -1.46);
  engineMetal.push(engineIntake);
  for (const sx of [-1, 1] as const) {
    const bank = beveledBox(0.18, 0.14, 0.52, 0.015);
    bank.rotateZ(sx * -0.36);
    bank.translate(sx * 0.26, 0.31, -1.46);
    engineMetal.push(bank);
    // Chrome turbo header pipes sweeping down toward the giant thrusters
    for (const pz of [-1.28, -1.44, -1.6]) {
      engineMetal.push(strutBetween([sx * 0.34, 0.28, pz], [sx * 0.38, 0.06, pz - 0.18], 0.024, 6));
    }
  }
  addMesh(g, 'detail_engine_block', mergeParts(engineMetal), m.alloy);

  // Rear diffuser tray with vertical aero strakes
  const diffuserParts: THREE.BufferGeometry[] = [beveledBox(1.0, 0.18, 0.18, 0.015)];
  for (const fx of [-0.38, -0.14, 0.14, 0.38]) {
    const fin = beveledBox(0.032, 0.21, 0.24, 0.006);
    fin.translate(fx, -0.02, -0.02);
    diffuserParts.push(fin);
  }
  addMesh(g, 'diffuser', mergeParts(diffuserParts), m.trim, [0, -0.24, -1.9]);

  // Iconic GIANT twin circular Octane rocket-boost exhaust thrusters at the rear
  for (const sx of [-1, 1] as const) {
    addBoostThruster(g, m, [sx * 0.28, -0.02, -1.88], 0.145, 0.26);
  }

  // Underbody flat floor pan & front skid channel (clean upside-down silhouette for flip resets)
  addMesh(g, 'detail_underbody', beveledBox(1.06, 0.05, 3.32, 0.015), m.chassis, [0, -0.35, -0.08]);

  // 8. Signature high swept Octane rear wing on tall twin struts with angular notched endplates
  addMesh(g, 'wing', airfoilWing(1.76, 0.44, 0.065, 0.032, 0.045), m.body, [0, 0.94, -1.72]);
  addMesh(g, 'detail_wing_lip', beveledBox(1.7, 0.024, 0.038, 0.005), m.accent, [0, 0.975, -1.93]);

  const endplateGeo = sculptedProfile(
    [
      [-0.29, -0.14, 0.02],
      [0.24, -0.08, 0.02],
      [0.27, 0.14, 0.03],
      [-0.26, 0.18, 0.03],
    ],
    0.055,
    { bevel: 0.01, bevelSegments: 1, steps: 1, curveSegments: 4 },
  );
  const strutGeo = sculptedProfile(
    [
      [-0.085, -0.36, 0.012],
      [0.105, -0.36, 0.012],
      [0.075, 0.36, 0.012],
      [-0.075, 0.36, 0.012],
    ],
    0.065,
    { bevel: 0.01, bevelSegments: 1, steps: 1, curveSegments: 4 },
  );
  for (const sx of [-1, 1] as const) {
    addMesh(g, 'wing_plate', endplateGeo, m.trim, [sx * 0.88, 0.945, -1.73]);
    addMesh(g, 'wing_strut', strutGeo, m.trim, [sx * 0.34, 0.59, -1.62], [-0.26, 0, 0]);
  }

  // 9. Orientation markers (Octane twin nose headlights + front nose LED strip, rear tail blades, twin stripes)
  addMesh(g, 'detail_headlight_bezel', beveledBox(0.64, 0.105, 0.07, 0.012), m.chassis, [0, -0.115, 2.165]);
  addMesh(g, 'marker_nose_light', beveledBox(0.56, 0.06, 0.065, 0.01), m.lightFront, [0, -0.115, 2.19]);

  // Twin signature Octane rally headlamp pods flanking the narrow sloped nose
  const podHousingGeo = finalizeGeometry(new THREE.CylinderGeometry(0.085, 0.095, 0.16, 22).rotateX(Math.PI / 2), 38);
  const podLensGeo = finalizeGeometry(new THREE.CylinderGeometry(0.068, 0.068, 0.035, 22).rotateX(Math.PI / 2), 38);
  for (const sx of [-1, 1] as const) {
    addMesh(g, 'detail_headlamp_pod', podHousingGeo, m.trim, [sx * 0.28, -0.015, 1.76], [0.16, sx * -0.1, 0]);
    addMesh(g, 'marker_nose_light', podLensGeo, m.lightFront, [sx * 0.285, -0.028, 1.84], [0.16, sx * -0.1, 0]);

    // Rear tail light housings + glowing red blades above the giant thrusters
    addMesh(g, 'detail_tail_bezel', beveledBox(0.32, 0.11, 0.06, 0.01), m.chassis, [sx * 0.34, 0.155, -1.945]);
    addMesh(g, 'marker_tail_light', beveledBox(0.26, 0.065, 0.055, 0.01), m.lightRear, [sx * 0.34, 0.155, -1.968]);

    // Twin tapered racing stripes across the high roof and sloped pointed hood
    addMesh(g, 'marker_roof_stripe', beveledBox(0.095, 0.022, 0.62, 0.005), m.accent, [sx * 0.165, 0.782, -0.16], [0.02, 0, 0]);
    addMesh(g, 'marker_hood_stripe', beveledBox(0.085, 0.022, 0.96, 0.005), m.accent, [sx * 0.115, 0.148, 1.4], [0.225, sx * -0.06, 0]);
  }

  return g;
}

// ---------------------------------------------------------------------------
// Box — Square rally hatch: widebody flares, slatted grille, airfoil roof spoiler
// ---------------------------------------------------------------------------

function buildBox(): THREE.Group {
  const m = createCarMaterials(PALETTES.box);
  const g = new THREE.Group();
  g.name = 'car_box';

  const WZ = 1.3;
  const WY = -0.4;
  const ARCH = 0.525;
  const WHEEL_SPEC = { z: WZ, x: 0.91, y: WY, radius: 0.425, width: 0.35 };
  const REAR_WHEEL_SPEC = { z: -WZ, x: 0.92, y: WY, radius: 0.425, width: 0.36 };

  // 1. Sculpted lower hatch body with integrated wheel wells and subtle plan-view taper
  const side = new THREE.Shape();
  side.moveTo(-2.0, -0.14);
  side.lineTo(-1.92, WY);
  side.lineTo(-WZ - ARCH, WY);
  side.absarc(-WZ, WY, ARCH, Math.PI, 0, true);
  side.lineTo(WZ - ARCH, WY);
  side.absarc(WZ, WY, ARCH, Math.PI, 0, true);
  side.lineTo(1.98, WY);
  side.lineTo(2.08, -0.14);
  side.lineTo(2.04, 0.2);
  side.lineTo(0.95, 0.32);
  side.lineTo(-1.98, 0.36);
  side.closePath();

  const lowerDeform: DeformFn = (x, y, z) => {
    const frontT = smoothstep((z - 1.4) / 0.72);
    const rearT = smoothstep((-z - 1.48) / 0.62);
    const upperT = smoothstep((y - 0.1) / 0.28);
    const nx = x * (1 - 0.065 * frontT) * (1 - 0.045 * rearT) * (1 - 0.035 * upperT);
    const crown = y > 0.18 ? 0.022 * Math.max(0, 1 - (nx / 0.9) ** 2) * upperT : 0;
    return [nx, y + crown, z];
  };

  addMesh(
    g,
    'body',
    sculptedProfile(side, 1.78, {
      bevel: 0.055,
      bevelSegments: 4,
      curveSegments: 18,
      steps: 4,
      deform: lowerDeform,
    }),
    m.body,
  );

  // Subtle sculpted hood bulge + twin dark heat-extractor vents
  addMesh(
    g,
    'detail_hood_bulge',
    sculptedProfile(
      [
        [0.98, 0.32, 0.03],
        [1.92, 0.21, 0.03],
        [1.86, 0.26, 0.03],
        [1.06, 0.365, 0.04],
      ],
      1.18,
      { bevel: 0.02, bevelSegments: 2, steps: 2 },
    ),
    m.bodyDark,
  );
  for (const sx of [-1, 1] as const) {
    addMesh(g, 'detail_hood_vent', beveledBox(0.2, 0.024, 0.28, 0.006), m.chassis, [sx * 0.66, 0.315, 1.4], [0.115, 0, 0]);
  }

  // 2. Tapered boxy-sport hatchback greenhouse with panoramic 3-window glass
  const cabinDeform: DeformFn = (x, y, z) => {
    const ty = smoothstep((y - 0.3) / 0.58);
    const frontT = smoothstep((z - 0.38) / 0.65);
    const rearT = smoothstep((-z - 1.45) / 0.55);
    const nx = x * (1 - 0.17 * ty) * (1 - 0.05 * frontT) * (1 - 0.05 * rearT);
    const crown = y > 0.72 ? 0.024 * Math.max(0, 1 - (nx / 0.78) ** 2) * smoothstep((y - 0.72) / 0.16) : 0;
    return [nx, y + crown, z];
  };

  addMesh(
    g,
    'cabin',
    sculptedProfile(
      [
        [1.0, 0.29, 0.05],
        [0.32, 0.86, 0.12],
        [-1.52, 0.86, 0.12],
        [-1.94, 0.33, 0.05],
      ],
      1.56,
      { bevel: 0.045, bevelSegments: 3, steps: 4, curveSegments: 10, deform: cabinDeform },
    ),
    m.body,
  );

  addMesh(
    g,
    'glass',
    sculptedProfile(
      [
        [0.86, 0.38, 0.04],
        [0.34, 0.79, 0.08],
        [-1.44, 0.79, 0.08],
        [-1.78, 0.4, 0.04],
      ],
      1.6,
      { bevel: 0.018, bevelSegments: 2, steps: 4, curveSegments: 10, deform: cabinDeform },
    ),
    m.glass,
  );

  // Flush front windshield & rear hatch glass proud of the cabin slopes, framed by painted A/C pillars
  addMesh(
    g,
    'glass',
    sculptedProfile(
      [
        [0.92, 0.37, 0.02],
        [0.965, 0.39, 0.02],
        [0.395, 0.84, 0.03],
        [0.34, 0.81, 0.02],
      ],
      1.34,
      { bevel: 0.012, bevelSegments: 2, steps: 4, curveSegments: 6, deform: cabinDeform },
    ),
    m.glass,
  );
  addMesh(
    g,
    'glass',
    sculptedProfile(
      [
        [-1.58, 0.83, 0.03],
        [-1.52, 0.8, 0.02],
        [-1.87, 0.41, 0.02],
        [-1.925, 0.43, 0.02],
      ],
      1.26,
      { bevel: 0.012, bevelSegments: 2, steps: 4, curveSegments: 6, deform: cabinDeform },
    ),
    m.glass,
  );

  // Tapered B & C pillars that follow the cabin tumblehome cleanly
  const makePillarGeo = (zCenter: number, thickness: number) =>
    sculptedProfile(
      [
        [zCenter - thickness / 2, 0.34, 0.01],
        [zCenter + thickness / 2, 0.34, 0.01],
        [zCenter + thickness / 2 - 0.03, 0.82, 0.01],
        [zCenter - thickness / 2 - 0.03, 0.82, 0.01],
      ],
      1.63,
      { bevel: 0.012, bevelSegments: 2, steps: 2, deform: cabinDeform },
    );

  addMesh(g, 'pillar', makePillarGeo(-0.2, 0.11), m.body);
  addMesh(g, 'pillar', makePillarGeo(-1.05, 0.13), m.body);

  // Compact rally roof intake scoop
  addMesh(
    g,
    'detail_roof_scoop',
    sculptedProfile(
      [
        [0.06, 0.87, 0.015],
        [-0.02, 0.94, 0.025],
        [-0.46, 0.92, 0.025],
        [-0.5, 0.86, 0.015],
      ],
      0.34,
      { bevel: 0.014, bevelSegments: 2, steps: 2 },
    ),
    m.trim,
    [0.24, 0, 0],
  );

  // 3. Boxed Group-B widebody fender flares + dark inner wheel-arch lips
  const flareShape = new THREE.Shape();
  const rOut = ARCH + 0.115;
  const rIn = ARCH - 0.015;
  flareShape.absarc(0, 0, rOut, 0, Math.PI, false);
  flareShape.absarc(0, 0, rIn, Math.PI, 0, true);
  flareShape.closePath();

  const flareBodyGeo = sculptedProfile(flareShape, 0.18, {
    bevel: 0.02,
    bevelSegments: 2,
    curveSegments: 18,
    steps: 1,
  });
  const archLipGeo = new THREE.TorusGeometry(ARCH, 0.055, 8, 26, Math.PI);
  archLipGeo.rotateY(Math.PI / 2);
  const archLipFinal = finalizeGeometry(archLipGeo, 40);

  for (const z of [WZ, -WZ]) {
    for (const sx of [-1, 1] as const) {
      addMesh(g, 'fender', flareBodyGeo, m.body, [sx * 0.86, WY, z]);
      addMesh(g, 'detail_fender_lip', archLipFinal, m.trim, [sx * 0.935, WY, z]);
    }
  }

  // 4. Detailed rally-turbo 6-spoke wheels (preserves exact 'wheel' naming contract)
  addWheelSet(g, m, WHEEL_SPEC, REAR_WHEEL_SPEC, 'rally6');

  // 5. Side skirts, body rub-strips, door handles, fender vents & stalked aero mirrors
  const sideDetailParts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1] as const) {
    // Stepped rally side skirt + rear kick-up blade
    addMesh(g, 'skirt', beveledBox(0.11, 0.1, 1.54, 0.015), m.trim, [sx * 0.915, -0.36, 0]);
    const skirtFin = beveledBox(0.04, 0.16, 0.24, 0.008);
    skirtFin.translate(sx * 0.955, -0.32, -0.64);
    sideDetailParts.push(skirtFin);

    // Lower door protective rub-strip
    const rub = beveledBox(0.035, 0.055, 1.46, 0.008);
    rub.translate(sx * 0.895, -0.08, -0.02);
    sideDetailParts.push(rub);

    // Recessed door handle & front fender vertical exit vent
    const handle = beveledBox(0.035, 0.036, 0.19, 0.008);
    handle.translate(sx * 0.885, 0.19, -0.05);
    sideDetailParts.push(handle);

    const vent = beveledBox(0.04, 0.24, 0.08, 0.008);
    vent.translate(sx * 0.92, -0.14, 0.68);
    sideDetailParts.push(vent);

    // Sculpted aero mirror on angled stalk
    addMesh(g, 'mirror', beveledBox(0.21, 0.105, 0.145, 0.025, 3), m.body, [sx * 0.95, 0.44, 0.72], [0, sx * -0.18, 0]);
    addMesh(g, 'detail_mirror_face', beveledBox(0.16, 0.075, 0.03, 0.006), m.glass, [sx * 0.95, 0.44, 0.655], [0, sx * -0.18, 0]);
    sideDetailParts.push(strutBetween([sx * 0.84, 0.36, 0.72], [sx * 0.92, 0.42, 0.72], 0.024));
  }
  addMesh(g, 'detail_side_trim', mergeParts(sideDetailParts), m.trim);

  // 6. Sculpted front bumper, chin splitter, corner ducts & slatted rally grille
  addMesh(g, 'bumper_front', beveledBox(1.86, 0.15, 0.19, 0.025, 3), m.trim, [0, -0.35, 2.04]);
  addMesh(g, 'detail_front_lip', beveledBox(1.9, 0.045, 0.22, 0.01), m.chassis, [0, -0.415, 2.08]);
  addMesh(g, 'detail_intercooler', beveledBox(0.92, 0.1, 0.06, 0.01), m.steel, [0, -0.35, 2.12]);

  // Recessed slatted main intake grille
  addMesh(g, 'intake', beveledBox(1.36, 0.22, 0.08, 0.014), m.chassis, [0, -0.135, 2.075]);
  const slatParts: THREE.BufferGeometry[] = [];
  for (const sy of [-0.2, -0.135, -0.07]) {
    const slat = beveledBox(1.26, 0.022, 0.075, 0.005);
    slat.translate(0, sy, 2.1);
    slatParts.push(slat);
  }
  addMesh(g, 'detail_intake_slats', mergeParts(slatParts), m.accent);

  // Twin corner bumper fog-light ducts
  for (const sx of [-1, 1] as const) {
    addMesh(g, 'detail_front_duct', beveledBox(0.24, 0.11, 0.07, 0.01), m.chassis, [sx * 0.72, -0.34, 2.115]);
    addMesh(g, 'detail_fog_accent', beveledBox(0.16, 0.032, 0.04, 0.006), m.accent, [sx * 0.72, -0.34, 2.14]);
  }

  // 7. Rear bumper, multi-fin diffuser, dual boost thrusters & airfoil roof spoiler
  addMesh(g, 'bumper_rear', beveledBox(1.86, 0.16, 0.17, 0.025, 3), m.trim, [0, -0.29, -1.99]);
  const rearDiffParts: THREE.BufferGeometry[] = [beveledBox(1.26, 0.13, 0.15, 0.012)];
  for (const fx of [-0.52, -0.22, 0, 0.22, 0.52]) {
    const fin = beveledBox(0.032, 0.16, 0.21, 0.006);
    fin.translate(fx, -0.015, -0.02);
    rearDiffParts.push(fin);
  }
  addMesh(g, 'diffuser', mergeParts(rearDiffParts), m.chassis, [0, -0.31, -2.01]);

  // Dual recessed rally exhaust / rocket boost thrusters
  for (const sx of [-1, 1] as const) {
    addBoostThruster(g, m, [sx * 0.44, -0.25, -1.96], 0.1, 0.22);
  }

  // Tailgate recessed badge pocket
  addMesh(g, 'detail_tailgate_recess', beveledBox(0.72, 0.19, 0.05, 0.01), m.chassis, [0, -0.04, -2.01]);

  // Contoured airfoil roof spoiler with sculpted endplates & mounting stanchions
  addMesh(g, 'spoiler', airfoilWing(1.52, 0.42, 0.058, 0.024, 0.015), m.body, [0, 0.935, -1.72]);
  const spoilerEndGeo = sculptedProfile(
    [
      [-0.23, -0.08, 0.02],
      [0.22, -0.06, 0.02],
      [0.19, 0.08, 0.02],
      [-0.22, 0.09, 0.02],
    ],
    0.055,
    { bevel: 0.01, bevelSegments: 1, steps: 1, curveSegments: 4 },
  );
  for (const sx of [-1, 1] as const) {
    addMesh(g, 'spoiler_end', spoilerEndGeo, m.trim, [sx * 0.76, 0.92, -1.73]);
    addMesh(g, 'detail_spoiler_strut', beveledBox(0.065, 0.12, 0.18, 0.01), m.trim, [sx * 0.42, 0.87, -1.58], [0.24, 0, 0]);
  }

  // Axle arms and coil struts from the tray to the hubs: out of sight until the wheels hang.
  const armParts: THREE.BufferGeometry[] = [], strutParts: THREE.BufferGeometry[] = [];
  for (const [axle, inner] of [[WHEEL_SPEC, 0.36], [REAR_WHEEL_SPEC, 0.52]] as const) {
    for (const sx of [-1, 1] as const) {
      const hubX = sx * (axle.x - 0.14);
      for (const dz of [-0.16, 0.16]) armParts.push(strutBetween([sx * inner, -0.36, axle.z + dz], [hubX, axle.y - 0.05, axle.z], 0.04));
      strutParts.push(strutBetween([sx * 0.52, 0.22, axle.z], [hubX - sx * 0.02, axle.y, axle.z], 0.055, 10));
    }
    armParts.push(strutBetween([-0.52, 0.22, axle.z], [0.52, 0.22, axle.z], 0.045)); // the tower the coils hang from
  }
  addMesh(g, 'detail_suspension', mergeParts(armParts), m.steel);
  addMesh(g, 'detail_shock_spring', mergeParts(strutParts), m.accent);

  // Underbody flat rally tray + front steel skid plate
  addMesh(g, 'detail_underbody', beveledBox(1.58, 0.05, 3.3, 0.015), m.chassis, [0, -0.39, -0.04]);
  addMesh(g, 'detail_skid_plate', beveledBox(0.86, 0.035, 0.56, 0.01), m.steel, [0, -0.405, 1.72], [-0.14, 0, 0]);

  // 8. Orientation markers (full-width front LED bar + headlamps, vertical hatch tail lights, offset rally stripes)
  addMesh(g, 'detail_headlight_bezel', beveledBox(1.66, 0.115, 0.07, 0.012), m.chassis, [0, 0.08, 2.08]);
  addMesh(g, 'marker_nose_light', beveledBox(1.58, 0.068, 0.065, 0.01), m.lightFront, [0, 0.08, 2.105]);
  for (const sx of [-1, 1] as const) {
    // Bold vertical signature tail light housings + LEDs
    addMesh(g, 'detail_tail_bezel', beveledBox(0.17, 0.39, 0.06, 0.01), m.chassis, [sx * 0.73, 0.12, -2.04]);
    addMesh(g, 'marker_tail_light', beveledBox(0.115, 0.33, 0.058, 0.01), m.lightRear, [sx * 0.73, 0.12, -2.065]);
  }
  addMesh(g, 'marker_tail_light', beveledBox(1.22, 0.042, 0.052, 0.008), m.lightRear, [0, 0.275, -2.065]);

  // Offset yellow rally racing stripes seated evenly over the crowned roof and hood
  addMesh(g, 'marker_roof_band', beveledBox(0.3, 0.022, 1.7, 0.005), m.accent, [-0.36, 0.916, -0.6]);
  addMesh(g, 'marker_roof_thin', beveledBox(0.08, 0.022, 1.7, 0.004), m.accent, [-0.1, 0.921, -0.6]);
  addMesh(g, 'marker_hood_band', beveledBox(0.3, 0.022, 1.0, 0.005), m.accent, [-0.36, 0.326, 1.49], [0.12, 0, 0]);
  addMesh(g, 'marker_hood_thin', beveledBox(0.08, 0.022, 1.0, 0.004), m.accent, [-0.1, 0.331, 1.49], [0.12, 0, 0]);

  return g;
}

export function buildCar(kind: CarKind): THREE.Group {
  const g = kind === 'rally' ? buildRally() : buildBox();
  // Common pivot near the visual centre.
  const offY = PIVOT_OFFSET_Y[kind];
  for (const c of g.children) c.position.y += offY;
  return g;
}
