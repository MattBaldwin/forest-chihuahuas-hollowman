import { ItemType } from '@fch/content';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { iconInputHash } from '../scripts/item-icons/inputs';
import { gameContent } from '../src/content';
import { ITEM_ICON_ATLAS, itemIconStyle } from '../src/items/icons/atlas';
import { ITEM_MODEL_FILES, ITEM_MODELS } from '../src/items/registry';
import { surfaceRefs } from '../src/items/model';
import manifest from '../src/assets/manifest.generated.json';

/*
 * Rendered item icons (#194, ADR 0047): every item has a model, every model has a current icon in
 * the atlas, and the atlas is small enough for a phone.
 */

const items = gameContent().all(ItemType);
const assets = manifest.assets as Record<string, { bundle: string }>;

describe('item models', () => {
  it('every item has a model, keyed by its content asset ref', () => {
    const missing = items.filter((item) => !ITEM_MODELS.has(item.asset)).map((i) => i.id);
    expect(missing).toEqual([]);
  });

  it('every model belongs to an item', () => {
    const used = new Set<string>(items.map((item) => item.asset));
    expect([...ITEM_MODELS.keys()].filter((asset) => !used.has(asset))).toEqual([]);
  });

  it('models load only items-bundle assets that exist', () => {
    for (const model of ITEM_MODELS.values()) {
      for (const ref of model.uses) {
        expect(assets[ref], `${model.asset} uses ${ref}`).toBeDefined();
        expect(assets[ref]?.bundle, `${model.asset} uses ${ref}`).toBe('items');
      }
    }
  });

  it('surface refs follow the items texture naming', () => {
    expect(surfaceRefs('leather')).toEqual([
      'textures/props/item-leather-diff',
      'textures/props/item-leather-nor',
      'textures/props/item-leather-rough',
    ]);
  });
});

describe('item icon atlas', () => {
  it('holds a current icon for every item', () => {
    const stale: string[] = [];
    for (const item of items) {
      const entry = ITEM_ICON_ATLAS.icons[item.asset];
      const model = ITEM_MODELS.get(item.asset);
      const file = ITEM_MODEL_FILES.get(item.asset);
      if (!entry || !model || !file) {
        stale.push(`${item.id}: no icon`);
        continue;
      }
      if (entry.hash !== iconInputHash({ file, uses: model.uses })) {
        stale.push(`${item.id}: icon is stale`);
      }
    }
    // Fix: `pnpm --filter @fch/client item-icons:render`.
    expect(stale).toEqual([]);
  });

  it('gives each icon its own cell inside the image', () => {
    const cells = Object.values(ITEM_ICON_ATLAS.icons).map((icon) => icon.index);
    expect(new Set(cells).size).toBe(cells.length);
    const capacity =
      ITEM_ICON_ATLAS.columns * Math.floor(ITEM_ICON_ATLAS.height / ITEM_ICON_ATLAS.cell);
    for (const cell of cells) expect(cell).toBeLessThan(capacity);
    expect(ITEM_ICON_ATLAS.columns * ITEM_ICON_ATLAS.cell).toBe(ITEM_ICON_ATLAS.width);
  });

  it('stays small enough for a phone', () => {
    // Cells hold at least 3× the largest icon the UI draws (48 CSS px) for a sharp DPR 3.
    expect(ITEM_ICON_ATLAS.cell).toBeGreaterThanOrEqual(144);
    expect(Math.max(ITEM_ICON_ATLAS.width, ITEM_ICON_ATLAS.height)).toBeLessThanOrEqual(4096);
    const file = fileURLToPath(new URL('../src/items/icons/item-icons.webp', import.meta.url));
    expect(readFileSync(file).byteLength).toBeLessThan(512 * 1024);
  });

  it('maps an icon to its cell at any display size', () => {
    const atlas = { ...ITEM_ICON_ATLAS, columns: 8, cell: 256, width: 2048, height: 512 };
    const at = (index: number) =>
      itemIconStyle('a', { ...atlas, icons: { a: { index, hash: '' } } });
    expect(at(0)).toEqual({
      backgroundImage: `url("${atlas.url}")`,
      backgroundSize: '800% 200%',
      backgroundPosition: '0% 0%',
    });
    expect(at(15)?.backgroundPosition).toBe('100% 100%');
    expect(at(9)?.backgroundPosition).toBe(`${(1 / 7) * 100}% 100%`);
    expect(itemIconStyle('missing', atlas)).toBeNull();
  });
});
