/**
 * What the touch buttons' visibility depends on (#219): from the interaction prompt (#34) and
 * the authority's equipment and snapshot. Display only; nothing here decides an outcome.
 */
import { ItemType } from '@fch/content';
import type { ClientGameState } from '../../state/game-store';
import { useGameState } from '../../state/game-store';
import { useInteractionState } from '../../state/interaction-store';
import { gameContent } from '../../content';
import { hostileWithin } from '../../input/touch/aim-assist';
import type { TouchContext } from '../../input/touch/touch-layout';

/** A hostile within this many metres puts the touch HUD in a fight (block and dodge show). */
export const THREAT_RANGE = 12;

/** Whether the local player holds a weapon in the main hand. */
export function selectArmed(s: ClientGameState): boolean {
  const main = s.equipment?.MAIN_HAND;
  if (!main) return false;
  return gameContent().get(ItemType, main.itemId)?.category === 'WEAPON';
}

/** Whether a hostile is within `THREAT_RANGE` of the local player. */
export function selectThreat(s: ClientGameState): boolean {
  if (s.localEntityId === null) return false;
  const me = s.entities[s.localEntityId]?.transform;
  return !!me && hostileWithin(me.x, me.z, THREAT_RANGE, s.entities);
}

/** Whether the local player is down (#42): they can only crawl, so the fight buttons go. */
export function selectDowned(s: ClientGameState): boolean {
  if (s.localEntityId === null) return false;
  return Boolean(s.entities[s.localEntityId]?.player?.downed);
}

export function useTouchContext(): TouchContext {
  const prompt = useInteractionState((s) => s.prompt !== null);
  const channel = useInteractionState((s) => s.channel !== null);
  const armed = useGameState(selectArmed);
  const threat = useGameState(selectThreat);
  const down = useGameState(selectDowned);
  // Down, they can only crawl: no fight, jump or crouch buttons. Light stays (it still works, and
  // a lit-up teammate is easier to find).
  if (down) return { interact: false, armed: false, threat: false, down: true };
  return { interact: prompt || channel, armed, threat };
}
