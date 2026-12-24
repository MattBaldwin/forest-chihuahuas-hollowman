/**
 * Owner-view review captures (#256). One fixed shot list that reproduces how the owner actually
 * plays: an iPhone with the real touch HUD, held upright AND sideways, by day AND by night, from
 * the default follow camera (no posed camera, no look-dev). Every visual review uses this list,
 * so no review depends on the angles a change's author chose. The shot list only grows: when the
 * owner finds something a review missed, add the shot that would have caught it.
 *
 * Build and serve the end-to-end preview first (it exposes the debug handles):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5273
 * then `pnpm --filter @fch/client owner-view:shots -- <out dir> [base URL] [device filter]`.
 */
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
const out = resolve(process.argv[2] ?? 'owner-view-shots');
const base = process.argv[3] ?? 'http://localhost:5273';
const only = process.argv[4];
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
const PHASES = ['DAY', 'NIGHT'] as const;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function holdPhase(page: Page, phase: string): Promise<void> {
  await page.evaluate((p) => {
    const game = (
      window as unknown as {
        __FCH__: {
          game: {
            setState(s: object): void;
            getState(): { phase: string };
            subscribe(f: () => void): void;
          };
        };
      }
    ).__FCH__.game;
    const hold = () => {
      if (game.getState().phase !== p) game.setState({ phase: p, phaseClock: null });
    };
    game.subscribe(hold);
    hold();
  }, phase);
}

async function move(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(2500);
  await page.screenshot({ path: join(out, `${name}.png`), type: 'png', timeout: 300_000 });
  console.log(`wrote ${name}.png`);
}

for (const [device, options] of Object.entries(DEVICES)) {
  if (only && !device.startsWith(only)) continue;
  for (const phase of PHASES) {
    const context = await browser.newContext(options);
    await context.addInitScript('window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;');
    await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(`${device}-${phase}: ${e.message}`));
    await page.goto(`${base}/?quality=medium&dynres=0`);
    await page.getByTestId('age-confirm').click();
    await page.getByTestId('display-name').fill('Ana');
    await page.getByTestId('menu-single-player').click();
    await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
    await holdPhase(page, phase);
    await page.waitForTimeout(12_000);
    const tag = `${device}-${phase.toLowerCase()}`;
    // 1. Spawn, untouched: exactly what the owner sees first.
    await shoot(page, `${tag}-01-spawn`);
    // 2. Flashlight on (held-item arm, grip and beam).
    await page.keyboard.press('KeyF');
    await shoot(page, `${tag}-02-flashlight`);
    // 3. Running away from the camera (gait, back view, forest ahead).
    await page.keyboard.down('ShiftLeft');
    await move(page, 'KeyW', 2500);
    await shoot(page, `${tag}-03-running`);
    await page.keyboard.up('ShiftLeft');
    await page.waitForTimeout(1500);
    // 4. Side profile: turn-to-move swings the body side-on to the camera.
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(900);
    await shoot(page, `${tag}-04-profile`);
    await page.keyboard.up('KeyD');
    // 5. Front: walk toward the camera (face, proportions, arms).
    await page.keyboard.down('KeyS');
    await page.waitForTimeout(1200);
    await shoot(page, `${tag}-05-front`);
    await page.keyboard.up('KeyS');
    // 6. Standing in the forest, idle (trees, ground, fog, sky share of frame).
    await move(page, 'KeyW', 6000);
    await page.waitForTimeout(1500);
    await shoot(page, `${tag}-06-forest-idle`);
    // 7. Crouched.
    await page.keyboard.down('KeyC');
    await page.waitForTimeout(800);
    await shoot(page, `${tag}-07-crouch`);
    await page.keyboard.up('KeyC');
    await context.close();
  }
}
await browser.close();
