import { describe, expect, it } from 'vitest';
import type { AssetManager } from '../src/assets/asset-manager';
import { createItemModelKit } from '../src/items/kit/kit';
import type { ItemModel } from '../src/items/model';

const model: ItemModel = { asset: 'models/items/test', uses: [], build: () => Promise.reject() };

/** The kit's detail (#341): full in the icon studio, coarser for an item on the ground. */
describe('item model kit detail', () => {
  it('is full by default: segment counts and edges as the model wrote them', () => {
    const kit = createItemModelKit({} as AssetManager, model);
    expect(kit.detail).toBe(1);
    expect(kit.segments(140, 8)).toBe(140);
    expect(kit.edge(0.0025)).toBe(0.0025);
  });

  it('scales them down for the ground, never under the minimum', () => {
    const kit = createItemModelKit({} as AssetManager, model, 0.3);
    expect(kit.segments(140, 8)).toBe(42);
    expect(kit.segments(12, 8)).toBe(8);
    expect(kit.segments(5)).toBe(3);
    expect(kit.edge(0.003)).toBeCloseTo(0.01, 10);
  });
});
