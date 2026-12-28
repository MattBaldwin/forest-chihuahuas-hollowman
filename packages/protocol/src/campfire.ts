/**
 * The camp fire (#52). The sim decides its fuel, its light and every feeding or relighting; this is
 * what clients are told, and what they may ask. The state goes out as a public `CAMPFIRE` event on
 * every change and every second or so while it burns or its embers glow (and on join, from `campfireSync`), not in the
 * snapshot (no wire change): between two of them the client carries the radius on by
 * `radiusPerSecond`. In-process readers ask the sim (`sim.campfire()`).
 *
 * Extending: add fields, reasons and refusals; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

/** Why a `CAMPFIRE` went out: a change, the steady refresh while it burns or glows, or a sync on join. */
export const CAMPFIRE_REASONS = ['FED', 'RELIT', 'WENT_OUT', 'TICK', 'SYNC'] as const;
export type CampfireReason = (typeof CAMPFIRE_REASONS)[number];

/** Why the sim refused `ADD_FUEL` or `RELIGHT_FIRE` (besides the generic intent reasons). */
export const CAMPFIRE_REFUSALS = [
  /** This game has no simulated fire (the preset switch is off). */
  'NO_FIRE',
  /** The player is not within reach of the fire. */
  'OUT_OF_REACH',
  /** The item is not in the player's pack. */
  'NO_ITEM',
  /** The item does not burn (`ADD_FUEL`) or cannot light a fire (`RELIGHT_FIRE`). */
  'NOT_FUEL',
  'NOT_A_STARTER',
  /** The fire holds as much fuel as it can. */
  'FULL',
  /** `RELIGHT_FIRE` on a fire that is burning. */
  'ALREADY_LIT',
  /** `RELIGHT_FIRE` on a fire with no fuel in it: feed it first. */
  'NO_FUEL',
] as const;
export type CampfireRefusal = (typeof CAMPFIRE_REFUSALS)[number];

/** The fire as clients draw it. */
export interface CampfireState {
  /** Its entity (where it burns). */
  entityId: EntityId;
  x: number;
  z: number;
  /** The camp tier it burns at (1 until camp tiers exist, #53). */
  tier: number;
  lit: boolean;
  /** Fuel left and the most it holds, in seconds at rate 1. */
  fuel: number;
  fuelMax: number;
  /** Fuel burnt each second while lit. */
  burnPerSecond: number;
  /** The light's radius now, metres (0 when out). */
  radius: number;
  /** How fast the radius is changing now, metres a second (negative while it shrinks). */
  radiusPerSecond: number;
  /** The radius with fuel to spare at this tier, metres. */
  fullRadius: number;
  /** The safe zone's radius now: no creature that fears fire comes nearer, metres (0 when out). */
  safeRadius: number;
  /** While it is out: seconds its embers still glow, when fuel alone lights it again (0: cold, or lit). Absent: no embers rule. */
  embersLeft?: number;
  /** Seconds embers glow from burning out to cold. Absent: no embers rule. */
  embersFor?: number;
  /** Health a player in its light regains each second (absent or 0: it does not heal). */
  healPerSecond?: number;
}

declare module './messages' {
  interface SimEventPayloads {
    /**
     * The fire's state (public). `by` and `itemId`: who fed or lit it, and with what (`FED`,
     * `RELIT`).
     */
    CAMPFIRE: CampfireState & {
      reason: CampfireReason;
      by?: EntityId;
      itemId?: string;
    };
  }
}

declare module './intent' {
  interface IntentPayloads {
    /**
     * Feed the camp fire one `itemId` from the pack (an item with `fire.fuelSeconds`). Within
     * reach of the fire; it may be lit or out (fuel in a dead fire waits for a light). Refused
     * with a `CampfireRefusal`.
     */
    ADD_FUEL: { itemId: string };
    /**
     * Light a dead camp fire that has fuel, spending one fire-starter (`fire.starter`) from the
     * pack: `itemId`, or the first starter found. Refused with a `CampfireRefusal`.
     */
    RELIGHT_FIRE: { itemId?: string };
  }
}
