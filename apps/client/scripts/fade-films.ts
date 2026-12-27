/**
 * The fade trial's films (#339): today's see-through fade and the dithered one
 * (`?ghost=dither`) at the same moments, for a blind comparison. An iPhone 13 at its real pixel
 * density (3×), upright and sideways, on Low and Medium, on the sparring ground (`?spar=1`):
 *
 * - `enemy`: the duelist fading as it stands 2 m in front of the camera (the fade driven by
 *   `__FCH_COMBAT__.fade`, on the presenter's curve);
 * - `downed`: the sparring teen's own fade once it is down, caught the frame it starts.
 *
 * The game is held (`__FCH_HOLD__`) and stepped 1/30 s a frame (`__FCH_COMBAT__.step`), so both
 * methods show exactly the same instant, pose and camera; only the fade differs. The camera turns
 * 12° round the subject over each film, which shows whether a screen-space pattern crawls over a
 * body. Each film is 30 fps H.264 (ffmpeg), with stills at mid-fade and at the fade's floor.
 *
 * Build and serve the end-to-end preview first, as for `owner-view:shots`, then
 * `pnpm --filter @fch/client exec tsx scripts/fade-films.ts <out dir> [base URL]`.
 * `ONLY=dither,low,landscape` limits the runs to the named methods, presets and devices.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'fade-films');
const base = args[1] ?? 'http://localhost:5373';
const only = process.env.ONLY?.split(',') ?? null;
const wanted = (name: string) => !only || only.includes(name);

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
const METHODS = ['blend', 'dither'] as const;
const PRESETS = ['low', 'medium'] as const;

const FPS = 30;
/** The presenter's fade (`combat-presenter.ts`): 1.1 s down to 22%, eased. */
const FADE_SECONDS = 1.1;
const FADE_FLOOR = 0.22;
const fadeAt = (t: number) => {
  const k = Math.min(1, Math.max(0, t / FADE_SECONDS));
  return 1 - (1 - FADE_FLOOR) * k * k * (3 - 2 * k);
};
/** Frames: a few before the fade, the fade, and a few held at its floor. */
const LEAD = 3;
const FADE_FRAMES = Math.round(FADE_SECONDS * FPS);
const TAIL = 9;
const TURN = (12 * Math.PI) / 180;

type Vec = [number, number, number];
interface Seen {
  id: number;
  local: boolean;
  kind: string;
  band: string | undefined;
  t: { x: number; y: number; z: number };
  c: { action: string; healthMax: number } | undefined;
}

function seen(page: Page): Promise<Seen[]> {
  return page.evaluate(() => {
    const s = (
      window as unknown as {
        __FCH_SESSION__: {
          welcome: { entityId: number };
          mirror: { toRecord(): Record<string, Record<string, unknown>> };
        };
      }
    ).__FCH_SESSION__;
    return Object.entries(s.mirror.toRecord()).map(([id, e]) => ({
      id: Number(id),
      local: Number(id) === s.welcome.entityId,
      kind: e.kind as string,
      band: (e.player as { appearance?: { ageBand?: string } } | undefined)?.appearance?.ageBand,
      t: e.transform as Seen['t'],
      c: e.combat as Seen['c'],
    }));
  });
}

const hold = (page: Page, on: boolean) =>
  page.evaluate((on) => {
    const w = window as unknown as { __FCH_SESSION__: { setPaused(p: boolean): boolean } };
    w.__FCH_SESSION__.setPaused(on);
    Object.assign(window, { __FCH_HOLD__: on });
  }, on);

const bodyAt = (page: Page, id: number) =>
  page.evaluate(
    (id) =>
      (
        window as unknown as { __FCH_COMBAT__: { bodyAt(id: number): Vec | null } }
      ).__FCH_COMBAT__.bodyAt(id),
    id,
  );

/** Let the game draw a held frame (two animation frames: one to update, one to present). */
const drawn = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );

/** A camera `distance` m from `at` on the side of `toward`, turned `angle` round it. */
function orbit(at: Vec, toward: Vec, distance: number, height: number, angle: number) {
  const a = Math.atan2(toward[2] - at[2], toward[0] - at[0]) + angle;
  const from: Vec = [at[0] + Math.cos(a) * distance, height, at[2] + Math.sin(a) * distance];
  return { from, at };
}

/**
 * Film one fade: each frame sets the camera, moves the fade on by one frame (`advance`), lets the
 * game draw, and saves it. Stills at mid-fade and at the floor.
 */
async function film(
  page: Page,
  dir: string,
  camera: (k: number) => { from: Vec; at: Vec },
  advance: (frame: number) => Promise<void>,
): Promise<void> {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const total = LEAD + FADE_FRAMES + TAIL;
  const mid = LEAD + Math.round(FADE_FRAMES / 2);
  for (let f = 0; f < total; f++) {
    await page.evaluate(
      (v) => Object.assign(window, { __FCH_CAPTURE_CAMERA__: { ...v, fov: 60 } }),
      camera(f / (total - 1)),
    );
    await advance(f);
    await drawn(page);
    await page.screenshot({
      path: join(dir, `${String(f).padStart(3, '0')}.jpg`),
      type: 'jpeg',
      quality: 92,
    });
    if (f === mid || f === total - 1) {
      await page.screenshot({ path: `${dir}-${f === mid ? 'mid' : 'floor'}.png` });
    }
  }
  const encoded = spawnSync(
    process.env.FFMPEG ?? 'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      String(FPS),
      '-i',
      join(dir, '%03d.jpg'),
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '14',
      `${dir}.mp4`,
    ],
    { stdio: 'inherit' },
  );
  if (encoded.status !== 0) throw new Error(`ffmpeg failed for ${dir}`);
}

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

for (const method of METHODS.filter(wanted)) {
  for (const preset of PRESETS.filter(wanted)) {
    for (const [device, options] of Object.entries(DEVICES).filter(([d]) => wanted(d))) {
      const name = `${method}-${preset}-${device}`;
      console.log(name);
      const context = await browser.newContext(options);
      await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
      await context.addInitScript(() => localStorage.setItem('fch.age-confirmed.v1', 'true'));
      const page = await context.newPage();
      page.on('pageerror', (e) => console.error(`[page] ${e.message}`));
      const ghost = method === 'dither' ? '&ghost=dither' : '';
      await page.goto(`${base}/?spar=1&dynres=0&quality=${preset}${ghost}`);
      await page.waitForFunction(
        () => {
          const w = window as unknown as { __FCH_SESSION__?: { welcome?: unknown } };
          return w.__FCH_SESSION__?.welcome != null;
        },
        null,
        { timeout: 180_000 },
      );
      let fighters = await seen(page);
      for (let i = 0; i < 60 && !fighters.some((e) => e.c?.healthMax === 400); i++) {
        await page.waitForTimeout(500);
        fighters = await seen(page);
      }
      const duelist = fighters.find((e) => e.kind === 'ENEMY' && e.c?.healthMax === 400);
      const local = fighters.find((e) => e.local);
      if (!duelist || !local) throw new Error(`${name}: no duelist or player`);

      // The enemy, fading where it stands, 2 m in front of the camera.
      await hold(page, true);
      const enemyAt = (await bodyAt(page, duelist.id)) ?? [duelist.t.x, 1, duelist.t.z];
      const chest: Vec = [enemyAt[0], enemyAt[1] + 0.35, enemyAt[2]];
      const toward: Vec = [local.t.x, 0, local.t.z];
      await film(
        page,
        join(out, `${name}-enemy`),
        (k) => orbit(chest, toward, 2, chest[1] + 0.25, -TURN / 2 + TURN * k),
        (f) =>
          page.evaluate(
            ({ id, o }) =>
              (
                window as unknown as { __FCH_COMBAT__: { fade(id: number, o: number): void } }
              ).__FCH_COMBAT__.fade(id, o),
            { id: duelist.id, o: fadeAt((f - LEAD) / FPS) },
          ),
      );
      await page.evaluate(
        (id) =>
          (
            window as unknown as { __FCH_COMBAT__: { fade(id: number, o: number): void } }
          ).__FCH_COMBAT__.fade(id, 1),
        duelist.id,
      );
      await page.evaluate(() => Object.assign(window, { __FCH_CAPTURE_CAMERA__: null }));
      await hold(page, false);

      // The sparring teen's own fade, held the frame it starts, then stepped a frame at a time.
      const teen = (await seen(page)).find((e) => e.band === 'TEEN' && !e.local);
      if (!teen) throw new Error(`${name}: no sparring teen`);
      await page.evaluate((id) => {
        const w = window as unknown as {
          __FCH_COMBAT__: { opacity(id: number): number | null };
          __FCH_SESSION__: { setPaused(p: boolean): boolean };
          __FCH_HOLD__?: boolean;
        };
        const watch = () => {
          const o = w.__FCH_COMBAT__.opacity(id);
          if (o !== null && o < 0.999) {
            w.__FCH_SESSION__.setPaused(true);
            w.__FCH_HOLD__ = true;
            return;
          }
          requestAnimationFrame(watch);
        };
        watch();
      }, teen.id);
      await page.waitForFunction('window.__FCH_HOLD__ === true', null, {
        polling: 100,
        timeout: 240_000,
      });
      const teenAt = (await bodyAt(page, teen.id)) ?? [teen.t.x, 0.3, teen.t.z];
      const me = (await seen(page)).find((e) => e.local) ?? local;
      await film(
        page,
        join(out, `${name}-downed`),
        (k) => orbit(teenAt, [me.t.x, 0, me.t.z], 2.6, teenAt[1] + 1.4, -TURN / 2 + TURN * k),
        (f) =>
          f === 0
            ? Promise.resolve()
            : page.evaluate(
                (s) =>
                  (
                    window as unknown as { __FCH_COMBAT__: { step(s: number): void } }
                  ).__FCH_COMBAT__.step(s),
                1 / FPS,
              ),
      );
      await context.close();
    }
  }
}
await browser.close();
console.log(`films in ${out}`);
