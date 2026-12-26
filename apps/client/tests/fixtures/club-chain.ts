import { loadGameContent } from '@fch/content';
import {
  createWeaponLookup,
  DEFAULT_COMBAT,
  DEFAULT_STAT_RULES,
  resolveAttack,
  type CharacterStats,
  type ResolvedAttack,
} from '@fch/sim';

/** The stick's light chain as the sim resolves it from content, for its own wielder. */
export function clubChain(): ResolvedAttack[] {
  const lookup = createWeaponLookup(
    loadGameContent(),
    DEFAULT_COMBAT.unarmedMoveset,
    DEFAULT_STAT_RULES.ATTACK_SPEED.base,
  );
  const stick = lookup.forItem('item.stick');
  const stats = Object.fromEntries(
    Object.entries(DEFAULT_STAT_RULES).map(([k, r]) => [k, r.base]),
  ) as unknown as CharacterStats;
  stats.ATTACK_SPEED = stick.attackSpeed;
  stats.REACH = 1.4;
  return [0, 1, 2].map((step) => resolveAttack('LIGHT', stick, stats, step));
}
