import { describe, expect, it } from 'vitest';
import { wantsTestLootSeed } from '../src/net/starter-kit';

/** `?loot=<seed>` (#341): an end-to-end test pins single player's loot, so its finds never vary. */
describe('test launch loot seed (test and preview builds only)', () => {
  it('is honoured only when allowed, for a plain seed', () => {
    expect(wantsTestLootSeed('?kit=1&loot=backpack-e2e', true)).toBe('backpack-e2e');
    expect(wantsTestLootSeed('?loot=backpack-e2e', false)).toBeNull();
    expect(wantsTestLootSeed('?loot=', true)).toBeNull();
    expect(wantsTestLootSeed('?loot=a%20b', true)).toBeNull();
    expect(wantsTestLootSeed('?kit=1', true)).toBeNull();
  });
});
