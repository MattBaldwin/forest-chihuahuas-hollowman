import {
  INTERACTION_FACING_FREE_DISTANCE,
  INTERACTION_FACING_HALF_ANGLE,
  INTERACTION_REACH,
} from '@fch/protocol';

/** Tunable interaction numbers (#34; agent's choice, balance may change them). */
export interface InteractionConfig {
  /** How far beyond a target's edge a player can reach it, metres (horizontal). */
  readonly reach: number;
  /** Extra distance allowed mid-channel before it breaks (being nudged is not walking away). */
  readonly reachSlack: number;
  /** Half-angle of the look cone a target must be in to start, radians. */
  readonly facingHalfAngle: number;
  /** Closer than this (centre to centre, metres) a target counts as faced whatever the look. */
  readonly facingFreeDistance: number;
  /** Movement input (0..1 stick length) above this interrupts a channel. */
  readonly moveInterrupt: number;
  /** Seconds to pick up an item lying in the world. */
  readonly pickupSeconds: number;
}

export const DEFAULT_INTERACTION: InteractionConfig = {
  reach: INTERACTION_REACH,
  reachSlack: 0.75,
  facingHalfAngle: INTERACTION_FACING_HALF_ANGLE,
  facingFreeDistance: INTERACTION_FACING_FREE_DISTANCE,
  moveInterrupt: 0.2,
  pickupSeconds: 0.4,
};
