import { INPUT_BUTTON, type AttackKind } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { affordableActions } from '../src/combat/afford';
import { idleCombat, stepCombat, type CombatInput, type StaminaState } from '../src/combat/combat';
import { DEFAULT_COMBAT } from '../src/combat/config';
import { createWeaponLookup, resolveAttack } from '../src/combat/weapons';
import { defaultContent } from '../src/content';
import { DEFAULT_STAT_RULES, type CharacterStats } from '../src/equipment/stats';

/*
 * #296 round 7: the HUD dims every action the player can't afford and none they can. The answer
 * comes from here, and it must be what the combat step itself does.
 */

const config = DEFAULT_COMBAT;
const weapons = createWeaponLookup(
  defaultContent(),
  config.unarmedMoveset,
  DEFAULT_STAT_RULES.ATTACK_SPEED.base,
);
const stats = (): CharacterStats => {
  const out = {} as CharacterStats;
  for (const [k, r] of Object.entries(DEFAULT_STAT_RULES)) out[k as keyof CharacterStats] = r.base;
  return out;
};
const input = (buttons: number): CombatInput => ({
  buttons,
  moveX: 0,
  moveY: 0,
  yaw: 0,
  grounded: true,
});

/** What one press does from rest with this much stamina. */
function tryPress(current: number, exhausted: boolean, button: number): string | null {
  const weapon = weapons.forItem(undefined);
  const combat = idleCombat();
  const stamina: StaminaState = { current, exhausted, sinceDrain: 0 };
  const r = stepCombat(
    combat,
    input(button),
    stamina,
    (kind: AttackKind) => resolveAttack(kind, weapon, stats()),
    config,
  );
  return button === INPUT_BUTTON.BLOCK ? (combat.action === 'BLOCK' ? 'BLOCK' : null) : r.started;
}

describe('affordableActions (#296 round 7)', () => {
  it('agrees with the combat step for every stamina, rested or exhausted', () => {
    const weapon = weapons.forItem(undefined);
    for (const exhausted of [false, true]) {
      for (let current = 0; current <= 40; current++) {
        const a = affordableActions({ current, exhausted }, weapon, config);
        const at = `${current}${exhausted ? ' exhausted' : ''}`;
        expect(a.attack, at).toBe(
          tryPress(current, exhausted, INPUT_BUTTON.ATTACK_LIGHT) === 'LIGHT',
        );
        expect(a.heavy, at).toBe(
          tryPress(current, exhausted, INPUT_BUTTON.ATTACK_HEAVY) === 'HEAVY',
        );
        expect(a.dodge, at).toBe(tryPress(current, exhausted, INPUT_BUTTON.DODGE) === 'DODGE');
        expect(a.block, at).toBe(tryPress(current, exhausted, INPUT_BUTTON.BLOCK) === 'BLOCK');
      }
    }
  });

  it("uses the weapon in hand's own costs", () => {
    const unarmed = weapons.forItem(undefined);
    const cost = unarmed.moveset.light.staminaCost;
    expect(affordableActions({ current: cost, exhausted: false }, unarmed, config).attack).toBe(
      true,
    );
    expect(affordableActions({ current: cost - 1, exhausted: false }, unarmed, config).attack).toBe(
      false,
    );
  });
});
