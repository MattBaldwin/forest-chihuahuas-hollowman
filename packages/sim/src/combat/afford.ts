import { canAfford, canBlock, type StaminaState } from './combat';
import type { CombatConfig } from './config';
import type { Weapon } from './weapons';

/** Which of the stamina-paid actions the pool can pay for now (the same rules `stepCombat` uses). */
export interface AffordableActions {
  /** A light attack with the weapon in hand (a tap on Attack). */
  readonly attack: boolean;
  /** A heavy attack (a held Attack). */
  readonly heavy: boolean;
  readonly dodge: boolean;
  /** A block going up. */
  readonly block: boolean;
}

/**
 * What a combatant with `stamina`, holding `weapon`, can do now (#296 round 7: the HUD dims every
 * action the player can't afford, and none they can). Pure: the client calls it with the
 * authority's stamina so the rule lives here, once.
 */
export function affordableActions(
  stamina: Readonly<Pick<StaminaState, 'current' | 'exhausted'>>,
  weapon: Weapon,
  config: Pick<CombatConfig, 'dodgeStaminaCost'>,
): AffordableActions {
  return {
    attack: canAfford(stamina, weapon.moveset.light.staminaCost),
    heavy: canAfford(stamina, weapon.moveset.heavy.staminaCost),
    dodge: canAfford(stamina, config.dodgeStaminaCost),
    block: canBlock(stamina),
  };
}
