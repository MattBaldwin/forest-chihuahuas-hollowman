/**
 * The forest's timing switches (#419) read the page's start options (`pageSearch`), as every
 * switch in the game does: the menu's tests start a tab with `startWith`, and the playable build's
 * address keeps no options of its own (#412).
 */
import { afterEach, expect, it } from 'vitest';
import { farTrees, nearFirst, opaqueGrass, unshadedCover } from '../src/scenes/look-trial/flag';

afterEach(() => {
  delete (globalThis as { fchSearch?: string }).fchSearch;
});

it('reads grass, trees, order and cover from the start options, not only the address', () => {
  const all = [opaqueGrass, farTrees, nearFirst, unshadedCover];
  expect(all.map((f) => f())).toEqual([false, false, false, false]);
  (globalThis as { fchSearch?: string }).fchSearch =
    '?bench=test5&grass=opaque&trees=far&order=near&cover=unshaded';
  expect(all.map((f) => f())).toEqual([true, true, true, true]);
});
