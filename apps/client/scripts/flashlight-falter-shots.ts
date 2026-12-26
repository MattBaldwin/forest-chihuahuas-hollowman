/**
 * Owner-view captures of a failing flashlight (#380), on the owner-view phone (`owner-view-shots`:
 * an iPhone with the real touch HUD, upright and sideways) from the default follow camera. Test
 * starts → Failing flashlight: night one with 75 s of light. Four moments, as the game plays
 * them in real time: as play starts (full, before it turns low), faltering half way through its
 * last minute, near the end, and dead. Each shot's light (`low`, and the drawn beam brightness
 * `beamLevel`, read as the shot starts) is printed with it.
 *
 * Build and serve the end-to-end preview first (debug handles and the test kit):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5373
 * then `pnpm --filter @fch/client exec tsx scripts/flashlight-falter-shots.ts <out dir> [base URL]`.
 */
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'flashlight-falter-shots');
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

interface Light {
  on: boolean | null;
  low: boolean;
  level: number | null;
}
const light = (page: Page): Promise<Light> =>
  page.evaluate(() => {
    const w = window as unknown as {
      __FCH_FIGURES__: () => { local: boolean; beamLevel: number }[];
      __FCH_SESSION__: {
        welcome?: { entityId: number };
        mirror: {
          get(id: number): { player?: { light?: { on: boolean; low?: true } } } | undefined;
        };
      };
    };
    const s = w.__FCH_SESSION__;
    const id = s.welcome?.entityId;
    const l = id === undefined ? undefined : s.mirror.get(id)?.player?.light;
    const drawn = w.__FCH_FIGURES__().find((f) => f.local);
    return { on: l?.on ?? null, low: l?.low === true, level: drawn?.beamLevel ?? null };
  });

async function until(page: Page, ok: (l: Light) => boolean, timeoutMs: number): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (ok(await light(page))) return;
    await page.waitForTimeout(250);
  }
  throw new Error('timed out waiting for the flashlight');
}

async function shoot(page: Page, name: string): Promise<void> {
  const l = await light(page);
  await page.screenshot({ path: join(out, `${name}.png`), type: 'png', timeout: 300_000 });
  console.log(`wrote ${name}.png (light ${JSON.stringify(l)})`);
}

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
for (const [device, options] of Object.entries(DEVICES)) {
  const context = await browser.newContext(options);
  await context.addInitScript('window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;');
  await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`${device}: ${e.message}`));
  await page.goto(`${base}/?quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-test-starts').click();
  await page.getByTestId('test-start-failing-flashlight').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
  await page.getByTestId('loading-screen').waitFor({ state: 'hidden', timeout: 240_000 });
  // 1. As play starts: full on a phone, which loads well inside the start's 15 s before it turns
  // low; a software renderer can take longer, and the printed light says which.
  await shoot(page, `${device}-night-01-start`);
  // 2. Faltering, half way through its last minute (it turns low 15 s in): dimmed, flickering.
  await until(page, (l) => l.low, 60_000);
  await page.waitForTimeout(28_000);
  await shoot(page, `${device}-night-02-falter`);
  // 3. Near the end: dim, with a falter dip if one lands on the frame.
  await until(page, (l) => (l.level ?? 1) < 0.45 || l.on === false, 60_000);
  await shoot(page, `${device}-night-03-end`);
  // 4. Out: the dark it leaves.
  await until(page, (l) => l.on === false, 60_000);
  await page.waitForTimeout(1_500);
  await shoot(page, `${device}-night-04-dead`);
  await context.close();
}
await browser.close();
