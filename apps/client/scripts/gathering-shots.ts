/**
 * Capture the gathering screenshots (#34) into docs/screenshots/gathering/:
 *
 * - each resource node in game at gameplay distance, at the High and Medium presets, by day and
 *   at night with the flashlight on (High also at dusk): `<node>-<preset>-<phase>.jpg`;
 * - each node from the aiming camera (closer, over the shoulder), High, by day:
 *   `<node>-high-close.jpg`;
 * - the gather progress ring held at about 50 %, on desktop and on a phone (iPhone 13):
 *   `progress-desktop.jpg`, `progress-phone.jpg`, and the phone's tap prompt: `prompt-phone.jpg`.
 *
 * Single player with the test launch `?kit=1&spawn=<node>`, which starts the player in front of
 * the nearest node of that kind, so it needs a build with debug handles (`pnpm dev`, or the e2e
 * build). Two debug handles keep the captures deterministic: `__FCH_PHASE__` holds the sky on
 * one phase (the authoritative clock would take ~10 minutes to reach night), and the progress
 * capture records a real gather's channel from the interaction store, then shows it again held
 * at 50 % (a 3200×1800 frame on a software GPU takes longer than the whole gather).
 * Captured at 1600×900 and deviceScaleFactor 2 (docs/design/visual-quality-bar.md).
 *
 * `pnpm --filter @fch/client gathering:shots -- [base URL]` (default http://localhost:5173).
 * `SHOTS=deadfall-pile,progress` limits it to some nodes or to the progress shots.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type Page } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/gathering');
await mkdir(out, { recursive: true });
const only = process.env.SHOTS?.split(',');
const wanted = (name: string) => !only || only.includes(name);

const NODES = [
  'deadfall-pile',
  'fallen-hardwood',
  'loose-stones',
  'dry-reeds',
  'rusted-scrap',
  'bone-pile',
];
type Phase = 'DAY' | 'DUSK' | 'NIGHT';
const PRESETS: { quality: 'high' | 'medium'; phases: Phase[]; close: boolean }[] = [
  { quality: 'high', phases: ['DAY', 'DUSK', 'NIGHT'], close: true },
  { quality: 'medium', phases: ['DAY', 'NIGHT'], close: false },
];
/** Frames to let the post stack's temporal parts and the shadow map settle after a change. */
const SETTLE_MS = 4000;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const VIEW = { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 };

async function enter(page: Page, node: string, quality: string): Promise<void> {
  await page.goto(`${base}/?kit=1&spawn=resource-node.${node}&quality=${quality}&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('interact-prompt').waitFor({ timeout: 180_000 });
}

/** Hold the sky on one phase (debug handle in `game-scene.ts`). */
async function phase(page: Page, p: Phase): Promise<void> {
  await page.evaluate((v) => Object.assign(window, { __FCH_PHASE__: v }), p);
  await page.waitForTimeout(SETTLE_MS);
}

/** Lock the pointer (the game takes keys and mouse buttons only then). */
async function lock(page: Page): Promise<void> {
  const box = (await page.locator('canvas').first().boundingBox())!;
  const locked = page.evaluate(
    () =>
      document.pointerLockElement !== null ||
      new Promise<boolean>((resolve) =>
        document.addEventListener('pointerlockchange', () => resolve(true), { once: true }),
      ),
  );
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25);
  await locked;
}

/** Tap a key for a few ticks while the pointer is locked. */
async function press(page: Page, key: string): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(400);
  await page.keyboard.up(key);
}

async function shoot(page: Page, name: string): Promise<void> {
  // A 3200×1800 frame on the CPU rasterizer can take well over Playwright's default 30 s.
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 88,
    timeout: 300_000,
  });
  console.log(`wrote ${name}.jpg`);
}

for (const { quality, phases, close } of PRESETS) {
  for (const node of NODES) {
    if (!wanted(node)) continue;
    const page = await browser.newPage(VIEW);
    await enter(page, node, quality);
    await lock(page);
    let torch = false;
    for (const p of phases) {
      // A player switches the flashlight on as the light goes.
      if (p !== 'DAY' && !torch) {
        await press(page, 'KeyF');
        torch = true;
      }
      await phase(page, p);
      await shoot(page, `${node}-${quality}-${p.toLowerCase()}`);
    }
    if (close) {
      if (torch) await press(page, 'KeyF');
      await phase(page, 'DAY');
      // The aiming camera: closer and over the shoulder, as when lining up a hit.
      await page.mouse.down({ button: 'right' });
      await page.waitForTimeout(1500);
      await shoot(page, `${node}-${quality}-close`);
      await page.mouse.up({ button: 'right' });
    }
    await page.close();
  }
}

/**
 * The progress ring at about 50 %: gather for real (E, or a tap on the prompt on a phone) to
 * record the authority's channel, let it finish, then show the recorded channel again with the
 * ring's animation paused halfway.
 */
async function progress(page: Page, start: () => Promise<void>, name: string): Promise<void> {
  const recorded = page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const store = (
          window as unknown as {
            __FCH__: {
              interaction: {
                subscribe(f: (s: { channel: unknown }) => void): () => void;
              };
            };
          }
        ).__FCH__.interaction;
        const stop = store.subscribe((s) => {
          if (s.channel) {
            stop();
            resolve(s.channel);
          }
        });
      }),
  );
  await start();
  const channel = await recorded;
  await page.getByTestId('interact-progress').waitFor({ state: 'detached', timeout: 60_000 });
  await page.evaluate((c) => {
    const { durationMs } = c as { durationMs: number };
    const store = (
      window as unknown as {
        __FCH__: { interaction: { setState(s: { channel: unknown; notice: null }): void } };
      }
    ).__FCH__.interaction;
    store.setState({
      channel: { ...(c as object), startedAt: performance.now() - durationMs / 2 },
      notice: null,
    });
  }, channel);
  await page.getByTestId('interact-progress').waitFor();
  await page.evaluate(() => {
    for (const a of document.getAnimations()) {
      const timing = a.effect?.getTiming();
      if (!timing || typeof timing.duration !== 'number') continue;
      a.pause();
      a.effect!.updateTiming({ delay: 0 });
      a.currentTime = timing.duration / 2;
    }
  });
  await page.waitForTimeout(500);
  await shoot(page, name);
}

if (wanted('progress')) {
  const page = await browser.newPage(VIEW);
  await enter(page, 'deadfall-pile', 'high');
  await lock(page);
  await progress(page, () => press(page, 'KeyE'), 'progress-desktop');
  await page.close();

  const context = await browser.newContext({ ...devices['iPhone 13'] });
  const phone = await context.newPage();
  await enter(phone, 'deadfall-pile', 'medium');
  await phone.waitForTimeout(SETTLE_MS);
  await shoot(phone, 'prompt-phone');
  await progress(phone, () => phone.getByTestId('interact-prompt').tap(), 'progress-phone');
  await context.close();
}

await browser.close();
