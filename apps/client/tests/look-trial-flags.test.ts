import { afterEach, expect, it, vi } from 'vitest';
import { farTrees, nearFirst, opaqueGrass, plainNear } from '../src/scenes/look-trial/flag';

afterEach(() => {
  delete (globalThis as { fchSearch?: string }).fchSearch;
  vi.unstubAllGlobals();
});
const all = () => [plainNear(), opaqueGrass(), nearFirst(), farTrees()];

it('has its switches where a test started from the menu puts them, not only in the address', () => {
  vi.stubGlobal('location', { search: '?look=trial' });
  expect(all()).toEqual([false, false, false, false]);
  const asked = '?look=trial&fade=off&grass=opaque&order=near&trees=far';
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => (key === 'fch.startWith' ? asked : null),
  });
  expect(all()).toEqual([true, true, true, true]);
  // A page around the game has the last word.
  (globalThis as { fchSearch?: string }).fchSearch = '?trees=far';
  expect(all()).toEqual([false, false, false, true]);
});

it('still reads the address where there is nothing else', () => {
  vi.stubGlobal('location', { search: '?order=near' });
  expect(all()).toEqual([false, false, true, false]);
});
