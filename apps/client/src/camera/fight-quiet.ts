import type { PromptRef } from '../state/interaction-store';
import { fuelAction } from './use-in-view';

/**
 * Whether the Use prompt's ring and tag step aside (#393, the supervisor: a crate's big ring and
 * SEARCH stayed up while a Hollowed was in fight range). In a fight only a downed teammate keeps
 * them: reviving is what a fight is for. Presentation only: Use still works, the button still says.
 */
/**
 * What Use may still offer in a fight (#397 rule 3, blind review of f99d4d4d: GATHER, lit or
 * grey, and its ring stayed up with a Hollowed targeted): only reviving a downed teammate and
 * taking back your own pack. Anything else in reach is not offered until the fight ends.
 * Presentation only: the sim decides what a press does.
 */
export function fightUse(
  prompt: {
    target: PromptRef;
    own?: boolean | undefined;
    act?: { intent: { type: string } } | { refuse: string } | undefined;
  } | null,
): boolean {
  if (!prompt) return false;
  if (prompt.target.kind === 'DOWNED_PLAYER') return true;
  if (prompt.target.kind === 'PACK' && prompt.own === true) return true;
  // The supervisor's earlier answer (#397 blind review, rule 1): keeping the fire going in a
  // fight is a real emergency. Rule 3 names only the two above; the conflict is asked, and until
  // it is answered the fire's fuel stays (`FIGHT_KEEPS_FUEL`).
  return FIGHT_KEEPS_FUEL && fuelAction(prompt.act);
}

/** Whether Feed / Light at the fire stays on Use in a fight (asked of the supervisor, #397 rule 3). */
export const FIGHT_KEEPS_FUEL = true;

export function quietInFight(target: PromptRef | null, fighting: boolean): boolean {
  return fighting && target !== null && target.kind !== 'DOWNED_PLAYER';
}
