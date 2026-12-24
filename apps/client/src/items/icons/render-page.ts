import { ItemType } from '@fch/content';
import { WebGLRenderer } from 'three';
import { createThreeAssetManager } from '../../assets/three-loaders';
import { gameContent } from '../../content';
import { createItemModelKit } from '../kit/kit';
import { ITEM_MODEL_FILES, ITEM_MODELS } from '../registry';
import { createStudio } from './studio';

/*
 * Dev-only page (`/item-icons`) that renders every item's model in the icon studio (#194).
 * `scripts/item-icons/render.ts` drives it in headless Chromium and writes the atlas; a person can
 * open it in a dev build to see every model large.
 */

/** Internal render size: rendered at twice the largest output, then filtered down. */
const RENDER_SIZE = 1024;

export interface ItemIconPage {
  /** Every item in content, in content order: its asset ref and display name. */
  items: { asset: string; name: string }[];
  /** Each model's file (in `items/models/`) and the asset refs it loads, by asset ref. */
  models: Record<string, { file: string; uses: readonly string[] }>;
  /**
   * The icon for `asset` as PNG data URLs, one per size (pixels square): the model in the
   * studio over the backdrop.
   */
  render(asset: string, sizes: readonly number[]): Promise<string[]>;
  /** Packs square PNG cells, row by row, into one WebP (`quality` 0..1). */
  atlas(cells: readonly string[], columns: number, cell: number, quality: number): Promise<string>;
  /** A labelled contact sheet of square PNG cells, as a JPEG. */
  sheet(
    cells: readonly { png: string; label: string }[],
    columns: number,
    cell: number,
  ): Promise<string>;
}

declare global {
  interface Window {
    __itemIcons?: ItemIconPage;
  }
}

/** The backdrop: a dark vignette, warmest where the key light falls, clear at the corners. */
export function paintBackdrop(ctx: CanvasRenderingContext2D, size: number): void {
  const g = ctx.createRadialGradient(
    size * 0.44,
    size * 0.42,
    0,
    size * 0.5,
    size * 0.5,
    size * 0.5,
  );
  // Fully transparent by the inscribed circle, so no square edge shows inside a rarity frame.
  g.addColorStop(0, 'rgba(58, 48, 40, 0.9)');
  g.addColorStop(0.45, 'rgba(30, 27, 25, 0.7)');
  g.addColorStop(0.8, 'rgba(12, 14, 17, 0.25)');
  g.addColorStop(1, 'rgba(9, 12, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
}

export async function startItemIconPage(root: HTMLElement): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(RENDER_SIZE, RENDER_SIZE);
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.style.cssText = 'width:512px;height:512px;background:#090c10';
  root.appendChild(renderer.domElement);
  const assets = createThreeAssetManager(renderer);
  const studio = createStudio(renderer);
  const items = gameContent().all(ItemType);

  const renderOne = async (asset: string, sizes: readonly number[]): Promise<string[]> => {
    const model = ITEM_MODELS.get(asset);
    if (!model) throw new Error(`No item model for ${asset}`);
    const object = await model.build(createItemModelKit(assets, model));
    const unstage = studio.stage(object, model.icon);
    renderer.render(studio.scene, studio.camera);
    unstage();

    return sizes.map((size) => compose(renderer.domElement, size));
  };

  const loadImage = (url: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('cell did not decode'));
      img.src = url;
    });

  window.__itemIcons = {
    items: items.map((i) => ({ asset: i.asset as string, name: i.name as string })),
    models: Object.fromEntries(
      [...ITEM_MODELS].map(([asset, m]) => [
        asset,
        { file: ITEM_MODEL_FILES.get(asset) as string, uses: m.uses },
      ]),
    ),
    render: renderOne,
    async atlas(cells, columns, cell, quality) {
      const rows = Math.ceil(cells.length / columns);
      const canvas = document.createElement('canvas');
      canvas.width = columns * cell;
      canvas.height = rows * cell;
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      for (const [i, url] of cells.entries())
        ctx.drawImage(await loadImage(url), (i % columns) * cell, Math.floor(i / columns) * cell);
      return canvas.toDataURL('image/webp', quality);
    },
    async sheet(cells, columns, cell) {
      const label = 40;
      const rows = Math.ceil(cells.length / columns);
      const canvas = document.createElement('canvas');
      canvas.width = columns * cell;
      canvas.height = rows * (cell + label);
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      ctx.fillStyle = '#090c10';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = '600 22px "Barlow Semi Condensed", system-ui, sans-serif';
      ctx.fillStyle = '#9aa6ae';
      ctx.textBaseline = 'middle';
      for (const [i, c] of cells.entries()) {
        const x = (i % columns) * cell;
        const y = Math.floor(i / columns) * (cell + label);
        ctx.drawImage(await loadImage(c.png), x, y);
        ctx.fillText(c.label, x + 16, y + cell + label / 2);
      }
      return canvas.toDataURL('image/jpeg', 0.92);
    },
  };
}

/** The rendered frame filtered down to `size` and laid over the backdrop, as a PNG data URL. */
function compose(frame: HTMLCanvasElement, size: number): string {
  // Filter down in halves (each step a 2×2 average), so fine detail resolves cleanly.
  let src: HTMLCanvasElement = frame;
  let edge = frame.width;
  while (edge / 2 >= size) {
    edge /= 2;
    const step = document.createElement('canvas');
    step.width = edge;
    step.height = edge;
    const c = step.getContext('2d') as CanvasRenderingContext2D;
    c.imageSmoothingQuality = 'high';
    c.drawImage(src, 0, 0, edge, edge);
    src = step;
  }
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d') as CanvasRenderingContext2D;
  paintBackdrop(ctx, size);
  // A soft dark halo under the silhouette keeps it legible on any rarity frame.
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = size * 0.035;
  ctx.shadowOffsetY = size * 0.01;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, size, size);
  return out.toDataURL('image/png');
}
