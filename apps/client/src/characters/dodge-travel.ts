import { DEFAULT_COMBAT, dodgeTravelled } from '@fch/sim';
import type { DodgeTravel } from './dodge-step';

/** How the sim carries a dodging body, for the feet to know where it will stand (#310). */
export const DODGE_TRAVEL: DodgeTravel = {
  seconds: DEFAULT_COMBAT.dodgeMs / 1000,
  metres: (DEFAULT_COMBAT.dodgeSpeed * DEFAULT_COMBAT.dodgeMs) / 1000,
  travelled: (seconds) => dodgeTravelled(seconds),
};
