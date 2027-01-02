/**
 * The stamina-paid actions the local player can't afford now (#296 round 7: the HUD dims every
 * action the player can't pay for, and none they can). Display only: the rule is the sim's
 * (`affordableActions`), fed the authority's stamina and the weapon in hand.
 */
import { affordableActions, createWeaponLookup, DEFAULT_COMBAT, type WeaponLookup } from '@fch/sim';
import { gameContent } from '../content';
import type { ClientGameState } from './game-store';

let weapons: WeaponLookup | null = null;

/** Bits of `selectUnaffordable`. */
export const CANT = { ATTACK: 1, DODGE: 2, BLOCK: 4 } as const;

/** The stamina-paid actions the local player can't afford now, as `CANT` bits; 0 before they have a body. */
export function selectUnaffordable(s: ClientGameState): number {
  const id = s.localEntityId;
  const current = id === null ? null : (s.entities[id]?.player?.stamina ?? null);
  if (current === null) return 0;
  // The attack speed plays no part in what an action costs.
  weapons ??= createWeaponLookup(gameContent(), DEFAULT_COMBAT.unarmedMoveset, 1);
  const a = affordableActions(
    { current, exhausted: s.exhausted },
    weapons.forItem(s.equipment?.MAIN_HAND?.itemId),
    DEFAULT_COMBAT,
  );
  return (a.attack ? 0 : CANT.ATTACK) | (a.dodge ? 0 : CANT.DODGE) | (a.block ? 0 : CANT.BLOCK);
}
