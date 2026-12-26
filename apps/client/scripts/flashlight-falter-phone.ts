/**
 * A failing flashlight on the owner's phone (#380): the owner-view iPhone (`owner-view-shots`),
 * held upright and sideways, with the real touch HUD and the default follow camera, playing
 * Test starts → Failing flashlight (night one, 75 s of light). For each way up:
 *
 * - stills (native, 3×): full, as it turns low; faltering half way through its last minute,
 *   between dips; in a dip; near the end and in its last second, between dips; and dead, after
 *   the sim switched it off (`STILLS_ONLY=1`: these alone);
 * - a film of its last 10 s and the dark after, rendered frame by frame at 30 fps, so a software
 *   renderer drops nothing. It is drawn at 2× (`FILM_DSF`), which a software renderer gets
 *   through in a sensible time, from a second playthrough. `FILM_SECONDS` sets its length
 *   before the light goes out (0: the dark alone).
 *
 * How: once the light turns low, the single-player sim is paused (the battery stops) and the page
 * clock is Playwright's, run 1/30 s a frame. The falter clock (`__FCH_FALTER_CLOCK__`, debug
 * builds) is set to each moment shown, so every frame is exactly what the game draws at that
 * point of the light's last stretch. For the end, the sim runs on (with no frames drawn) until it
 * switches the light off; the dark is drawn from there. The player stands at camp.
 *
 * Build and serve the end-to-end preview first (debug handles and the test kit):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5373
 * then `pnpm --filter @fch/client exec tsx scripts/flashlight-falter-phone.ts <out dir> [base URL]
 * [portrait|landscape]`. `REDUCED=1` renders with reduced motion on. Needs ffmpeg (or `FFMPEG`).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'flashlight-falter-phone');
const base = args[1] ?? 'http://localhost:5373';
const only = args[2];
const reduced = process.env.REDUCED === '1';
const tag = reduced ? '-reduced' : '';
await mkdir(out, { recursive: true });

const FPS = 30;
/** The film: its last this many seconds, then this much dark. */
const LAST = Number(process.env.FILM_SECONDS ?? 10);
const DARK = 2;
const PHONE: BrowserContextOptions = {
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  reducedMotion: reduced ? 'reduce' : 'no-preference',
};
const DEVICES: Record<string, BrowserContextOptions> = {
  portrait: { ...PHONE, viewport: { width: 390, height: 844 } },
  landscape: { ...PHONE, viewport: { width: 844, height: 390 } },
};

interface Falter {
  s: number;
  line: number;
  steady: number;
  level: number;
  clock: number;
}
interface Light {
  on: boolean;
  low: boolean;
  falter: Falter | null;
}
const light = (page: Page): Promise<Light> =>
  page.evaluate(() => {
    const w = window as unknown as {
      __FCH_FIGURES__: () => { local: boolean; falter: Falter | null }[];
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
    return { on: l?.on === true, low: l?.low === true, falter: drawn?.falter ?? null };
  });

async function until(page: Page, ok: (l: Light) => boolean, what: string, ms = 120_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (ok(await light(page))) return;
    await page.waitForTimeout(250);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Draw one frame at falter clock `clock` (sim seconds), or with the falter clock let go. */
async function frame(page: Page, clock: number | null): Promise<void> {
  await page.evaluate((c) => {
    const w = window as { __FCH_FALTER_CLOCK__?: number };
    if (c === null) delete w.__FCH_FALTER_CLOCK__;
    else w.__FCH_FALTER_CLOCK__ = c;
  }, clock);
  await page.clock.runFor(1000 / FPS);
}

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** A phone playing the start until its light turns low; then the sim is paused, the clock ours. */
async function playUntilLow(device: string, options: BrowserContextOptions) {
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
  await until(page, (l) => l.falter !== null, 'the light to turn low');
  await page.evaluate(() => {
    const w = window as unknown as {
      __FCH_SESSION__: { setPaused(p: boolean): boolean };
      __FCH_PHASE__?: string;
    };
    w.__FCH_SESSION__.setPaused(true);
    w.__FCH_PHASE__ = 'NIGHT'; // a review capture: keep drawing while paused (it is night)
  });
  await page.clock.install();
  await page.clock.runFor(200);
  const at = (await light(page)).falter!;
  return {
    context,
    page,
    line: at.line,
    /** The falter clock at which it is `s` seconds into its last stretch. */
    clockAt: (s: number) => at.clock + (s - at.s),
  };
}

/** Let the sim run on, nothing drawn, until it switches the light off. */
async function runOut(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __FCH_SESSION__: { setPaused(p: boolean): boolean } };
    delete (w as { __FCH_FALTER_CLOCK__?: number }).__FCH_FALTER_CLOCK__;
    w.__FCH_SESSION__.setPaused(false);
  });
  await until(page, (l) => !l.on, 'the light to go out');
  // Paused again: the dark is drawn slowly, and the night must not run on to dawn meanwhile.
  await page.evaluate(() =>
    (
      window as unknown as { __FCH_SESSION__: { setPaused(p: boolean): boolean } }
    ).__FCH_SESSION__.setPaused(true),
  );
}

type Still = (page: Page, name: string) => Promise<void>;
/** The film's density: lower than the stills' native 3×, so a software renderer gets through it. */
const FILM_DSF = Number(process.env.FILM_DSF ?? 2);

for (const [device, options] of Object.entries(DEVICES)) {
  if (only && device !== only) continue;
  const still: Still = async (page, name) => {
    const l = await light(page);
    await page.screenshot({
      path: join(out, `${device}-night-${name}${tag}.png`),
      timeout: 300_000,
    });
    console.log(`${device} ${name}: ${JSON.stringify(l)}`);
  };
  // Stills, at the phone's own density (`FILM_ONLY=1` skips them).
  if (process.env.FILM_ONLY !== '1') {
    const { context, page, line, clockAt } = await playUntilLow(device, options);
    // Full: its look the moment it turns low, at brightness 1 before the stutter. (Taken live,
    // a slow screenshot on a slow machine can land well into the low stretch.)
    for (let i = 0; i < FPS / 2; i++) await frame(page, clockAt(0.05));
    await still(page, '01-start');
    // Faltering, half way through its last minute, between dips.
    for (let i = 0; i < FPS / 2; i++) await frame(page, clockAt(line / 2));
    await still(page, '02-falter');
    // In a dip: the first one from two thirds of the way.
    for (let s = (line * 2) / 3; s < line; s += 1 / FPS) {
      await frame(page, clockAt(s));
      const f = (await light(page)).falter;
      if (f && f.level < 0.75 * f.steady) {
        await frame(page, clockAt(s));
        await still(page, '02-dip');
        break;
      }
    }
    // Near the end, between dips: the first frame from 2 s left that is not in one.
    for (let s = line - 2; s < line; s += 1 / FPS) {
      await frame(page, clockAt(s));
      const f = (await light(page)).falter;
      if (f && f.level === f.steady) {
        for (let i = 0; i < 2; i++) await frame(page, clockAt(s)); // settled at that moment
        await still(page, '03-end');
        break;
      }
    }
    // Its last second, between dips.
    for (let s = line - 1; s < line; s += 1 / FPS) {
      await frame(page, clockAt(s));
      const f = (await light(page)).falter;
      if (f && f.level === f.steady) {
        for (let i = 0; i < 2; i++) await frame(page, clockAt(s));
        await still(page, '03-last');
        break;
      }
    }
    await runOut(page);
    for (let i = 0; i < FPS; i++) await frame(page, null);
    await still(page, '04-dead');
    await context.close();
  }
  if (process.env.STILLS_ONLY === '1') continue;
  // The film: its last 10 s, frame by frame, then the dark.
  const { context, page, line, clockAt } = await playUntilLow(device, {
    ...options,
    deviceScaleFactor: FILM_DSF,
  });
  const frames = join(out, `.frames-${device}${tag}`);
  await rm(frames, { recursive: true, force: true });
  await mkdir(frames, { recursive: true });
  let n = 0;
  const shoot = () =>
    page.screenshot({
      path: join(frames, `${String(n++).padStart(5, '0')}.jpg`),
      type: 'jpeg',
      quality: 92,
      timeout: 300_000,
    });
  for (let i = 0; i < LAST * FPS; i++) {
    await frame(page, clockAt(line - LAST + i / FPS));
    await shoot();
  }
  await runOut(page);
  for (let i = 0; i < DARK * FPS; i++) {
    await frame(page, null);
    await shoot();
  }
  await context.close();
  execFileSync(
    process.env.FFMPEG ?? 'ffmpeg',
    [
      '-y',
      '-framerate',
      String(FPS),
      '-i',
      join(frames, '%05d.jpg'),
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '21',
      '-preset',
      'slow',
      '-movflags',
      '+faststart',
      join(out, `falter-phone-${device}${tag}.mp4`),
    ],
    { stdio: 'inherit' },
  );
  await rm(frames, { recursive: true, force: true });
}
await browser.close();
