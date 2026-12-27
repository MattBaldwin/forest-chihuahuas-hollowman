import { describe, expect, it } from 'vitest';
import { quietInFight } from '../src/camera/fight-quiet';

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
