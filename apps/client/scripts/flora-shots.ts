/**
 * Capture the flora-lighting screenshots (#212): trunks, branches and logs in the real game, by
 * day and at night with the flashlight on, on an iPhone 13 in portrait (native DPR 3, with iOS
 * Safari's WebGL texture rules emulated by tests/e2e/support/ios-webgl.ts) and on desktop
 * (1600×900 at deviceScaleFactor 2). See docs/design/visual-quality-bar.md.
 *
 * Single player with the test launch `?kit=1&spawn=<node>`, which starts the player in front of
 * the nearest node of that kind (the fallen-hardwood log, among trees; the loose stones), so it
 * needs a build with debug handles (`pnpm dev`, or the e2e build). `__FCH_PHASE__` holds the sky
 * on one phase. The phone keeps the spawn view (what a player sees on arrival); the desktop
 * looks down a little so the flashlight, aimed at the crosshair, falls on the scene.
 *
 * `pnpm --filter @fch/client flora:shots -- [base URL]` (default http://localhost:5173).
 * `TAG=before|after` prefixes the file names; `OUT=<dir>` writes somewhere other than
 * docs/screenshots/flora/. `SHOTS=fallen-hardwood` limits the spots, `DEVICES=iphone13` the devices.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContextOptions, devices, type Page } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5173';
const out =
  process.env.OUT ??
  join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/flora');
await mkdir(out, { recursive: true });
const tag = process.env.TAG ? `${process.env.TAG}-` : '';
const only = process.env.SHOTS?.split(',');
const onlyDevices = process.env.DEVICES?.split(',');

const iosModule = '../../../tests/e2e/support/ios-webgl.ts';
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(iosModule)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};

const SPOTS = ['fallen-hardwood', 'loose-stones'].filter((s) => !only || only.includes(s));
type Phase = 'DAY' | 'NIGHT';
/** Let the post stack's temporal parts and the shadow map settle after a change. */
const SETTLE_MS = 6000;

// Chromium's own headless mode: it locks the pointer, and the default headless shell then
// invents mouse moves that slow every frame more and more (#357).
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

interface Device {
  name: string;
  options: BrowserContextOptions;
  phone: boolean;
}
const DEVICES: Device[] = [
  { name: 'iphone13', options: { ...devices['iPhone 13'] }, phone: true },
  {
    name: 'desktop',
    options: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 },
    phone: false,
  },
].filter((d) => !onlyDevices || onlyDevices.includes(d.name));

async function shoot(page: Page, name: string): Promise<void> {
  // A frame at 3× or 2× on the CPU rasterizer can take well over Playwright's default 30 s.
  await page.screenshot({
    path: join(out, `${tag}${name}.jpg`),
    type: 'jpeg',
    quality: 90,
    timeout: 300_000,
  });
  console.log(`wrote ${tag}${name}.jpg`);
}

async function phase(page: Page, p: Phase): Promise<void> {
  await page.evaluate((v) => Object.assign(window, { __FCH_PHASE__: v }), p);
  await page.waitForTimeout(SETTLE_MS);
}

async function lock(page: Page, d: Device): Promise<void> {
  const locked = page.evaluate(
    () =>
      document.pointerLockElement !== null ||
      new Promise<boolean>((resolve) =>
        document.addEventListener('pointerlockchange', () => resolve(true), { once: true }),
      ),
  );
  const vp = d.options.viewport!;
  await page.mouse.click(vp.width * 0.25, vp.height * 0.25);
  await locked;
  await page.waitForTimeout(1500);
}

for (const d of DEVICES) {
  for (const spot of SPOTS) {
    const context = await browser.newContext(d.options);
    if (d.phone) await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
    const page = await context.newPage();
    // The phone starts on the preset the game picks for it; the desktop on Medium (the bar).
    const quality = d.phone ? '' : '&quality=medium';
    await page.goto(`${base}/?kit=1&spawn=resource-node.${spot}${quality}&dynres=0`);
    const tap = (id: string) =>
      d.phone ? page.getByTestId(id).tap() : page.getByTestId(id).click();
    await tap('age-confirm');
    await tap('menu-single-player');
    await page.getByTestId('interact-prompt').waitFor({ timeout: 180_000 });
    if (!d.phone) {
      await lock(page, d);
      await page.evaluate(() =>
        document.dispatchEvent(new MouseEvent('mousemove', { movementX: 0, movementY: 90 })),
      );
    }
    // The issue asks for the flashlight on, day and night; it starts off by day (#397), so it is
    // switched on as a player would: the Light button on a phone, F with the pointer held.
    if (d.phone) await tap('touch-flashlight');
    else await page.keyboard.press('KeyF');
    await page.waitForTimeout(500);
    for (const p of ['DAY', 'NIGHT'] as const) {
      await phase(page, p);
      await shoot(page, `${spot}-${d.name}-${p.toLowerCase()}`);
    }
    await context.close();
  }
}

await browser.close();
