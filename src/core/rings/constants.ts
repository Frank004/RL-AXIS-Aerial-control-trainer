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
  /** Maximum car speed in free flight or boosting on ground (2300 UU/s). */
  maxSpeed: 2300 * RL_SCALE,

  // Ground driving on platforms
  /**
   * Resting height of the car's turn pivot above a platform surface so the tyres kiss the deck:
   * the car models (cars.ts), placed as in the aerial trainer, have their tyres 0.33 (rally) and
   * 0.405 (box) under it.
   */
  carRestHeight: 0.41,
  /** Maximum ground speed under throttle alone (1410 UU/s). */
  maxThrottleSpeed: 1410 * RL_SCALE,
  /** Maximum reverse speed (950 UU/s). */
  maxReverseSpeed: 950 * RL_SCALE,
  /** Forward throttle acceleration on platforms (1600 UU/s²). */
  throttleAccel: 1600 * RL_SCALE,
  /** Active braking deceleration against motion (3500 UU/s²). */
  brakeAccel: 3500 * RL_SCALE,
  /** Passive coasting deceleration with no gas/brake (525 UU/s²). */
  coastDecel: 525 * RL_SCALE,
  /** Maximum steering angular velocity at moderate speed (rad/s). */
  steerRate: 2.35,
  /** Lateral tyre grip damping rate (1/s) while grounded. */
  lateralGrip: 11.0,

  // Jump, Double Jump, and Flip / Dodge (RocketSim RLConst.h)
  /** Instantaneous upward velocity impulse on 1st jump and double jump (291.667 UU/s). */
  jumpImmediateForce: 291.667 * RL_SCALE,
  /** Additional upward acceleration while holding 1st jump (1458.333 UU/s²). */
  jumpHoldAccel: 1458.333 * RL_SCALE,
  /** Maximum time 1st jump can be held for extra height (0.20 s). */
  jumpHoldMaxSec: 0.2,
  /** Time window after releasing 1st jump during which 2nd jump / flip is available (1.25 s). */
  doubleJumpWindowSec: 1.25,
  /** Horizontal impulse applied on directional flip / dodge (500 UU/s). */
  dodgeImpulse: 500 * RL_SCALE,
  /** Total duration of a flip/dodge animation & torque lock (0.65 s). */
  flipDurationSec: 0.65,
  /** Active torque window inside a flip (0.48 s). */
  flipTorqueSec: 0.48,
  /** Angular speed cap during an active flip (rad/s) so the car completes a full 360° roll/pitch. */
  flipMaxAngSpeed: 10.5,
  /** Default dodge deadzone if not overridden by controller settings. */
  defaultDodgeDeadzone: 0.5,
} as const;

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
export const RINGS_MAPS = ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle'] as const;
export type RingsMapId = (typeof RINGS_MAPS)[number];

/** Centralized difficulty tier & visual accent metadata for each Rings world. */
export const RINGS_MAP_META: Record<RingsMapId, { tier: 1 | 2 | 3 | 4 | 5 | 6; accent: string }> = {
  beach: { tier: 1, accent: '#2ee6c5' },
  ice: { tier: 2, accent: '#4fe3ff' },
  forest: { tier: 3, accent: '#56e37a' },
  fire: { tier: 4, accent: '#ff6b35' },
  caves: { tier: 5, accent: '#b37aff' },
  jungle: { tier: 6, accent: '#a8e838' },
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

/** Total number of levels in the Rings course. */
export const TOTAL_RINGS_LEVELS = 20;
