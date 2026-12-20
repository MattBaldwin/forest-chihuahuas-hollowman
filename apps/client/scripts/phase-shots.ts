/**
 * Capture the day/night phase screenshots (#29) into docs/screenshots/day-night/: the look-dev
 * forest from one camera in each phase, then the game itself in single player as its real clock
 * reaches each phase (no shortcut: the authoritative sim runs the whole first day, about 18 min).
 * Captured at 1600×900 and deviceScaleFactor 2 (docs/design/visual-quality-bar.md).
 * Start the dev server first (`pnpm dev`), then run `pnpm --filter @fch/client phase:shots`
 * (optionally with a base URL, e.g. `-- http://localhost:5173`; add `lookdev` to skip the game).
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5173';
const lookdevOnly = process.argv.includes('lookdev');
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/day-night');
await mkdir(out, { recursive: true });

const PHASES = ['DAY', 'DUSK', 'NIGHT', 'DAWN'] as const;
/** Out from the camp into the forest, with the look-dev tent and chihuahua behind the camera. */
const FOREST = '1.5,1.7,-1.5,12,2.6,-12';
/** The sky eases between phases over 8 s of sim time (`Atmosphere.catchUp`); wait past it. */
const SETTLE_MS = 10_000;

// GPU flags help headless Chromium on machines without a display; a real GPU is used when present.
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const VIEW = { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 };

async function shoot(page: Page, name: string): Promise<void> {
  // A 3200×1800 frame on the CPU rasterizer can take well over Playwright's default 30 s.
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 85,
    timeout: 300_000,
  });
  console.log(`wrote ${name}.jpg`);
}

for (const phase of PHASES) {
  const page = await browser.newPage(VIEW);
  await page.goto(`${base}/lookdev?shot=wide&phase=${phase}&camera=${FOREST}&panel=0&stats=0`);
  await page.waitForFunction(
    () => (globalThis as { __lookdev?: { ready: boolean } }).__lookdev?.ready,
    null,
    { timeout: 120_000 },
  );
  await page.waitForTimeout(2500);
  await shoot(page, `lookdev-${phase.toLowerCase()}`);
  await page.close();
}

if (!lookdevOnly) {
  // The game: single player from the main menu, at the camp. `dynres=0` pins native resolution.
  const page = await browser.newPage(VIEW);
  await page.goto(`${base}/?quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click(); // the 18+ content warning (#93)
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 120_000 });
  const hudPhase = () => page.getByTestId('phase').getAttribute('data-phase');
  for (const phase of PHASES) {
    // Single player's first day lasts 10 min, then dusk 2.5 min and night 4.5 min.
    await page.waitForFunction(
      (p) => document.querySelector('[data-testid="phase"]')?.getAttribute('data-phase') === p,
      phase,
      { timeout: 15 * 60_000, polling: 1000 },
    );
    await page.waitForTimeout(SETTLE_MS);
    if ((await hudPhase()) !== phase) throw new Error(`${phase} ended before its capture`);
    await shoot(page, `game-${phase.toLowerCase()}`);
    // A second frame a few seconds on: the camp's scripted players wander, and one can walk
    // between the camera and the local player.
    await page.waitForTimeout(6000);
    if ((await hudPhase()) === phase) await shoot(page, `game-${phase.toLowerCase()}-b`);
  }
  await page.close();
}
await browser.close();
