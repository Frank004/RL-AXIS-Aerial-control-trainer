/**
 * Boost meter: how long the button can be held and when the boost actually fires.
 *
 * The meter rules are ported from RocketSim (MIT License, Copyright (c) 2022 ZealanL)
 *   commit c2baacb8f4b441dd8505e63c2aeb5a1679b60b02
 *   src/Sim/Car/Car.cpp  Car::_UpdateBoost
 *   src/RLConst.h        BOOST_MAX, BOOST_USED_PER_SECOND, BOOST_MIN_TIME,
 *                        RECHARGE_BOOST_PER_SECOND, RECHARGE_BOOST_DELAY
 * What the boost does to the car is not: RocketSim pushes the car forward, this trainer
 * (which never moves the car) scales its rotation instead. See physics.ts.
 */

export const BOOST_MAX = 100;
export const BOOST_USED_PER_SECOND = BOOST_MAX / 3;
/** Once started, a boost burns for at least this long even if the button is let go. */
export const BOOST_MIN_TIME = 0.1;
/** Recharge mutator values, used in free practice so the meter never runs dry for good. */
export const RECHARGE_BOOST_PER_SECOND = 10;
export const RECHARGE_BOOST_DELAY = 0.25;

export interface BoostState {
  /** Boost left, 0..BOOST_MAX. */
  amount: number;
  boosting: boolean;
  boostingTime: number;
  timeSinceBoosted: number;
}
export function makeBoost(amount = BOOST_MAX): BoostState { return { amount, boosting: false, boostingTime: 0, timeSinceBoosted: Infinity }; }

/**
 * One tick of the meter. Returns true when the boost fires this tick. Holding the button
 * with boost left starts it; it keeps going while held, or for BOOST_MIN_TIME at least.
 */
export function stepBoost(b: BoostState, held: boolean, dt: number, recharge = false): boolean {
  if (b.amount > 0) {
    if (b.boosting) b.boosting = held || b.boostingTime < BOOST_MIN_TIME;
    else if (held) b.boosting = true;
  } else b.boosting = false;
  b.boostingTime = b.boosting ? b.boostingTime + dt : 0;
  if (b.boosting) {
    b.amount = Math.max(0, b.amount - BOOST_USED_PER_SECOND * dt);
    b.timeSinceBoosted = 0;
  } else {
    b.timeSinceBoosted += dt;
    if (recharge && b.timeSinceBoosted >= RECHARGE_BOOST_DELAY) b.amount += RECHARGE_BOOST_PER_SECOND * dt;
  }
  if (b.amount > BOOST_MAX) b.amount = BOOST_MAX;
  return b.boosting;
}
