/**
 * Player XP and levels as clients see them (#43). The sim owns them; the owner receives them in
 * the private `XP_CHANGED` event (on every award, and once on join, reconnect or reload), and
 * everyone hears a `PLAYER_LEVELED_UP` for the level-up flourish. Nothing rides in the per-tick
 * snapshot: XP changes a few times a minute at most.
 */

/** Where XP came from (in `XP_CHANGED`). */
export const XP_SOURCES = [
  /** An enemy the player defeated, scaled by its tier (and the night outside the light). */
  'KILL',
  /** A point of interest the player reached for the first time. */
  'POI_DISCOVERY',
  /** A chihuahua the player recruited, scaled by its rarity. */
  'RECRUITMENT',
  /** The shared camp reached a new tier (every player). */
  'CAMP_UPGRADE',
  /** Not an award: the player's whole progression, sent on join, reconnect or reload. */
  'SYNC',
  /** Not earned in play: the game started further along (a test start or a loaded save, #306). */
  'START',
] as const;
export type XpSource = (typeof XP_SOURCES)[number];

/** A player's XP and level, with the thresholds the XP bar fills between. */
export interface ProgressionState {
  /** Total XP earned this game. */
  xp: number;
  /** Current level (1 = start). */
  level: number;
  /** Total XP the current level needed. */
  levelXp: number;
  /** Total XP the next level needs, or `null` at the level cap. */
  nextLevelXp: number | null;
}

/** How full the XP bar is: 0..1 within the current level (1 at the cap). */
export function levelProgress(p: ProgressionState): number {
  if (p.nextLevelXp === null) return 1;
  const span = p.nextLevelXp - p.levelXp;
  return span <= 0 ? 1 : Math.min(1, Math.max(0, (p.xp - p.levelXp) / span));
}
