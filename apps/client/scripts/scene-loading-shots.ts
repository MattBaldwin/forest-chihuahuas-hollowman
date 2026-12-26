/**
 * What the player sees between tapping Single Player and the game (#353), on an iPhone upright
 * and sideways: the menu, 150 ms after the tap, and 1.5 s into the load. The CPU is slowed (4×)
 * so the load lasts long enough to catch on a desktop; the pictures are of the moment, not of its
 * length. Works on any build, so the same script shows before and after.
 *
 * Build and serve the end-to-end preview first (it exposes the debug handles):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5373
 * then `pnpm --filter @fch/client exec tsx scripts/scene-loading-shots.ts <out dir> [base URL]`.
 */
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'scene-loading-shots');
const base = args[1] ?? 'http://localhost:5373';
await mkdir(out, { recursive: true });

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const PHONE: BrowserContextOptions = {
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: IPHONE_UA,
};
const DEVICES: Record<string, BrowserContextOptions> = {
  portrait: { ...PHONE, viewport: { width: 390, height: 844 } },
  landscape: { ...PHONE, viewport: { width: 844, height: 390 } },
};
const SLOWDOWN = 4;
const MOMENTS = [
  { name: '02-tap-150ms', ms: 150 },
  { name: '03-load-1500ms', ms: 1500 },
];

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** Milliseconds since the app started loading a scene (0 while it is not). */
const loadingFor = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as {
      __FCH__: { app: { getState(): { loading: boolean } } };
      __loadStart?: number;
    };
    if (!w.__FCH__.app.getState().loading) return 0;
    w.__loadStart ??= performance.now();
    return performance.now() - w.__loadStart;
  });

for (const [device, options] of Object.entries(DEVICES)) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.goto(base);
  await page.getByTestId('age-confirm').tap();
  await page.getByTestId('menu-single-player').waitFor();
  await page.getByTestId('loading-screen').waitFor({ state: 'detached' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, `${device}-01-menu.png`) });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
  await page.getByTestId('menu-single-player').tap();
  for (const moment of MOMENTS) {
    for (;;) {
      const ms = await loadingFor(page);
      if (ms >= moment.ms) break;
      await page.waitForTimeout(10);
    }
    await page.screenshot({ path: join(out, `${device}-${moment.name}.png`) });
    console.log(`${device} ${moment.name}`);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.getByTestId('game-hud').waitFor({ timeout: 120_000 });
  await context.close();
}
await browser.close();
