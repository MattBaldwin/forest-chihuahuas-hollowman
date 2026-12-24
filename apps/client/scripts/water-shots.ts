/**
 * Review captures for #242 (owner: "the sound of water is everywhere but I don't know that there
 * is water … no splashing, rippling when walking through"). Every image is the real game in single
 * player, started at a shallow ford near the camp by the test launch `?kit=1&spawn=water.bank`
 * (`net/water-spawn.ts`), on Medium at native resolution, by day and by night (`?phase=night`):
 *
 * - `<device>-<phase>-bank`: standing on the bank, the stream across the view.
 * - `<device>-<phase>-wade`: walking from mid-ford (`spawn=water.ford`), held at a foot plant.
 * - `<device>-<phase>-wade-run`: sprinting from mid-ford (`spawn=water.ford`), held as a splash flies.
 *
 * `audio.json` records what the audio bridge was doing at each shot (water voices, the nearest
 * water, who is wading).
 *
 * Devices: `iphone-landscape` (iPhone 13, 844×390 CSS px at device scale 3, touch, iOS float
 * filtering emulated) and `desktop` (1600×900 @2). Full frames, never cropped.
 *
 * Build and serve the end-to-end preview first (it exposes the debug handles):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5273
 * then `pnpm --filter @fch/client water:shots -- <out dir> [base URL] [device filter]`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
const out = resolve(process.argv[2] ?? 'water-shots');
const base = process.argv[3] ?? 'http://localhost:5273';
const only = process.argv[4];
await mkdir(out, { recursive: true });

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

const DEVICES: Record<string, BrowserContextOptions & { ios?: boolean }> = {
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

/** Hold the game still (debug handle): no time passes for input, animation or effects. */
async function hold(page: Page, on: boolean): Promise<void> {
  await page.evaluate((v) => Object.assign(window, { __FCH_HOLD__: v }), on);
}

async function shoot(page: Page, name: string, settle = 2500): Promise<void> {
  await page.waitForTimeout(settle);
  await page.screenshot({ path: join(out, `${name}.png`), type: 'png', timeout: 300_000 });
  console.log(`wrote ${name}.png`);
}

/** What the audio bridge and the water are doing (water voices, waders, rings, droplets). */
async function audio(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    const w = window as unknown as { __FCH_AUDIO__?: () => unknown; __FCH_WATER__?: () => unknown };
    return { audio: w.__FCH_AUDIO__?.() ?? null, water: w.__FCH_WATER__?.() ?? null };
  });
}

/**
 * Hold `keys` until the game itself holds (`__FCH_HOLD_ON__`) on the frame its wading effects
 * count passes `above` (rings, splashes): a frame on a software GPU at native resolution can take
 * a second, longer than a stride, so only the game can catch the instant.
 */
async function wadeIn(
  page: Page,
  keys: string[],
  water: 'rings' | 'splashes',
  above: number,
): Promise<boolean> {
  await page.evaluate(
    ([w, a]) =>
      Object.assign(window, {
        __FCH_HOLD_ON__: { water: w, above: a, advance: w === 'splashes' ? 0.12 : 0 },
      }),
    [water, above] as const,
  );
  for (const k of keys) await page.keyboard.down(k);
  let held = false;
  for (let i = 0; i < 240 && !held; i++) {
    await page.waitForTimeout(250);
    held = await page.evaluate(() => (window as { __FCH_HOLD__?: boolean }).__FCH_HOLD__ === true);
  }
  await hold(page, true);
  for (const k of keys) await page.keyboard.up(k);
  return held;
}

async function enter(page: Page, phase: string, spawn: string): Promise<void> {
  await page.goto(`${base}/?kit=1&spawn=${spawn}&phase=${phase}&quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
  // Let the sky, the fog and the post stack settle; tilt the view down over the water.
  await page.waitForTimeout(8000);
  await look(page, 0, 70);
}

/**
 * The audio bridge a few seconds after the hold: the game is frozen but the sound runs on, and a
 * software-GPU frame can take a second while the frame step is capped (`MAX_FRAME_DT`), so the
 * water voices' fades lag the player until they settle.
 */
async function settledAudio(page: Page): Promise<unknown> {
  await page.waitForTimeout(6000);
  return audio(page);
}

const report: Record<string, unknown> = {};
for (const [device, options] of Object.entries(DEVICES)) {
  if (only && !device.startsWith(only)) continue;
  const { ios, ...contextOptions } = options;
  for (const phase of ['day', 'night'] as const) {
    for (const shot of ['bank', 'wade', 'wade-run'] as const) {
      const name = `${device}-${phase}-${shot}`;
      // A software-GPU frame can carry a figure past a narrow ford between two frames: try again.
      for (let attempt = 1; attempt <= 3; attempt++) {
        const context = await browser.newContext(contextOptions);
        await context.addInitScript(
          'window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;',
        );
        if (ios) await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
        const page = await context.newPage();
        page.on('pageerror', (e) => console.error(`${device}: ${e.message}`));
        let held = true;
        if (shot === 'bank') {
          await enter(page, phase, 'water.bank');
          await shoot(page, name, 4000);
          report[name] = await audio(page);
        } else {
          // From mid-ford: walk, held at the first foot plant; or sprint, held as a splash flies.
          await enter(page, phase, 'water.ford');
          held =
            shot === 'wade'
              ? await wadeIn(page, ['KeyW'], 'rings', 0)
              : await wadeIn(page, ['ShiftLeft', 'KeyW'], 'splashes', 0);
          if (held) {
            await shoot(page, name, 1500);
            report[name] = await settledAudio(page);
          }
        }
        await context.close();
        if (held) break;
        console.warn(`${name}: nothing to hold on, attempt ${attempt}`);
      }
    }
  }
}
await writeFile(join(out, 'audio.json'), JSON.stringify(report, null, 2));
await browser.close();
