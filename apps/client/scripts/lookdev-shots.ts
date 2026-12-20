/**
 * Capture the look-dev screenshots into docs/screenshots/lookdev/.
 * Start the dev server first (`pnpm dev`), then run `pnpm --filter @fch/client lookdev:shots`
 * (optionally with a base URL, e.g. `-- http://localhost:5173`).
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SHOTS } from '../src/lookdev/shots';

const base = process.argv[2] ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/lookdev');
await mkdir(out, { recursive: true });
// GPU flags help headless Chromium on machines without a display; a real GPU is used when present.
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
for (const shot of Object.keys(SHOTS)) {
  // Native 2x: a 1600×900 viewport at deviceScaleFactor 2 on the Ultra preset (pixel ratio 2), with
  // the composer multisampled, gives 3200×1800 stills that are never upscaled.
  const page = await browser.newPage({
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 2,
  });
  await page.goto(`${base}/lookdev?shot=${shot}&panel=0&stats=0&quality=ultra&msaa=4`);
  await page.waitForFunction(
    () => (globalThis as { __lookdev?: { ready: boolean } }).__lookdev?.ready,
    null,
    {
      timeout: 180_000,
    },
  );
  await page.waitForTimeout(2500);
  await page.screenshot({ path: join(out, `${shot}.jpg`), type: 'jpeg', quality: 88 });
  console.log(`wrote ${shot}.jpg`);
  await page.close();
}
await browser.close();
