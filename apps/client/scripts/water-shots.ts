/**
 * Review captures for #242 (owner: "the sound of water is everywhere but I don't know that there
 * is water … no splashing, rippling when walking through"), taken the way the owner plays (#256
 * owner-view rules): an iPhone with the real touch HUD, held upright and sideways, by day and by
 * night, from the default follow camera (no posed camera), moving with the on-screen stick. The
 * real game in single player, on Medium at native resolution, started at a shallow ford near the
 * camp by the test launches `?kit=1&spawn=water.bank|water.ford` (`net/water-spawn.ts`):
 *
 * - `<device>-<phase>-bank`: standing at the water's edge, the stream ahead.
 * - `<device>-<phase>-wade`: walking from mid-ford (`spawn=water.ford`), held at a foot plant.
 * - `<device>-<phase>-wade-run`: sprinting from mid-ford across the stream (stick pushed past the
 *   rim), held as a splash flies. On the software GPU a frame takes about a second, so a sprinter
 *   (≈6 m/s) crossing a 4 m ford can be drawn past it, the splash behind.
 * - `<device>-<phase>-channel-run`: sprinting from mid-ford up the stream (stick up and to the left,
 *   along the channel), so the splash is certainly in the ford; the follow camera swings round
 *   behind the runner.
 * - `<device>-night-moonlit` and `<device>-night-flashlight`: standing in the ford at night, the
 *   camera turned with a look drag (as a player does) so the stream and the beam's pool are in
 *   view; the flashlight switched off with the touch button, or left on. The script checks the
 *   local beam is (or isn't) a real lit spot at the lens before it shoots, and stops if not.
 *
 * The game holds itself on the frame of the ring or splash (`__FCH_HOLD_ON__`): a frame on the
 * software GPU at native resolution can take a second, longer than a stride. `audio.json` records
 * what the audio bridge and the water were doing at each shot.
 *
 * Build and serve the end-to-end preview first (it exposes the debug handles):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5273
 * then `pnpm --filter @fch/client water:shots -- <out dir> [base URL] [device filter] [shot filter]`
 * (a shot filter ending in `$` matches exactly).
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
/** Only shots whose `<phase>-<shot>` name contains this (e.g. `day-wade`), for quick looks. */
const onlyShot = process.argv[5];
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
  portrait: { ...PHONE, viewport: { width: 390, height: 844 } },
  landscape: { ...PHONE, viewport: { width: 844, height: 390 } },
};

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/**
 * Put a thumb on the on-screen stick (real touch events through CDP) and push it `forward` CSS px
 * up the screen; held until the returned `release`. The stick's radius is 56 px: about 34 px
 * walks, and a push past 1.3 radii sprints (`input/touch/virtual-stick.ts`).
 */
async function stick(page: Page, forward: number, side = 0): Promise<() => Promise<void>> {
  const box = await page.getByTestId('touch-stick').boundingBox();
  if (!box) throw new Error('no touch stick: the touch HUD is not showing');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const at = (y: number, x = cx) => [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(cy) });
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at(cy - (forward * i) / 6, cx + (side * i) / 6),
    });
    await page.waitForTimeout(16);
  }
  return async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };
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
  forward: number,
  water: 'rings' | 'splashes',
  above: number,
  side = 0,
): Promise<boolean> {
  await page.evaluate(
    ([w, a]) =>
      Object.assign(window, {
        __FCH_HOLD_ON__: { water: w, above: a, advance: w === 'splashes' ? 0.12 : 0.35 },
      }),
    [water, above] as const,
  );
  const release = await stick(page, forward, side);
  let held = false;
  for (let i = 0; i < 240 && !held; i++) {
    await page.waitForTimeout(250);
    held = await page.evaluate(() => (window as { __FCH_HOLD__?: boolean }).__FCH_HOLD__ === true);
  }
  await hold(page, true);
  await release();
  return held;
}

/** A look drag on the right of the screen, as a player turns the camera (`dx`, `dy` in px). */
async function look(page: Page, dx: number, dy: number): Promise<void> {
  const view = page.viewportSize();
  if (!view) throw new Error('no viewport');
  const x = view.width * 0.62;
  const y = view.height * 0.3;
  const cdp = await page.context().newCDPSession(page);
  const at = (i: number) => [
    { x: x + (dx * i) / 10, y: y + (dy * i) / 10, id: 3, radiusX: 8, radiusY: 8, force: 1 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) });
    await page.waitForTimeout(30);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/**
 * Press the touch HUD's flashlight button, held long enough that a software-GPU frame (up to a
 * second at native resolution) can't miss it.
 */
async function toggleFlashlight(page: Page): Promise<void> {
  const box = await page.getByTestId('touch-flashlight').boundingBox();
  if (!box) throw new Error('no flashlight button: the touch HUD is not showing');
  const cdp = await page.context().newCDPSession(page);
  const at = [
    {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      id: 2,
      radiusX: 8,
      radiusY: 8,
      force: 1,
    },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at });
  await page.waitForTimeout(400);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

interface FlashlightProbe {
  on: boolean;
  lens: [number, number, number] | null;
  spots: { intensity: number; at: [number, number, number] }[];
}

/**
 * Stop unless the local beam is as the shot needs it: a real spot light lit at the lens (not only
 * the fake pool a software rasterizer's light budget draws), or none.
 */
async function expectBeam(page: Page, name: string, lit: boolean): Promise<void> {
  const f = await page.evaluate(
    () => (window as { __FCH_FLASHLIGHT__?: () => FlashlightProbe }).__FCH_FLASHLIGHT__?.() ?? null,
  );
  if (!f) throw new Error('no __FCH_FLASHLIGHT__ handle: build with VITE_DEBUG_HANDLES=true');
  const lens = f.lens;
  const real =
    lens !== null &&
    f.spots.some((s) => Math.hypot(s.at[0] - lens[0], s.at[1] - lens[1], s.at[2] - lens[2]) < 0.5);
  if (f.on !== lit || real !== lit)
    throw new Error(
      `${name}: the flashlight is ${f.on ? 'on' : 'off'} and ${real ? 'a' : 'no'} real spot ` +
        `lights from the lens; the shot needs it ${lit ? 'on and lit' : 'off'}`,
    );
}

/**
 * The look drag (px) that turns the default follow camera at the review ford so the stream is in
 * view and the beam's pool falls across it (portrait: the crosshair is where the view meets the
 * ground; landscape: 20 m out along the view, so only a slight pitch down).
 */
const NIGHT_LOOK: Record<string, [number, number]> = {
  portrait: [-90, 60],
  landscape: [-100, 30],
};

async function enter(page: Page, phase: string, spawn: string): Promise<void> {
  await page.goto(`${base}/?kit=1&spawn=${spawn}&phase=${phase}&quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
  // Let the sky, the fog and the post stack settle. The camera stays the default follow camera.
  await page.waitForTimeout(8000);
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
  for (const phase of ['day', 'night'] as const) {
    for (const shot of [
      'bank',
      'wade',
      'wade-run',
      'channel-run',
      'moonlit',
      'flashlight',
    ] as const) {
      if ((shot === 'moonlit' || shot === 'flashlight') && phase !== 'night') continue;
      const name = `${device}-${phase}-${shot}`;
      // A trailing `$` asks for that shot exactly (`day-wade$` skips `day-wade-run`).
      const shotName = `${phase}-${shot}`;
      if (
        onlyShot &&
        !(onlyShot.endsWith('$') ? shotName === onlyShot.slice(0, -1) : shotName.includes(onlyShot))
      )
        continue;
      // A software-GPU frame can carry a figure past a narrow ford between two frames: try again.
      for (let attempt = 1; attempt <= 3; attempt++) {
        const context = await browser.newContext(options);
        await context.addInitScript(
          'window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;',
        );
        await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
        const page = await context.newPage();
        page.on('pageerror', (e) => console.error(`${device}: ${e.message}`));
        let held = true;
        if (shot === 'moonlit' || shot === 'flashlight') {
          await enter(page, phase, 'water.ford');
          const [dx, dy] = NIGHT_LOOK[device] ?? [0, 0];
          await look(page, dx, dy);
          // The flashlight starts on.
          if (shot === 'moonlit') await toggleFlashlight(page);
          // Let the beam fade in or out and the camera settle.
          await page.waitForTimeout(5000);
          await expectBeam(page, name, shot === 'flashlight');
          await shoot(page, name, 500);
          report[name] = await audio(page);
        } else if (shot === 'bank') {
          await enter(page, phase, 'water.bank');
          await shoot(page, name, 4000);
          report[name] = await audio(page);
        } else {
          // From mid-ford: walk, held at the first foot plant; or sprint, held as a splash flies.
          await enter(page, phase, 'water.ford');
          // The channel run: 85 px at 55° left of up (forward 0.57 of the push, enough to
          // sprint), which at the review ford runs up the channel.
          held =
            shot === 'wade'
              ? await wadeIn(page, 34, 'rings', 0)
              : shot === 'wade-run'
                ? await wadeIn(page, 85, 'splashes', 0)
                : await wadeIn(page, 85 * Math.cos(0.96), 'splashes', 0, -85 * Math.sin(0.96));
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
