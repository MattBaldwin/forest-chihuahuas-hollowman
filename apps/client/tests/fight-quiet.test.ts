import { describe, expect, it } from 'vitest';
import { FIRE_LOW_SECONDS } from '@fch/content';
import { fightUse, fireInFight, quietInFight } from '../src/camera/fight-quiet';

describe('the Use prompt in a fight (#393)', () => {
  it('steps aside for a crate, a node or an item, while a foe is in fight range', () => {
    for (const kind of ['CONTAINER', 'RESOURCE_NODE', 'WORLD_ITEM', 'CAMPFIRE'] as const)
      expect(quietInFight({ kind, id: 1 }, true)).toBe(true);
  });
  it('keeps a downed teammate: reviving is what the fight is for', () => {
    expect(quietInFight({ kind: 'DOWNED_PLAYER', id: 2 }, true)).toBe(false);
  });
  it('shows everything once the fight is over', () => {
    expect(quietInFight({ kind: 'CONTAINER', id: 1 }, false)).toBe(false);
    expect(quietInFight(null, true)).toBe(false);
  });
});

describe('what Use may offer in a fight (#397 rule 3)', () => {
  const at = (kind: string, extra: object = {}) =>
    ({ target: { kind, id: 1 }, ...extra }) as Parameters<typeof fightUse>[0];
  it('a revive and your own pack, nothing else', () => {
    expect(fightUse(at('DOWNED_PLAYER'))).toBe(true);
    expect(fightUse(at('PACK', { own: true }))).toBe(true);
    expect(fightUse(at('PACK'))).toBe(false);
    for (const kind of ['RESOURCE_NODE', 'CONTAINER', 'WORLD_ITEM', 'STASH', 'CHIHUAHUA'])
      expect(fightUse(at(kind)), kind).toBe(false);
    expect(fightUse(null)).toBe(false);
  });
  it('the fire by its state: FEED dying, LIGHT out, nothing burning well (decision 22:20Z)', () => {
    const fire = at('CAMPFIRE');
    const burn = 1;
    // Burning well: nothing.
    expect(fightUse(fire, { lit: true, fuel: FIRE_LOW_SECONDS * 3, burnPerSecond: burn })).toBe(
      false,
    );
    expect(fireInFight({ lit: true, fuel: FIRE_LOW_SECONDS * 3, burnPerSecond: burn })).toBe(
      'NONE',
    );
    // Dying: FEED.
    expect(fightUse(fire, { lit: true, fuel: FIRE_LOW_SECONDS - 1, burnPerSecond: burn })).toBe(
      true,
    );
    expect(fireInFight({ lit: true, fuel: FIRE_LOW_SECONDS - 1, burnPerSecond: burn })).toBe(
      'FEED',
    );
    // Out: LIGHT.
    expect(fightUse(fire, { lit: false, fuel: 5, burnPerSecond: burn })).toBe(true);
    expect(fireInFight({ lit: false, fuel: 5, burnPerSecond: burn })).toBe('LIGHT');
    // No fire known: nothing.
    expect(fightUse(fire, null)).toBe(false);
  });
  it('a revive in reach wins over the dying fire', () => {
    // The picker offers a downed teammate first; in a fight that prompt is always offered.
    expect(fightUse(at('DOWNED_PLAYER'), { lit: true, fuel: 1, burnPerSecond: 1 })).toBe(true);
  });
});
