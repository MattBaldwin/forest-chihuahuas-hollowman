import atlasUrl from './item-icons.webp';
import atlas from './item-icons.json';

/*
 * The rendered item icons (#194, ADR 0047): one build-time studio render per item model, packed
 * into a single WebP atlas. `pnpm --filter @fch/client item-icons:render` writes both files; a
 * test fails when an item's model, its textures or the studio changed without a re-render.
 */

export interface ItemIconAtlas {
  readonly url: string;
  /** Edge of one cell in the atlas, in image pixels. */
  readonly cell: number;
  readonly columns: number;
  readonly width: number;
  readonly height: number;
  readonly icons: Readonly<Record<string, { readonly index: number; readonly hash: string }>>;
}

export const ITEM_ICON_ATLAS: ItemIconAtlas = { url: atlasUrl, ...atlas };

/**
 * The CSS that draws `asset`'s icon to fill its element at any size (percentages, so a stylesheet
 * can size the icon to its cell), or `null` when the atlas has no icon for it (the caller then
 * falls back to the item's line icon).
 */
export function itemIconStyle(
  asset: string,
  source: ItemIconAtlas = ITEM_ICON_ATLAS,
): { backgroundImage: string; backgroundSize: string; backgroundPosition: string } | null {
  const entry = source.icons[asset];
  if (!entry) return null;
  const columns = source.columns;
  const rows = Math.round(source.height / source.cell);
  const column = entry.index % columns;
  const row = Math.floor(entry.index / columns);
  const at = (i: number, n: number) => (n > 1 ? (i / (n - 1)) * 100 : 0);
  return {
    backgroundImage: `url("${source.url}")`,
    backgroundSize: `${columns * 100}% ${rows * 100}%`,
    backgroundPosition: `${at(column, columns)}% ${at(row, rows)}%`,
  };
}

/** Starts fetching the atlas so the first open of the inventory shows icons at once. */
export function preloadItemIcons(): void {
  if (typeof Image === 'undefined') return;
  const image = new Image();
  image.decoding = 'async';
  image.src = ITEM_ICON_ATLAS.url;
}
