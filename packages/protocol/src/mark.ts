import type { EntityId } from './snapshot';

/**
 * Mark (#51; bible: "hostile daytime encounters raise a player's Mark; at night, marked enemies
 * converge on camp"). Sent as events only: the HUD shows it later. Off in every preset for now.
 */

/** What raised a player's Mark (`MARK_CHANGED.reason`), or why it changed. */
export const MARK_REASONS = [
  /** An enemy that chased or struck them lost them, or gave up, and lives. */
  'FLED',
  /** At dusk: an enemy that chased or struck them today still lives. */
  'LEFT_ALIVE',
  /** They disturbed a nest. */
  'NEST',
  /** They entered a hostile place. */
  'POI',
  /** A night survived: most of it fades at dawn. */
  'DAWN',
  /** Join, reconnect or reload. */
  'SYNC',
] as const;
export type MarkReason = (typeof MARK_REASONS)[number];

/** One player's Mark at dusk (`DUSK_SUMMARY`). */
export interface MarkSummaryLine {
  entityId: EntityId;
  mark: number;
}

declare module './messages' {
  interface SimEventPayloads {
    /**
     * A player's Mark changed. `enemyId` names the enemy kind that angered them, if one did.
     * Private: `audience` is the player. Everyone's is shared at dusk (`DUSK_SUMMARY`).
     */
    MARK_CHANGED: {
      entityId: EntityId;
      mark: number;
      delta: number;
      reason: MarkReason;
      enemyId?: string;
      poiId?: string;
    };
    /**
     * At nightfall (the end of dusk, when the day's Mark stops counting), to everyone: each
     * connected player's Mark, downed or not, the room's total, and how many will come tonight.
     * The wave is planned from these same numbers.
     */
    DUSK_SUMMARY: {
      players: MarkSummaryLine[];
      total: number;
      wave: number;
      /** The enemy kinds most angered today, most first: who is coming. */
      kinds: string[];
      /** Set when no wave can come whatever the Mark: enemy spawning is off in this game. */
      waveOff?: 'ENEMY_SPAWNS_OFF';
    };
  }
}
