/**
 * Boost firing rule. The boost is infinite here: it never drains and never runs out.
 *
 * The one timing rule is from RocketSim (MIT License, Copyright (c) 2022 ZealanL)
 *   commit c2baacb8f4b441dd8505e63c2aeb5a1679b60b02
 *   src/Sim/Car/Car.cpp  Car::_UpdateBoost, src/RLConst.h BOOST_MIN_TIME
 * What the boost does to the car is not: RocketSim pushes the car forward, this trainer
 * (which never moves the car) scales its rotation instead. See physics.ts.
 */

/** Once started, a boost burns for at least this long even if the button is let go. */
export const BOOST_MIN_TIME = 0.1;

export interface BoostState {
  boosting: boolean;
  boostingTime: number;
}
export function makeBoost(): BoostState { return { boosting: false, boostingTime: 0 }; }

/**
 * One tick. Returns true when the boost fires this tick: it starts when the button is held
 * and keeps going while held, or for BOOST_MIN_TIME at least.
 */
export function stepBoost(b: BoostState, held: boolean, dt: number): boolean {
  if (b.boosting) b.boosting = held || b.boostingTime < BOOST_MIN_TIME;
  else if (held) b.boosting = true;
  b.boostingTime = b.boosting ? b.boostingTime + dt : 0;
  return b.boosting;
}
