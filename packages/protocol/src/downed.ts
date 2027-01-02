/**
 * Downed, revive, death and respawn (#42; bible → Downed and death). At 0 health a player is
 * downed (combat action `DEFEATED`): they can crawl, and a teammate can revive them by holding
 * Interact on them (target kind `DOWNED_PLAYER`). Revived, they keep everything. If nobody does
 * before they bleed out, they respawn at camp, and their equipped gear and carried items stay
 * where they fell in one pack (entity kind `PACK`, target kind `PACK`) they can go back for. A
 * team wipe respawns everyone at camp at dawn. The sim decides all of it; clients draw it.
 *
 * Extending: add fields and enum values; never rename or remove one in parallel mode.
 */
import type { ItemCount } from './interaction';
import type { PlayerEquipmentSlot } from './equipment';
import type { EntityId } from './snapshot';

/** A downed player as everyone sees them (in the roster: it changes rarely). */
export interface DownedState {
  /** The server tick on which they bleed out, unless revived first. */
  bleedOutEndsTick: number;
  /** Nobody can revive them (single player): the countdown only runs to the respawn. */
  alone: boolean;
  /**
   * The countdown's full length when they went down, ticks (#296 round 10: the marker's ring
   * empties over it). Hits shorten what is left, not this.
   */
  bleedOutTicks?: number;
}

/** Why a player respawned at camp. */
export const RESPAWN_REASONS = [
  /** They bled out while a teammate was still up, or alone in single player. */
  'BLED_OUT',
  /** Every connected player was down at once: the clock ran on to dawn. */
  'TEAM_WIPE',
] as const;
export type RespawnReason = (typeof RESPAWN_REASONS)[number];

/** Why a pack changed (`PACK_CHANGED`). `SYNC` is a full resend, not a change. */
export const PACK_CHANGE_REASONS = ['DROPPED', 'SHARED', 'TAKEN', 'SYNC'] as const;
export type PackChangeReason = (typeof PACK_CHANGE_REASONS)[number];

/** What a player left behind where they bled out. */
export interface PackState {
  /** The pack's entity (kind `PACK`). */
  packId: EntityId;
  /** The `playerId` whose things these are. */
  ownerId: string;
  ownerName: string;
  x: number;
  y: number;
  z: number;
  /** Anyone may take it (from the dawn after it fell); before that only its owner. */
  shared: boolean;
  /** Everything in it, equipped gear included. */
  items: ItemCount[];
  /**
   * The pieces of `items` its owner wore, and where. Taken back by them, each goes back on there
   * when that slot is empty and it fits; the rest go to the inventory. Absent: none were worn.
   */
  worn?: WornPiece[];
}

/** A piece of gear a player wore when they left it in their pack, and the slot it was in. */
export interface WornPiece {
  slot: PlayerEquipmentSlot;
  itemId: string;
}

declare module './messages' {
  interface SimEventPayloads {
    /**
     * `entityId` went down (`reason: 'DOWNED'`), or a blow on them brought their bleed-out
     * closer (`'HIT'`).
     */
    PLAYER_DOWNED: {
      entityId: EntityId;
      playerId: string;
      reason: 'DOWNED' | 'HIT';
      bleedOutEndsTick: number;
      alone: boolean;
    };
    /** A teammate (`reviverId`) got `entityId` back on their feet, with all their things. */
    PLAYER_REVIVED: { entityId: EntityId; reviverId: EntityId | null; health: number };
    /** `entityId` respawned at camp; `packId` is what they left behind (null: nothing). */
    PLAYER_RESPAWNED: {
      entityId: EntityId;
      playerId: string;
      reason: RespawnReason;
      x: number;
      y: number;
      z: number;
      packId: EntityId | null;
    };
    /** Every connected player was down at once (`downed`): the clock runs on to dawn. */
    TEAM_WIPED: { downed: EntityId[] };
    /**
     * A pack fell, became shared, or was taken (`pack` is then null and `by` took it). Public, so
     * teammates can find it; `SYNC` sends every pack to an arriving player.
     */
    PACK_CHANGED: {
      packId: EntityId;
      reason: PackChangeReason;
      pack: PackState | null;
      by?: EntityId;
    };
  }
}
