import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import ProgressionType, { checkProgressions } from '../src/types/progression';

describe('progression', () => {
  it('ships one valid progression whose curve rises from 0 XP', () => {
    const all = loadGameContent().all(ProgressionType);
    expect(all.map((p) => p.id)).toEqual(['progression.player']);
    expect(checkProgressions(all)).toEqual([]);
    const [player] = all;
    expect(player?.levels[0]?.xp).toBe(0);
    // Every level after the first grants something.
    expect(player?.levels.slice(1).every((l) => l.perks.length > 0)).toBe(true);
    // Kill XP never drops with tier, and the night bonus is a bonus.
    const tiers = player?.killXpByTier ?? [];
    expect(tiers.every((xp, i) => i === 0 || xp >= (tiers[i - 1] as number))).toBe(true);
    expect(player?.nightOutsideLightMultiplier).toBeGreaterThan(1);
  });

  it('rejects a curve that does not start at 0 or does not rise, and more than one definition', () => {
    const def = (id: string, xps: number[]) => ({ id, levels: xps.map((xp) => ({ xp })) });
    expect(checkProgressions([def('progression.a', [0, 10, 20])])).toEqual([]);
    expect(checkProgressions([def('progression.a', [5, 10])])).toEqual([
      { id: 'progression.a', path: ['levels', 0, 'xp'], message: 'Level 1 must need 0 XP' },
    ]);
    expect(checkProgressions([def('progression.a', [0, 10, 10])])).toEqual([
      expect.objectContaining({ path: ['levels', 2, 'xp'] }),
    ]);
    expect(checkProgressions([])).toEqual([{ message: 'Need exactly one progression, found 0' }]);
    expect(
      checkProgressions([def('progression.a', [0, 1]), def('progression.b', [0, 1])]),
    ).toHaveLength(1);
  });

  it('validates its schema: rarities are complete and perks are stat modifiers', () => {
    const base = loadGameContent().all(ProgressionType)[0]!;
    const { recruitmentXpByRarity, ...rest } = base;
    const { LEGENDARY: _dropped, ...partial } = recruitmentXpByRarity;
    expect(
      ProgressionType.schema.safeParse({ ...rest, recruitmentXpByRarity: partial }).success,
    ).toBe(false);
    const badPerk = {
      ...base,
      levels: [{ xp: 0 }, { xp: 5, perks: [{ stat: 'LUCK', op: 'ADD', value: 1 }] }],
    };
    expect(ProgressionType.schema.safeParse(badPerk).success).toBe(false);
    expect(ProgressionType.schema.safeParse(base).success).toBe(true);
  });
});
