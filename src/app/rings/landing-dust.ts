/** Which landings raise dust, and how much. */

/**
 * The speeds the car comes down at (u/s) where dust starts and where it is all there, and how flat the
 * deck has to be (the Y of its normal). A seam between pads is about 1, a step down of a unit 5, a tapped
 * jump 11, a held one 19, a fall of 30 u (a ring's usual height over its pad) 37.
 */
export const LAND_DUST_FALL = { from: 16, full: 37, flat: 0.9 } as const;

/**
 * The strength of the dust in [0, 1], 0 for none, from the speed the car came down at and the Y of the
 * normal of what took its wheels. Walls, ceilings and the steep of a curve raise none: the dust drifts
 * along world Y.
 */
export function landingDustStrength(fallUps: number, normalY: number): number {
  const { from, full, flat } = LAND_DUST_FALL;
  if (normalY < flat) return 0;
  return Math.min(1, Math.max(0, (fallUps - from) / (full - from)));
}
