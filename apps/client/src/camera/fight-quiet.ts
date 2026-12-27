import type { PromptRef } from '../state/interaction-store';

/**
 * Whether the Use prompt's ring and tag step aside (#393, the supervisor: a crate's big ring and
 * SEARCH stayed up while a Hollowed was in fight range). In a fight only a downed teammate keeps
 * them: reviving is what a fight is for. Presentation only: Use still works, the button still says.
 */
export function quietInFight(target: PromptRef | null, fighting: boolean): boolean {
  return fighting && target !== null && target.kind !== 'DOWNED_PLAYER';
}
