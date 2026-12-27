/**
 * Thieves (#50: Snot Meat). The sim decides every theft; these public events tell clients what to
 * show and play: a speech bubble over the creature, a stab of sound on a theft, a toast.
 *
 * Extending: add fields and event types; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

/** Which of a thief's line groups a line is from (content `ai.thief.lines`). */
export const ENEMY_LINE_KINDS = ['SNEAK', 'STEAL', 'CAUGHT'] as const;
export type EnemyLineKind = (typeof ENEMY_LINE_KINDS)[number];

/** A point in the world, metres. */
export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

declare module './messages' {
  interface SimEventPayloads {
    /**
     * Enemy `entityId` says `text` (English; content may carry other languages for the client to
     * pick): a speech bubble at `at`, over its head.
     */
    ENEMY_SPOKE: { entityId: EntityId; kind: EnemyLineKind; text: string; at: WorldPoint };
    /** Thief `entityId` took one `itemId` from cache `cacheId` (the stash) at `at`. */
    ENEMY_STOLE: { entityId: EntityId; itemId: string; cacheId: EntityId; at: WorldPoint };
    /**
     * Thief `entityId` was caught (`by` touched or hit it) and dropped `itemId`, now on the
     * ground as world item `itemEntityId` at `at`.
     */
    ENEMY_DROPPED_LOOT: {
      entityId: EntityId;
      itemId: string;
      itemEntityId: EntityId;
      by: EntityId | null;
      at: WorldPoint;
    };
    /** Thief `entityId` got away into the dark with `itemId`, and is gone. */
    ENEMY_ESCAPED: { entityId: EntityId; itemId: string; at: WorldPoint };
  }
}
