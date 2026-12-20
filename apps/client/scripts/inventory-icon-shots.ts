/**
 * Capture the inventory with every item's own icon (#194) into
 * docs/screenshots/inventory-icons/, in the real game (single player with the test kit, so the
 * pack holds one of every item in content): at 1600×900 with deviceScaleFactor 2, and on an
 * iPhone 13 at its native DPR 3 with iOS Safari's WebGL texture rules emulated
 * (tests/e2e/support/ios-webgl.ts). See docs/design/visual-quality-bar.md.
 *
 * Start the dev server first (`pnpm dev`), then run
 * `pnpm --filter @fch/client inventory-icons:shots`.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type BrowserContextOptions, type Page } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5173';
const out = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../docs/screenshots/inventory-icons',
);
await mkdir(out, { recursive: true });

// The e2e suite's iOS WebGL emulation, loaded at run time: the file is typechecked by the e2e
// package (its DOM lib), not this one.
const iosModule = '../../../tests/e2e/support/ios-webgl.ts';
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(iosModule)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function shoot(page: Page, name: string): Promise<void> {
  // Finish the screen's open transitions so the shot shows it at rest.
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 92,
    timeout: 300_000,
  });
  console.log(`wrote ${name}.jpg`);
}

async function run(
  name: string,
  options: BrowserContextOptions,
  touch: boolean,
  ios: boolean,
): Promise<void> {
  const context = await browser.newContext(options);
  if (ios) await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
  const page = await context.newPage();
  await page.goto(`${base}/?kit=1&quality=medium&dynres=0`);
  const tap = (id: string) => (touch ? page.getByTestId(id).tap() : page.getByTestId(id).click());
  await tap('age-confirm');
  await page.getByTestId('display-name').fill('Ana');
  await tap('menu-single-player');
  await page.getByTestId('game-hud').waitFor({ timeout: 180_000 });
  await page.waitForTimeout(4000);
  // A 3200×1800 frame on the CPU rasterizer can outlast Playwright's click wait; press the HUD
  // button from inside the page instead (the same handler).
  await page.evaluate(() =>
    document.querySelector<HTMLButtonElement>('[data-testid="open-inventory"]')?.click(),
  );
  await page.getByTestId('inventory-grid').waitFor();
  await page.waitForTimeout(800);
  await shoot(page, `${name}-pack`);

  // An item's details: hover on desktop, tap on the phone (its bottom sheet).
  const maul = page.locator('[data-item="item.splitting-maul"]').first();
  if (touch) await maul.tap();
  else await maul.hover();
  await page.waitForTimeout(600);
  await shoot(page, `${name}-details`);
  await context.close();
}

await run(
  'desktop',
  { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 },
  false,
  false,
);
await run('iphone13', { ...devices['iPhone 13'] }, true, true);
await browser.close();
