/**
 * Bakes the forest's foliage card atlases (#259): the leaf clusters, needle sprays, bare twigs and
 * undergrowth that `src/scenes/forest/` hangs on 3D branches.
 *
 *   pnpm assets:fetch                                  (the CC0 Poly Haven plant scans it cuts up)
 *   pnpm --filter @fch/client forest-cards:bake        (writes assets-src/core/textures/forest-*.png)
 *   pnpm assets:optimize --only core/textures/forest-  (KTX2)
 *
 * Hardwood leaf clusters are drawn here (no scan of an oak, maple or beech exists under CC0):
 * leaf outlines with veins and shading, many to a cluster, layered back to front so a card has
 * depth of its own. Needles, ferns, grass and herbs are cut from scans.
 *
 * Colour and alpha are written separately: colour bleeds outwards under the transparent pixels, so
 * mipmaps never pull a dark or white fringe into the edges. Deterministic: a seeded generator.
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { bakeInPage } from './page';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const SOURCES = join(ROOT, 'assets-src/.sources/forest');
const out = resolve(process.argv[2] ?? join(ROOT, 'assets-src/core/textures'));
// The PNG codec the asset pipeline already uses (the browser's canvas premultiplies alpha).
const { PNG } = createRequire(join(ROOT, 'tools/optimize-assets/package.json'))('pngjs') as {
  PNG: {
    new (o: { width: number; height: number }): { data: Buffer };
    sync: {
      read(b: Buffer): { data: Buffer; width: number; height: number };
      write(p: unknown): Buffer;
    };
  };
};

const SCANS = {
  fern: ['fern_02_diff_1k.jpg', 'fern_02_alpha_1k.png'],
  nettle: ['nettle_plant_diff_1k.jpg', 'nettle_plant_alpha_1k.png'],
  fir: ['fir_sapling_medium_twigs_diff_1k.jpg', 'fir_sapling_medium_twigs_alpha_1k.png'],
  pine: ['pine_tree_01_twig_diff_1k.jpg', 'pine_tree_01_twig_alpha_1k.png'],
  grass: ['grass_medium_01_diff_1k.jpg', 'grass_medium_01_alpha_1k.png'],
  cordate: ['shrub_03_diff_1k.jpg', 'shrub_03_alpha_1k.png'],
} as const;

const dataUrl = async (file: string) =>
  `data:image/${file.endsWith('png') ? 'png' : 'jpeg'};base64,${(await readFile(join(SOURCES, file))).toString('base64')}`;

const scans: Record<string, [string, string]> = {};
for (const [name, [diff, alpha]] of Object.entries(SCANS))
  scans[name] = [await dataUrl(diff), await dataUrl(alpha)];

/** Tiling surfaces: the albedo is regraded in the page, the normal map ships as scanned. */
const SURFACES = {
  moss: ['forest_leaves_02_diffuse_1k.jpg', 'forest_leaves_02_nor_gl_1k.jpg', 'forest-floor-moss'],
  litter: ['forest_leaves_03_diff_1k.jpg', 'forest_leaves_03_nor_gl_1k.jpg', 'forest-floor-litter'],
  ash: ['burned_ground_01_diff_1k.jpg', 'burned_ground_01_nor_gl_1k.jpg', 'forest-floor-ash'],
  bark: ['bark_brown_02_diff_1k.jpg', 'bark_brown_02_nor_gl_1k.jpg', 'forest-bark'],
} as const;
const surfaces: Record<string, string> = {};
await mkdir(join(out, 'props'), { recursive: true });
for (const [name, [diff, normal, output]] of Object.entries(SURFACES)) {
  surfaces[name] = await dataUrl(diff);
  await copyFile(join(SOURCES, normal), join(out, 'props', `${output}-nor.jpg`));
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addInitScript('window.__name = (f) => f;');
  await page.goto('about:blank');
  await page.evaluate('window.__name = (f) => f;');
  const baked = await page.evaluate(bakeInPage, { scans, surfaces });
  await mkdir(out, { recursive: true });
  for (const [name, { color, alpha }] of Object.entries(baked)) {
    const c = PNG.sync.read(Buffer.from(color.split(',')[1]!, 'base64'));
    const a = alpha ? PNG.sync.read(Buffer.from(alpha.split(',')[1]!, 'base64')) : null;
    const png = new PNG({ width: c.width, height: c.height });
    for (let i = 0; i < c.data.length; i += 4) {
      png.data[i] = c.data[i]!;
      png.data[i + 1] = c.data[i + 1]!;
      png.data[i + 2] = c.data[i + 2]!;
      png.data[i + 3] = a ? a.data[i]! : 255;
    }
    await writeFile(join(out, `${name}.png`), PNG.sync.write(png));
    console.log(`wrote ${name}.png`);
  }
} finally {
  await browser.close();
}
