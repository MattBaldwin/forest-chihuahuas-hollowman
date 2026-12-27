/**
 * Review captures for #254 (owner feedback: in portrait the follow camera framed the sky, and the
 * HUD ran under the player and the stick). Every image comes from the real game: single player
 * from the main menu, at the **default follow camera** (no look input), with the touch HUD
 * showing, on an iPhone 13 held upright and turned sideways, in daylight and at night, at camp
 * and out in the forest (docs/design/visual-quality-bar.md, rule 8).
 *
 * Devices: iPhone 13, 390×844 and 844×390 CSS px at device scale 3, touch (`hasTouch`,
 * `isMobile`), with iOS Safari's float-texture filtering emulated
 * (`tests/e2e/support/ios-webgl.ts`). Full frames at native resolution, never cropped.
 *
 * Build and serve the end-to-end preview first (it exposes the debug handles):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5273
 * then `pnpm --filter @fch/client portrait:shots -- <out dir> [base URL] [device filter]`.
 */
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
// pnpm passes the `--` separator through.
const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'portrait-shots');
const base = args[1] ?? 'http://localhost:5273';
const only = args[2];
await mkdir(out, { recursive: true });

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

const PHONE: BrowserContextOptions = {
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: IPHONE_UA,
};
const DEVICES: Record<string, BrowserContextOptions> = {
  'iphone-portrait': { ...PHONE, viewport: { width: 390, height: 844 } },
  'iphone-landscape': { ...PHONE, viewport: { width: 844, height: 390 } },
};
const PHASES = ['DAY', 'NIGHT'] as const;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** Hold the client's phase (the sky, fog and lights ease over 8 s). */
async function holdPhase(page: Page, phase: string): Promise<void> {
  await page.evaluate((want) => {
    const w = window as unknown as {
      __FCH__: {
        game: {
          setState(p: object): void;
          getState(): { phase: string; tick: number; phaseClock: { phase: string } | null };
          subscribe(f: (s: { phase: string }) => void): void;
        };
      };
      __portraitShotsPhase?: string;
    };
    const game = w.__FCH__.game;
    const first = w.__portraitShotsPhase === undefined;
    w.__portraitShotsPhase = want;
    const hold = () => {
      const p = w.__portraitShotsPhase!;
      // With a real clock (#296 round 4: the card always reads "Night 3 / 2:41 until dawn"),
      // held at day 3 with 2:41 left whenever the server's own clock disagrees.
      const st = game.getState();
      if (st.phase !== p || st.phaseClock?.phase !== p) {
        const now = st.tick * 50;
        const clock = {
          phase: p,
          day: 3,
          startedAtMs: now - 60_000,
          endsAtMs: now + 161_000,
          days: 10,
        };
        game.setState({ phase: p, phaseClock: clock });
      }
    };
    if (first) game.subscribe(hold);
    hold();
  }, phase);
}

/**
 * Turn the view by `dx` mouse counts, as a locked pointer would. Plain mouse events, not pointer
 * events, so the touch controls stay up. Turning only: the pitch stays at rest.
 */
async function turn(page: Page, dx: number): Promise<void> {
  await page.evaluate((x) => {
    const canvas = document.querySelector('canvas');
    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => canvas,
    });
    document.dispatchEvent(new Event('pointerlockchange'));
    const steps = 10;
    for (let i = 0; i < steps; i++) {
      const e = new MouseEvent('mousemove', { bubbles: true });
      Object.defineProperty(e, 'movementX', { value: x / steps });
      Object.defineProperty(e, 'movementY', { value: 0 });
      document.dispatchEvent(e);
    }
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => null });
    document.dispatchEvent(new Event('pointerlockchange'));
  }, dx);
}

/**
 * Walk forward for `ms` with the on-screen joystick, held the way a thumb holds it (real touch
 * events through CDP). Keys did nothing here: the game reads movement keys only under a pointer
 * lock, which a headless touch device never takes, so the "forest" shots stayed at camp (#277).
 */
async function walk(page: Page, ms: number): Promise<void> {
  const box = await page.getByTestId('touch-stick').boundingBox();
  if (!box) throw new Error('no touch stick: the touch HUD is not showing');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = box.width / 2;
  const cdp = await page.context().newCDPSession(page);
  const at = (x: number, y: number) => [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(cx, cy) });
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at(cx, cy - (r * i) / 6),
    });
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(2500);
  // Wake the quiet HUD (the XP bar fades after 4 s without change; a slow software-rendered
  // capture can outlast that), so its layout is in shot.
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F13' })));
  await page.addStyleTag({ content: '[data-testid="xp-bar"] { opacity: 1 !important; }' });
  await page.waitForTimeout(600);
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 92,
    timeout: 300_000,
  });
  console.log(`wrote ${name}.jpg`);
}

for (const [device, options] of Object.entries(DEVICES)) {
  if (only && !device.startsWith(only)) continue;
  const context = await browser.newContext(options);
  await context.addInitScript('window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;');
  await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`${device}: ${e.message}`));
  await page.goto(`${base}/?quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
  for (const phase of PHASES) {
    await holdPhase(page, phase);
    await page.waitForTimeout(10_000);
    await shoot(page, `${device}-${phase.toLowerCase()}-camp`);
    // Turned round to face the tent and the fire.
    await turn(page, 1800);
    await shoot(page, `${device}-${phase.toLowerCase()}-camp-fire`);
    await turn(page, -1800);
  }
  // Out into the forest, away from the fire, then the same two phases.
  await walk(page, 12_000);
  for (const phase of [...PHASES].reverse()) {
    await holdPhase(page, phase);
    await page.waitForTimeout(10_000);
    await shoot(page, `${device}-${phase.toLowerCase()}-forest`);
  }
  await context.close();
}
await browser.close();
