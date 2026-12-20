/**
 * Capture the atmosphere screenshots (#27) into docs/screenshots/atmosphere/: the look-dev camp
 * at each quality preset, in each zone ring's air, and at dusk and dawn, plus the in-game camp in
 * single player. Captured at 1600×900 and deviceScaleFactor 2 (docs/design/visual-quality-bar.md).
 * Start the dev server first (`pnpm dev`), then run `pnpm --filter @fch/client atmosphere:shots`
 * (optionally with a base URL, e.g. `-- http://localhost:5173`).
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/atmosphere');
await mkdir(out, { recursive: true });

/** From the camp towards the western (dusk) and eastern (dawn) treelines. */
const WEST = '4.5,1.7,1.5,-10,3.2,-1.5';
const EAST = '-4.5,1.7,1.5,10,3.2,1.5';

const SHOTS: Record<string, string> = {
  'preset-low': 'shot=wide&quality=low',
  'preset-medium': 'shot=wide&quality=medium',
  'preset-high': 'shot=wide&quality=high',
  'preset-ultra': 'shot=wide&quality=ultra',
  'zone-1-campground-edge': 'shot=flashlight&zone=campground-edge',
  'zone-2-whispering-pines': 'shot=flashlight&zone=whispering-pines',
  'zone-3-drowned-hollow': 'shot=flashlight&zone=drowned-hollow',
  'zone-4-bone-orchard': 'shot=flashlight&zone=bone-orchard',
  'zone-5-hollowheart': 'shot=flashlight&zone=hollowheart',
  'phase-dusk-west': `shot=wide&phase=dusk&camera=${WEST}`,
  'phase-night-west': `shot=wide&phase=night&camera=${WEST}`,
  'phase-dawn-east': `shot=wide&phase=dawn&camera=${EAST}`,
  'phase-night-east': `shot=wide&phase=night&camera=${EAST}`,
};

// GPU flags help headless Chromium on machines without a display; a real GPU is used when present.
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const VIEW = { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 };
for (const [name, query] of Object.entries(SHOTS)) {
  const page = await browser.newPage(VIEW);
  await page.goto(`${base}/lookdev?${query}&panel=0&stats=0`);
  await page.waitForFunction(
    () => (globalThis as { __lookdev?: { ready: boolean } }).__lookdev?.ready,
    null,
    { timeout: 120_000 },
  );
  await page.waitForTimeout(2500);
  await page.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 85 });
  console.log(`wrote ${name}.jpg`);
  await page.close();
}
// The game itself: single player from the main menu, at the camp. `dynres=0` pins native
// resolution (the CPU renderer used headless would otherwise trip dynamic resolution).
for (const quality of ['low', 'medium']) {
  const page = await browser.newPage(VIEW);
  await page.goto(`${base}/?quality=${quality}&dynres=0`);
  await page.getByTestId('age-confirm').click(); // the 18+ content warning (#93)
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 120_000 });
  await page.waitForTimeout(6000);
  await page.screenshot({ path: join(out, `game-camp-${quality}.jpg`), type: 'jpeg', quality: 85 });
  console.log(`wrote game-camp-${quality}.jpg`);
  await page.close();
}
await browser.close();
