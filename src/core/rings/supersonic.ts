/**
 * Supersonic: the state the car enters at 2200 uu/s. RocketSim's rule (RLConst.h, Car.cpp): it
 * starts at `startSpeed`; once on, for up to `maintainSec` it holds while the speed stays at or
 * over `maintainSpeed`; after that it needs `startSpeed` again.
 */
import { RL_SCALE } from './constants.ts';

export const SUPERSONIC = { startSpeed: 2200 * RL_SCALE, maintainSpeed: 2100 * RL_SCALE, maintainSec: 1 } as const;

export interface SupersonicState { on: boolean; time: number }

export function stepSupersonic(s: SupersonicState, speed: number, dt: number): void {
  s.on = s.on && s.time < SUPERSONIC.maintainSec ? speed >= SUPERSONIC.maintainSpeed : speed >= SUPERSONIC.startSpeed;
  s.time = s.on ? s.time + dt : 0;
}
