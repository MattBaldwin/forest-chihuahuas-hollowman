import { describe, expect, it } from 'vitest';
import { FIGHT_KEEPS_FUEL, fightUse, quietInFight } from '../src/camera/fight-quiet';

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
  it('the fire only while its fuel is kept in a fight (asked of the supervisor)', () => {
    const feed = at('CAMPFIRE', { act: { intent: { type: 'ADD_FUEL' } } });
    expect(fightUse(feed)).toBe(FIGHT_KEEPS_FUEL);
    expect(fightUse(at('CAMPFIRE', { act: { refuse: 'The fire can take no more' } }))).toBe(false);
  });
});
