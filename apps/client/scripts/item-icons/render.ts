/**
 * Renders the inventory icon atlas from the item models (#194, ADR 0047).
 *
 *   pnpm --filter @fch/client item-icons:render
 *
 * Starts the client's Vite dev server, opens the dev-only `/item-icons` page in headless Chromium
 * and renders every item in content in the icon studio. Writes:
 *
 * - `src/items/icons/item-icons.webp`: the atlas, `CELL` pixels per icon, `COLUMNS` per row;
 * - `src/items/icons/item-icons.json`: where each item's icon is, and the hash of what it was
 *   rendered from (`inputs.ts`; `tests/item-icons.test.ts` fails when it is stale);
 * - `docs/screenshots/inventory-icons/contact-sheet.jpg`: every model at 512 px, for review.
 *
 * `--preview <dir> [--only <substring>]` writes 512 px PNGs of the matching items to `<dir>`
 * instead, for iterating on a model.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import type { ItemIconPage } from '../../src/items/icons/render-page';
import { iconInputHash } from './inputs';

/** Pixels per icon in the atlas: sharp at phone DPR 3 up to about 85 CSS px. */
export const CELL = 256;
/** Icons per atlas row. */
export const COLUMNS = 8;
/** Contact sheet cell size. */
const SHEET_CELL = 512;

const CLIENT = fileURLToPath(new URL('../..', import.meta.url));
const OUT = join(CLIENT, 'src/items/icons');
const SHEET = join(CLIENT, '../../docs/screenshots/inventory-icons/contact-sheet.jpg');

const args = process.argv.slice(2);
const preview = args.includes('--preview') ? args[args.indexOf('--preview') + 1] : undefined;
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;

const decode = (url: string) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');

const server = await createServer({
  root: CLIENT,
  configFile: join(CLIENT, 'vite.config.ts'),
  server: { port: 0, strictPort: false },
  logLevel: 'warn',
});
await server.listen();
const address = server.httpServer?.address();
const port = typeof address === 'object' && address ? address.port : 5173;
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(`console: ${m.text()}`);
  });
  await page.goto(`http://localhost:${port}/item-icons`);
  await page.waitForFunction(() => window.__itemIcons !== undefined, undefined, {
    timeout: 120_000,
  });
  const { items, models } = await page.evaluate(() => {
    const p = window.__itemIcons as ItemIconPage;
    return { items: p.items, models: p.models };
  });
  const missing = items.filter((i) => !models[i.asset]);
  if (missing.length > 0 && !preview)
    throw new Error(`No model for: ${missing.map((i) => i.asset).join(', ')}`);

  const chosen = items.filter((i) => models[i.asset] && (!only || i.asset.includes(only)));
  const rendered: { asset: string; name: string; cell: string; large: string }[] = [];
  for (const item of chosen) {
    const started = Date.now();
    const [large, cell] = await page.evaluate(
      ([asset, sizes]) => (window.__itemIcons as ItemIconPage).render(asset, sizes),
      [item.asset, [SHEET_CELL, CELL]] as const,
    );
    rendered.push({ ...item, large: large as string, cell: cell as string });
    console.log(`rendered ${item.asset} (${Date.now() - started} ms)`);
  }

  if (preview) {
    await mkdir(preview, { recursive: true });
    for (const r of rendered)
      await writeFile(join(preview, `${r.asset.split('/').pop()}.png`), decode(r.large));
    console.log(`wrote ${rendered.length} preview(s) to ${preview}`);
  } else {
    const atlas = await page.evaluate(
      ([cells, columns, cell]) =>
        (window.__itemIcons as ItemIconPage).atlas(cells, columns, cell, 0.9),
      [rendered.map((r) => r.cell), COLUMNS, CELL] as const,
    );
    const sheet = await page.evaluate(
      ([cells, cell]) => (window.__itemIcons as ItemIconPage).sheet(cells, 4, cell),
      [rendered.map((r) => ({ png: r.large, label: r.name })), SHEET_CELL] as const,
    );
    const icons: Record<string, { index: number; hash: string }> = {};
    for (const [index, r] of rendered.entries()) {
      const m = models[r.asset] as { file: string; uses: readonly string[] };
      icons[r.asset] = { index, hash: iconInputHash(m) };
    }
    const rows = Math.ceil(rendered.length / COLUMNS);
    const meta = {
      cell: CELL,
      columns: COLUMNS,
      width: COLUMNS * CELL,
      height: rows * CELL,
      icons,
    };
    const webp = decode(atlas);
    await writeFile(join(OUT, 'item-icons.webp'), webp);
    await writeFile(join(OUT, 'item-icons.json'), `${JSON.stringify(meta, null, 2)}\n`);
    await mkdir(join(SHEET, '..'), { recursive: true });
    await writeFile(SHEET, decode(sheet));
    console.log(
      `atlas ${meta.width}×${meta.height}, ${rendered.length} icons, ${(webp.length / 1024).toFixed(1)} KB`,
    );
  }
} finally {
  await browser.close();
  await server.close();
}
