import { chromium, type BrowserContextOptions, type Page } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Chihuahua recruitment review captures (#64 part b) into docs/screenshots/chihuahuas-64/:
 *
 * - `<device>-meet-<phase>.jpg`: a wild Standard in reach, with what it asks for;
 * - `<device>-name.jpg`: just recruited, the party list and the small naming prompt;
 * - `<device>-party.jpg`: named, in the party list;
 * - `<device>-follow-night.jpg`: a FOLLOW trial at night, its bar and the pointer to it.
 *
 * An iPhone upright (390×844) and sideways (844×390) at 3, with the real touch HUD, as the owner
 * plays. The test launch `?kit=1&spawn=chihuahua.<type>` needs the end-to-end preview:
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5373
 * then `pnpm --filter @fch/client chihuahua:shots -- [base URL] [device filter]`. `OUT=<dir>`
 * writes somewhere else.
 */

const args = process.argv.slice(2).filter((a) => a !== '--');
const base = args[0] ?? 'http://localhost:5373';
const only = args[1];
const out =
  process.env.OUT ??
  join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/chihuahuas-64');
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

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** Hold the authority's phase in the store (the sky follows it), as the owner-view shots do. */
async function holdPhase(page: Page, phase: string): Promise<void> {
  await page.evaluate((p) => {
    const w = window as unknown as {
      __FCH__: {
        game: {
          setState(s: object): void;
          getState(): { phase: string };
          subscribe(f: () => void): void;
        };
      };
      __CHIHUAHUA_SHOT_PHASE__?: string;
    };
    const game = w.__FCH__.game;
    const hold = () => {
      const want = w.__CHIHUAHUA_SHOT_PHASE__;
      if (want && game.getState().phase !== want) game.setState({ phase: want, phaseClock: null });
    };
    if (w.__CHIHUAHUA_SHOT_PHASE__ === undefined) game.subscribe(hold);
    w.__CHIHUAHUA_SHOT_PHASE__ = p;
    Object.assign(window, { __FCH_PHASE__: p });
    hold();
  }, phase);
}

async function shoot(page: Page, name: string, settleMs = 2500): Promise<void> {
  await page.waitForTimeout(settleMs);
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 88,
    timeout: 300_000,
  });
  console.log(`wrote ${name}.jpg`);
}

async function start(device: string, options: BrowserContextOptions, query: string) {
  const context = await browser.newContext(options);
  await context.addInitScript('window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;');
  const page = await context.newPage();
  // A full-resolution frame on the CPU rasterizer is slow: every action waits for one.
  page.setDefaultTimeout(300_000);
  page.on('pageerror', (e) => console.error(`${device}: ${e.message}`));
  await page.goto(`${base}/?kit=1&${query}&quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').tap();
  await page.getByTestId('chihuahua-methods').waitFor({ timeout: 240_000 });
  return { context, page };
}

for (const [device, options] of Object.entries(DEVICES)) {
  if (only && !device.startsWith(only)) continue;
  {
    const { context, page } = await start(device, options, 'spawn=chihuahua.standard');
    for (const phase of ['DAY', 'NIGHT']) {
      await holdPhase(page, phase);
      await shoot(page, `${device}-meet-${phase.toLowerCase()}`, 10_000);
    }
    await holdPhase(page, 'DAY');
    await page.getByTestId('recruit-method-0').tap();
    await page.getByTestId('name-prompt').waitFor();
    await shoot(page, `${device}-name`, 1500);
    await page.getByTestId('name-input').fill('Biscuit');
    await page.getByTestId('name-submit').tap();
    await page.getByTestId('name-prompt').waitFor({ state: 'detached' });
    await shoot(page, `${device}-party`, 1500);
    await context.close();
  }
  {
    const { context, page } = await start(device, options, 'spawn=chihuahua.puddle&phase=night');
    await holdPhase(page, 'NIGHT');
    await page.getByTestId('recruit-method-0').tap();
    await page.getByTestId('trial-pointer-label').waitFor();
    await shoot(page, `${device}-follow-night`, 4000);
    await context.close();
  }
}
await browser.close();
