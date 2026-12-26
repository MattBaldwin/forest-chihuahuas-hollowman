import { loadGameContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { createComponents } from '../src/components';
import { EventBus } from '../src/events';
import { createLootRoller } from '../src/loot/roll';
import { createProgressionActions } from '../src/progression/actions';
import type { ProgressionRules } from '../src/progression/rules';

/**
 * Mark pays (#51): at night outside firelight, a kill's XP and a find's rarer items scale with
 * the player's own Mark multiplier. By day, or in the light, Mark changes nothing.
 */

const RULES: ProgressionRules = {
  levels: [{ xp: 0, perks: [] }],
  killXpByTier: [10, 40, 90],
  nightOutsideLightMultiplier: 1.5,
  poiDiscoveryXp: 30,
  recruitmentXpByRarity: { NORMAL: 20, UNCOMMON: 35, RARE: 60, EPIC: 100, LEGENDARY: 200 },
  campUpgradeXpByTier: [50, 80],
};

function bench(lit: boolean) {
  const c = createComponents();
  const progression = createProgressionActions({
    c,
    events: new EventBus(),
    tick: () => 1,
    rules: RULES,
    isInLight: () => lit,
    levelChanged: () => {},
    // Ann (1) is marked; Bo (2) is not.
    markMultiplier: (eid) => (eid === 1 ? 1.4 : 1),
  });
  for (const [eid, id] of [
    [1, 'ann'],
    [2, 'bo'],
  ] as const) {
    c.Player.playerId[eid] = id;
    progression.init(eid);
  }
  c.CombatProfile.xpTier[3] = 2;
  return progression;
}

describe('Mark’s rewards (#51)', () => {
  it('a marked player’s night kill outside firelight pays more; not by day, not in the light', () => {
    const dark = bench(false);
    expect(dark.awardKill(1, 3, true)).toBe(Math.round(40 * 1.5 * 1.4));
    expect(dark.awardKill(2, 3, true)).toBe(Math.round(40 * 1.5));
    expect(dark.awardKill(1, 3, false)).toBe(40);
    expect(bench(true).awardKill(1, 3, true)).toBe(40);
  });

  it('rarer finds weigh more with the opener’s multiplier, at night in the dark only', () => {
    const roller = createLootRoller(loadGameContent());
    const ctx = { ring: 1, phase: 'NIGHT' as const, inLight: false, mark: 0 };
    const plain = roller.rarityFactor('RARE', ctx);
    expect(roller.rarityFactor('RARE', { ...ctx, markMultiplier: 1.4 })).toBeCloseTo(plain * 1.4);
    // Common finds do not change; nor does anything by day or in the light.
    expect(roller.rarityFactor('NORMAL', { ...ctx, markMultiplier: 1.4 })).toBe(
      roller.rarityFactor('NORMAL', ctx),
    );
    const day = { ...ctx, phase: 'DAY' as const };
    expect(roller.rarityFactor('RARE', { ...day, markMultiplier: 1.4 })).toBe(
      roller.rarityFactor('RARE', day),
    );
    const lit = { ...ctx, inLight: true };
    expect(roller.rarityFactor('RARE', { ...lit, markMultiplier: 1.4 })).toBe(
      roller.rarityFactor('RARE', lit),
    );
  });
});
