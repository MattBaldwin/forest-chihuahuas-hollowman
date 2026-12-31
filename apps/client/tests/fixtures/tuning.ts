import { type ContentRegistry, EnemyType, loadGameContent } from '@fch/content';

/**
 * How the owner's playable build has the Hollowed (#393): it falls sooner and waits longer between two
 * attacks than the game's own content has it. The same blow is a bigger share of so little health, so it
 * throws them harder, and hits come at other moments of a blow. What is asked of a fight holds at both.
 */
export const OWNERS_HOLLOWED = { healthMax: 35, attackCooldownMs: 900 } as const;

let played: ContentRegistry | undefined;

/** From here on `fightStage` plays at the owner's tuning, for the rest of this test file. */
export function playAtOwnersTuning(): void {
  played = loadGameContent();
  const hollowed = played.all(EnemyType).find((e) => String(e.id) === 'enemy.hollowed')!;
  (hollowed as { healthMax: number }).healthMax = OWNERS_HOLLOWED.healthMax;
  (hollowed.ai as { attackCooldownMs: number }).attackCooldownMs = OWNERS_HOLLOWED.attackCooldownMs;
}

/** The content a fight plays with unless it brings its own; undefined: the game's. */
export const playedContent = (): ContentRegistry | undefined => played;
