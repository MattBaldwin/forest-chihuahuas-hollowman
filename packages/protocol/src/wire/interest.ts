/**
 * Interest management (ADR 0027): AI-driven entities away from a client's player are sent to
 * that client less often. Players, items and everything else are sent every tick. A held-back
 * entity keeps showing its last state on the client until its next update, and the client
 * interpolates between the updates it gets (its interpolation delay covers a 10 Hz update).
 *
 * The numbers are agent's choice (ADR 0027). Data, not special cases: a new kind of creature is
 * managed by adding its kind to `kinds`.
 */
import { ENTITY_KINDS, type EntityKind } from '../snapshot';

export interface InterestTier {
  /** Applies to entities at most this far (metres, horizontal) from the client's player. */
  within: number;
  /** Send the entity every this many ticks. */
  every: number;
}

export interface InterestPolicy {
  /** The entity kinds interest management applies to. */
  kinds: readonly EntityKind[];
  /** Nearest first. */
  tiers: readonly InterestTier[];
  /** Ticks between updates beyond the last tier. */
  beyondEvery: number;
}

/**
 * How far a player can see through the forest's fog: the thinnest zone fog (Campground Edge,
 * exp² density 0.04) lets 2% of the light through at about 49 m.
 */
export const VIEW_RADIUS_M = 48;

/**
 * Close enough that every tick of a creature's motion is worth sending (agent's choice): a
 * player's own party (chihuahuas stay within a few metres) and anything at arm's reach. Farther
 * creatures update at 10 Hz, which the 100 ms interpolation delay spans.
 */
export const NEAR_RADIUS_M = 8;

/**
 * Multiplayer: every tick near the player, 10 Hz to the edge of the fog, 5 Hz beyond it. Single
 * player sends everything every tick (`NO_INTEREST`): nothing crosses a network there.
 */
export const DEFAULT_INTEREST: InterestPolicy = {
  kinds: ['CHIHUAHUA', 'ENEMY'],
  tiers: [
    { within: NEAR_RADIUS_M, every: 1 },
    { within: VIEW_RADIUS_M, every: 2 },
  ],
  beyondEvery: 4,
};

/** Every entity every tick (single player, tests). */
export const NO_INTEREST: InterestPolicy = { kinds: [], tiers: [], beyondEvery: 1 };

/** The policy in the form the encoder uses: kind indexes and squared distances in wire units. */
export interface CompiledInterest {
  kinds: ReadonlySet<number>;
  tiers: readonly { within2: number; every: number }[];
  beyondEvery: number;
}

export function compileInterest(policy: InterestPolicy, positionSteps: number): CompiledInterest {
  return {
    kinds: new Set(policy.kinds.map((k) => ENTITY_KINDS.indexOf(k))),
    tiers: policy.tiers.map((t) => ({
      within2: (t.within * positionSteps) ** 2,
      every: Math.max(1, Math.floor(t.every)),
    })),
    beyondEvery: Math.max(1, Math.floor(policy.beyondEvery)),
  };
}

/** Ticks between updates for an entity at squared distance `d2` (wire units). */
export function updateEvery(interest: CompiledInterest, d2: number): number {
  for (const tier of interest.tiers) if (d2 <= tier.within2) return tier.every;
  return interest.beyondEvery;
}
