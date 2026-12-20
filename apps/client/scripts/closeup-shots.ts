/**
 * Review captures for #211 (owner feedback: the player close-up on iPhone portrait). Every image
 * comes from the real game, not look-dev: single player from the main menu, at night (the
 * authoritative phase is held at NIGHT on the client for the capture only, so the sky, fog and
 * lights are the night's), the flashlight on, by the campfire and out in the forest.
 *
 * Devices:
 * - `iphone-portrait`: iPhone 13/15, 390×844 CSS px at device scale 3, touch, with iOS Safari's
 *   float-texture filtering emulated (`tests/e2e/support/ios-webgl.ts`).
 * - `iphone-landscape`: the same phone turned, 844×390 @3.
 * - `desktop`: 1600×900 @2 (docs/design/visual-quality-bar.md).
 * Every capture is a full frame at the device's native resolution, never cropped and scaled.
 *
 * Build and serve the end-to-end preview first (it exposes the debug handles):
 *   pnpm --filter @fch/client exec vite build --outDir dist-e2e  (with VITE_DEBUG_HANDLES=true)
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5273
 * then `pnpm --filter @fch/client closeup:shots -- <out dir> [base URL] [device filter]`.
 */
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

// The end-to-end suite's iOS emulation, loaded by path (the client's typecheck stays out of it).
const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
const out = resolve(process.argv[2] ?? 'closeup-shots');
const base = process.argv[3] ?? 'http://localhost:5273';
const only = process.argv[4];
await mkdir(out, { recursive: true });

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

const DEVICES: Record<string, BrowserContextOptions & { ios?: boolean }> = {
  'iphone-portrait': {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: IPHONE_UA,
    ios: true,
  },
  'iphone-landscape': {
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: IPHONE_UA,
    ios: true,
  },
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 },
};

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** Turn the view by `dx`/`dy` mouse counts, as a locked pointer would (capture only). */
async function look(page: Page, dx: number, dy: number): Promise<void> {
  await page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector('canvas');
      Object.defineProperty(document, 'pointerLockElement', {
        configurable: true,
        get: () => canvas,
      });
      document.dispatchEvent(new Event('pointerlockchange'));
      // Small steps: the look handler may clamp a single large movement.
      const steps = 10;
      for (let i = 0; i < steps; i++) {
        const e = new MouseEvent('mousemove', { bubbles: true });
        Object.defineProperty(e, 'movementX', { value: x! / steps });
        Object.defineProperty(e, 'movementY', { value: y! / steps });
        document.dispatchEvent(e);
      }
    },
    [dx, dy],
  );
}

async function walk(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

/**
 * The closest gameplay framing: the boom held short, as a tree or wall behind the player pulls
 * the camera in (metres from the shoulder point).
 */
const CLOSE_BOOM = 1.4;

/** Hold the camera boom at `metres` (a debug handle of review builds), or release it. */
async function boom(page: Page, metres: number | null): Promise<void> {
  await page.evaluate((m) => {
    (window as unknown as { __FCH_CAMERA_BOOM__?: number }).__FCH_CAMERA_BOOM__ = m ?? undefined;
  }, metres);
}

async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(3000);
  await page.screenshot({ path: join(out, `${name}.png`), type: 'png', timeout: 300_000 });
  console.log(`wrote ${name}.png`);
}

for (const [device, options] of Object.entries(DEVICES)) {
  if (only && !device.startsWith(only)) continue;
  const { ios, ...contextOptions } = options;
  const context = await browser.newContext(contextOptions);
  // The game's GPU lighting path on the software rasterizer, as a phone's GPU gets it.
  // tsx names functions through a `__name` helper the page lacks.
  await context.addInitScript('window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;');
  if (ios) await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`${device}: ${e.message}`));
  // Medium: what a phone with a GPU starts on. `dynres=0` pins native resolution.
  await page.goto(`${base}/?quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
  // Hold the client's phase at NIGHT (the sky eases over 8 s).
  await page.evaluate(() => {
    const game = (
      window as unknown as {
        __FCH__: {
          game: {
            setState(p: object): void;
            getState(): { phase: string };
            subscribe(f: (s: { phase: string }) => void): void;
          };
        };
      }
    ).__FCH__.game;
    const hold = () => {
      if (game.getState().phase !== 'NIGHT') game.setState({ phase: 'NIGHT', phaseClock: null });
    };
    game.subscribe(hold);
    hold();
  });
  await page.waitForTimeout(12_000);
  // By the campfire: the view swung round so the fire is beside the player.
  await look(page, 0, 40);
  await shoot(page, `${device}-campfire`);
  await boom(page, CLOSE_BOOM);
  await shoot(page, `${device}-campfire-close`);
  await boom(page, null);
  await look(page, 900, 0);
  await shoot(page, `${device}-campfire-b`);
  // Out into the forest, away from the fire.
  await walk(page, 'KeyW', 5000);
  await shoot(page, `${device}-forest`);
  await boom(page, CLOSE_BOOM);
  await shoot(page, `${device}-forest-close`);
  await boom(page, null);
  await context.close();
}
await browser.close();
