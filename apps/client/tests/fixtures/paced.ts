import { type ContentRegistry, EnemyType, loadGameContent } from '@fch/content';

const made = new Map<number, ContentRegistry>();

/**
 * The game's content with every enemy waiting so long between two attacks (ms), for `fightStage`'s
 * `simContent`. A build may be tuned otherwise than the next, and a hit then comes at other moments of a
 * blow or a dodge (#393). Without a pause: as the content itself has it.
 */
export function atPause(pause: number | undefined): ContentRegistry | undefined {
  if (pause === undefined) return undefined;
  let content = made.get(pause);
  if (!content) {
    content = loadGameContent();
    for (const enemy of content.all(EnemyType))
      (enemy.ai as { attackCooldownMs: number }).attackCooldownMs = pause;
    made.set(pause, content);
  }
  return content;
}
