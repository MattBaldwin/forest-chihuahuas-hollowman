import type { PromptRef } from '../state/interaction-store';
import { FIRE_LOW_SECONDS } from '@fch/content';
import type { CampfireState } from '@fch/protocol';

/**
 * The camp fire as `fightUse` reads it: lit or out, and how long its fuel lasts at its burn rate.
 */
export type FightFire = Pick<CampfireState, 'lit' | 'fuel'> &
  Partial<Pick<CampfireState, 'burnPerSecond'>>;

/**
 * What Use may still offer in a fight (#397 rule 3, blind review of f99d4d4d: GATHER, lit or
 * grey, and its ring stayed up with a Hollowed targeted): reviving a downed teammate, taking back
 * your own pack, and the fire by its state (the supervisor's decision, 22:20Z): FEED only while it
 * is dying (`FIRE_LOW_SECONDS` of fuel or less), LIGHT only while it is out, nothing while it
 * burns well. A revive in reach wins: the picker offers a downed teammate first. Anything else in
 * reach is not offered until the fight ends. Presentation only: the sim decides what a press does.
 *
 * `close`: a foe is in reach of the player or attacking (`selectFoeClose`). Then only a revive and
 * your own pack are offered: no label and no gold for the fire or anything else unrelated to the
 * fight (#397, the supervisor on playable 12's fight films: fire out, an attacker 1.5 m in front,
 * "Camp fire · to your left" and a lit FEED stayed up through the whole fight). Your own pack lies
 * where you died, often with an enemy beside it: held back, it could never be fetched.
 */
export function fightUse(
  prompt: {
    target: PromptRef;
    own?: boolean | undefined;
  } | null,
  fire: FightFire | null = null,
  close = false,
): boolean {
  if (!prompt) return false;
  if (prompt.target.kind === 'DOWNED_PLAYER') return true;
  if (prompt.target.kind === 'PACK' && prompt.own === true) return true;
  if (close) return false;
  if (prompt.target.kind === 'CAMPFIRE' && fire) return fireInFight(fire) !== 'NONE';
  return false;
}

/** What the fire asks for in a fight: LIGHT when out, FEED when dying, else nothing. */
export function fireInFight(fire: FightFire): 'LIGHT' | 'FEED' | 'NONE' {
  if (!fire.lit) return 'LIGHT';
  const burn = fire.burnPerSecond ?? 0;
  if (burn <= 0) return 'NONE';
  return fire.fuel / burn <= FIRE_LOW_SECONDS ? 'FEED' : 'NONE';
}

/**
 * Whether the Use prompt's ring and tag step aside (#393, the supervisor: a crate's big ring and
 * SEARCH stayed up while a Hollowed was in fight range). In a fight only a downed teammate keeps
 * them: reviving is what a fight is for. Presentation only: Use still works, the button still says.
 */
export function quietInFight(target: PromptRef | null, fighting: boolean): boolean {
  return fighting && target !== null && target.kind !== 'DOWNED_PLAYER';
}
