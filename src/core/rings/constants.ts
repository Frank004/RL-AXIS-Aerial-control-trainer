/**
 * Centralized constants for the Rings mode.
 *
 * Units match AXIS's Rocket League scale (`RL_SCALE = 4.26 / 120.507`, from `touch.ts`),
 * where 1 AXIS unit ≈ 28.29 Unreal Units (UU).
 * Physics constants come from RocketSim `RLConst.h`; ring dimensions, platform sizes,
 * and scale tiers come from our binary reverse-engineering of `LethIceRings.udk`.
 */

/** Octane hitbox length in AXIS units divided by RocketSim length (120.507 UU). */
export const RL_SCALE = 4.26 / 120.507;

/** Rocket League aerial & ground physics constants (RocketSim RLConst.h), in AXIS units. */
export const FLIGHT = {
  /** Gravity downward acceleration (RocketSim `GRAVITY_Z`, 650 UU/s²). */
  gravity: 650 * RL_SCALE,
  /** Ground boost thrust along the car nose (RocketSim `BOOST_ACCEL_GROUND`, 2975/3 UU/s²). */
  boostAccelGround: (2975 / 3) * RL_SCALE,
  /** Airborne boost thrust along the car nose (RocketSim `BOOST_ACCEL_AIR`, 3175/3 UU/s²). */
  boostAccelAir: (3175 / 3) * RL_SCALE,
  /** Throttle acceleration along the nose while airborne (RocketSim `THROTTLE_AIR_ACCEL`, 200/3 UU/s²). */
  throttleAirAccel: (200 / 3) * RL_SCALE,
  /** Reverse throttle in the air pushes half as hard, toward the tail (RLBot wiki, 33.334 UU/s²). */
  throttleAirReverseAccel: (100 / 3) * RL_SCALE,
  /** Maximum car speed in free flight or boosting on ground (`CAR_MAX_SPEED`, 2300 UU/s). */
  maxSpeed: 2300 * RL_SCALE,

  // Ground driving on platforms: RocketSim `Car::_UpdateWheels` and `btVehicleRL`, for the Octane.
  /**
   * Resting height of the car's turn pivot above a platform surface so the tyres kiss the deck:
   * the car models (cars.ts), placed as in the aerial trainer, have their tyres 0.33 (rally) and
   * 0.405 (box) under it.
   */
  carRestHeight: 0.41,
  /** Top speed under throttle alone: where `DRIVE_SPEED_TORQUE_FACTOR_CURVE` reaches zero (1410 UU/s). */
  maxThrottleSpeed: 1410 * RL_SCALE,
  /** Throttle acceleration at a standstill: four wheels of `THROTTLE_TORQUE_AMOUNT` (4 × 400 UU/s²). */
  throttleAccel: 1600 * RL_SCALE,
  /**
   * `DRIVE_SPEED_TORQUE_FACTOR_CURVE`: the share of `throttleAccel` left at each forward speed, in
   * absolute value, so reverse follows the same curve.
   */
  driveTorqueCurve: [[0, 1], [1400 * RL_SCALE, 0.1], [1410 * RL_SCALE, 0]] as const,
  /** Braking deceleration: 5% softer than RocketSim's 3500 UU/s² (3325 UU/s²) so stops feel slightly less abrupt. */
  brakeAccel: 3500 * 0.95 * RL_SCALE,
  /** Below this forward speed, coasting brakes fully and a reversed throttle no longer brakes (`STOPPING_FORWARD_VEL`, 25 UU/s). */
  stoppingSpeed: 25 * RL_SCALE,
  /** Share of `brakeAccel` applied while coasting (keeps RocketSim's exact 525 UU/s² coasting deceleration). */
  coastingBrake: 0.15 / 0.95,
  /** Throttle under this is no throttle (`THROTTLE_DEADZONE`). */
  throttleDeadzone: 0.001,
  /** `STEER_ANGLE_FROM_SPEED_CURVE`: front wheel angle (rad) at full stick by forward speed. */
  steerCurve: [[0, 0.53356], [500 * RL_SCALE, 0.3193], [1000 * RL_SCALE, 0.18203], [1500 * RL_SCALE, 0.1057], [1750 * RL_SCALE, 0.08507], [3000 * RL_SCALE, 0.03454]] as const,
  /** `POWERSLIDE_STEER_ANGLE_FROM_SPEED_CURVE`: the wheel angle the handbrake extends the steering to. */
  powerslideSteerCurve: [[0, 0.39235], [2500 * RL_SCALE, 0.1261]] as const,
  /** Octane wheelbase: front axle 51.25 UU ahead of the pivot, back axle 33.75 behind (`CarConfig.cpp`). */
  wheelbase: 85 * RL_SCALE,
  /** The handbrake is analog: it rises and falls at these rates per second (`POWERSLIDE_RISE_RATE`, `POWERSLIDE_FALL_RATE`). */
  handbrakeRise: 5,
  handbrakeFall: 2,
  /** Sideways slip under this (UU/s) does not count as slipping at all. */
  slipMinSpeed: 5 * RL_SCALE,
  /** `LAT_FRICTION_CURVE`: sideways friction from no slip (1, the slide is killed each tick) to all slip (0.2). */
  latFrictionAtSlip: 0.2,
  /** `HANDBRAKE_LAT_FRICTION_FACTOR_CURVE`: lower lateral grip while powersliding so the car glides freely into 180°/360° drifts. */
  handbrakeLatFriction: 0.04,
  /** `HANDBRAKE_LONG_FRICTION_FACTOR_CURVE`: what is left of the drive and brake with the handbrake on, from no slip to all slip. */
  handbrakeLongFriction: [0.5, 0.9] as const,
  /** Steer-driven yaw acceleration (rad/s²) while powersliding at speed, enabling smooth 360° drifts and 180° backwards recoveries. */
  powerslideYawAccel: 4.8,
  /** Ground speed at which `powerslideYawAccel` reaches full strength (500 UU/s). */
  powerslideYawFullSpeed: 500 * RL_SCALE,

  // Jump, double jump, and flip / dodge (RocketSim `Car::_UpdateJump`, `_UpdateDoubleJumpOrFlip`, RLConst.h)
  /** Instantaneous velocity along the car's up on the 1st jump and the double jump (`JUMP_IMMEDIATE_FORCE`, 875/3 UU/s). */
  jumpImmediateForce: (875 / 3) * RL_SCALE,
  /**
   * Acceleration along the car's up while the 1st jump is held (RLBot wiki: 1460 UU/s², 292 UU/s
   * over 0.2 s), at full strength from the first tick.
   */
  jumpHoldAccel: 1460 * RL_SCALE,
  /** The 1st jump always pushes for at least this long: 3 ticks (`JUMP_MIN_TIME`, 0.025 s). */
  jumpMinSec: 0.025,
  /**
   * The sticky force still pulls the car toward the deck, along its down, for its first 3 ticks in
   * the air after a jump (RLBot wiki: 325 UU/s², 8.125 UU/s in all). Off a wall or a ramp it is more,
   * by the face's lean (`SURFACE.stickyBase`), for as long as a wheel is in reach of the face.
   */
  stickyAccel: 325 * RL_SCALE,
  stickySec: 0.025,
  /** Longest the 1st jump can be held (`JUMP_MAX_TIME`, 0.2 s). */
  jumpHoldMaxSec: 0.2,
  /** Time after the 1st jump ends in which the 2nd jump or flip is available (`DOUBLEJUMP_MAX_DELAY`, 1.25 s). */
  doubleJumpWindowSec: 1.25,
  /** Speed given by a flip along its direction before the speed scaling (`FLIP_INITIAL_VEL_SCALE`, 500 UU/s). */
  dodgeImpulse: 500 * RL_SCALE,
  /** Landing on wheels within this window after a directional flip counts as a wavedash and adds its surface burst. */
  wavedashWindowSec: 0.2,
  /** Extra velocity burst along the flip direction when a wavedash snaps the wheels onto a pad or surface (300 UU/s). */
  wavedashBonus: 300 * RL_SCALE,
  /** The flip's forward, side and backward speed at top speed, as a multiple of `dodgeImpulse`. */
  flipForwardMaxSpeedScale: 1,
  flipSideMaxSpeedScale: 1.9,
  flipBackwardMaxSpeedScale: 2.5,
  /** Extra on a backward flip (`FLIP_BACKWARD_IMPULSE_SCALE_X`). */
  flipBackwardScale: 16 / 15,
  /** Under this forward speed the flip's direction alone decides whether it is a backflip. */
  flipBackwardSpeedThreshold: 100 * RL_SCALE,
  /** The flip's torque lasts this long (`FLIP_TORQUE_TIME`, 0.65 s). */
  flipDurationSec: 0.65,
  /** Angular acceleration of a side flip about the nose (`FLIP_TORQUE_X`, rad/s²); the 5.5 rad/s cap is reached in a few ticks. */
  flipTorqueRoll: 260,
  /** Angular acceleration of a front or back flip about the axles (`FLIP_TORQUE_Y`, rad/s²). */
  flipTorquePitch: 224,
  /** Pitch input stays off this long after the flip's torque ends (`FLIP_PITCHLOCK_EXTRA_TIME`, 0.3 s). */
  flipPitchLockExtraSec: 0.3,
  /** Share of the vertical speed lost each 120 Hz tick during a flip (`FLIP_Z_DAMP_120`), from 0.15 s, always until 0.21 s and after that only while falling. */
  flipZDamp: 0.35,
  flipZDampStartSec: 0.15,
  flipZDampEndSec: 0.21,
  /** A flip direction component under this is dropped (RocketSim's 0.1). */
  flipDirMin: 0.1,
  /** Default dodge deadzone if not overridden by controller settings. */
  defaultDodgeDeadzone: 0.5,
} as const;

/**
 * The boost tank, for the Rings option that spends boost and refills it at every ring (RocketSim
 * `RLConst.h` and `Car::_UpdateBoost`, commit c2baacb8). With the option off the tank is infinite.
 */
export const BOOST_TANK = {
  /** A full tank (`BOOST_MAX`). The car spawns with a full tank here, not the match's 33. */
  max: 100,
  /** Boost burnt per second while the flame is on (`BOOST_USED_PER_SECOND`, 100/3): a tank lasts 3 s. */
  usedPerSecond: 100 / 3,
  /** What a ring gives back: a big pad's worth (`BoostPads::BOOST_AMOUNT_BIG`), i.e. a full tank. */
  ringRefill: 100,
} as const;

/** Linear interpolation on one of RocketSim's `LinearPieceCurve`s, flat beyond its ends. */
export function curveAt(curve: readonly (readonly [number, number])[], x: number): number {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    if (x <= x1) {
      const [x0, y0] = curve[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return curve[curve.length - 1][1];
}

/** Ring geometry & hollow-wall trigger dimensions (from LethIceRings.udk `ringobjnew` & `TriggerVolume`). */
export const RING_GEOM = {
  /** Base outer ring radius in AXIS units (740.3 UU * RL_SCALE ≈ 26.17 u). */
  baseRadius: 740.3 * RL_SCALE,
  /** Ring tube thickness ratio relative to radius. */
  tubeRatio: 0.085,
  /** Minimum visual & physical torus tube radius in AXIS units. */
  minTubeRadius: 0.55,
  /** Effective car collision radius (half Octane width ≈ 1.53 u, slightly forgiving like RL). */
  carRadius: 1.35,
  /** Restitution (bounce factor) when colliding with a solid ring frame. */
  rimRestitution: 0.45,
  /** Tangential velocity retention when glancing off a solid ring frame. */
  rimTangentialKeep: 0.85,
  /** Extra radial clearance outside the rim where glancing off does not trigger miss_wall. */
  rimMissMargin: 3.5,
  /**
   * Hollow TriggerVolume outer wall multiplier around each ring:
   * crossing the ring's plane outside the opening (up to this radius) counts as a miss/reset.
   */
  missWallMult: 5.5,
  /** Extra leeway on the inner rim when checking plane crossing. */
  passMargin: 0.35,
  /** Maximum distance off the active corridor before triggering an out-of-bounds reset. */
  offCourseDist: 175,
  /** Ocean kill floor height (homage to the R=83,000 UU water TriggerVolume). */
  waterY: 0,
} as const;

/** Drivable platform dimensions (scaled from `BattleArena_Plane` in LethIceRings.udk). */
export const PLATFORM_GEOM = {
  startHalfWidth: 20,
  startHalfLength: 26,
  breakHalfWidth: 18,
  breakHalfLength: 22,
  endHalfWidth: 22,
  /** Long enough that the fall after the gold ring still meets the deck at boost speed. */
  endHalfLength: 48,
  thickness: 3.2,
  /** Distance of the painted start line from the front edge of the start platform. */
  startLineInset: 2.4,
} as const;

/** The 5 ring scale tiers observed in `LethIceRings.udk`. */
export const RING_SCALES = {
  giant: 1.0,
  large: 0.7,
  standard: 0.52,
  tight: 0.39,
  tiny: 0.31,
} as const;

/** The 6 selectable Rings worlds, ordered from easiest to hardest. */
export const RINGS_MAPS = ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'gauntlet'] as const;
export type RingsMapId = (typeof RINGS_MAPS)[number];
/** The maps whose 20 levels are generated from ring patterns; the Gauntlet's levels are built by hand (gauntlet.ts). */
export type GeneratedRingsMapId = Exclude<RingsMapId, 'gauntlet'>;
export const GENERATED_RINGS_MAPS = RINGS_MAPS.filter((m): m is GeneratedRingsMapId => m !== 'gauntlet');

/** Centralized difficulty tier & visual accent metadata for each Rings world. */
export const RINGS_MAP_META: Record<RingsMapId, { tier: 1 | 2 | 3 | 4 | 5 | 6; accent: string }> = {
  beach: { tier: 1, accent: '#2ee6c5' },
  ice: { tier: 2, accent: '#4fe3ff' },
  forest: { tier: 3, accent: '#56e37a' },
  fire: { tier: 4, accent: '#ff6b35' },
  caves: { tier: 5, accent: '#b37aff' },
  jungle: { tier: 6, accent: '#a8e838' },
  gauntlet: { tier: 6, accent: '#ffb02e' },
};

/**
 * The two ways through a map. `course` plays the 20 levels one at a time, each from its own start
 * platform. `endless` joins them into a single run: the pad that ends a level is the start of the
 * next, and the last pad landed on is the checkpoint a death returns to.
 */
export const RINGS_ROUTES = ['course', 'endless'] as const;
export type RingsRoute = (typeof RINGS_ROUTES)[number];

/** Game modes extracted directly from `Resets` in `LethIceRings.udk`. */
export const RINGS_MODES = ['normal', 'hard', 'impossible'] as const;
export type RingsMode = (typeof RINGS_MODES)[number];

/** Camera styles: standard aerial follow cam or Ball-Cam style Beacon cam. */
export const RINGS_CAMERAS = ['chase', 'beacon'] as const;
export type RingsCamera = (typeof RINGS_CAMERAS)[number];

/** Debounce / cooldown duration after a death before respawning (Kismet `ResetDelay`). */
export const RESET_DELAY_SEC = 0.55;

/** Number of levels in a generated Rings course. */
export const TOTAL_RINGS_LEVELS = 20;
/** Number of levels in the Gauntlet. */
export const GAUNTLET_LEVELS = 20;
/** How many levels `mapId`'s course has. */
export const ringsLevelCount = (mapId: RingsMapId): number => (mapId === 'gauntlet' ? GAUNTLET_LEVELS : TOTAL_RINGS_LEVELS);
