/**
 * Capture the gathering screenshots (#34) into docs/screenshots/gathering/:
 *
 * - each resource node in game at gameplay distance, at the High and Medium presets, by day and
 *   at night with the flashlight on (High also at dusk): `<node>-<preset>-<phase>.jpg`;
 * - each node from the aiming camera (closer, over the shoulder, crosshair on the node), High,
 *   by day and at night with the flashlight: `<node>-high-close.jpg`, `<node>-high-close-night.jpg`;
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
 * `QUALITY=high|medium` limits it to one preset.
 * `SCALE=1 OUT=<dir>` makes a quick preview at deviceScaleFactor 1 somewhere else.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type Page } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5173';
const out =
  process.env.OUT ??
  join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/gathering');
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
const SETTLE_MS = 6000;

// Chromium's own headless mode: it locks the pointer, and the default headless shell then
// invents mouse moves that slow every frame more and more (#357).
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
// `SCALE=1` (with `OUT=<dir>`) is a quick preview; review captures use 2.
const VIEW = {
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: Number(process.env.SCALE ?? 2),
};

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
  const locked = page.evaluate(
    () =>
      document.pointerLockElement !== null ||
      new Promise<boolean>((resolve) =>
        document.addEventListener('pointerlockchange', () => resolve(true), { once: true }),
      ),
  );
  // The canvas fills the viewport; click by coordinates, as a busy page can't answer a layout
  // query until its current (slow, CPU-rendered) frame ends.
  await page.mouse.click(VIEW.viewport.width * 0.25, VIEW.viewport.height * 0.25);
  await locked;
  // The game picks the lock up on its next frame; a frame at 3200×1800 on the CPU is slow.
  await page.waitForTimeout(1500);
}

/**
 * Turn the view by a mouse movement (pixels), as a player lines up on a node. The game reads
 * mouse movement only while the pointer is locked, from the events' movement deltas. The test
 * spawn faces the player down −Z with the node ahead and to the right.
 */
async function look(page: Page, dx: number, dy: number): Promise<void> {
  await page.evaluate(
    ([x, y]) => document.dispatchEvent(new MouseEvent('mousemove', { movementX: x, movementY: y })),
    [dx, dy] as const,
  );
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
  if (process.env.QUALITY && process.env.QUALITY !== quality) continue;
  for (const node of NODES) {
    if (!wanted(node)) continue;
    const page = await browser.newPage(VIEW);
    await enter(page, node, quality);
    await lock(page);
    // Look down onto the node, so the flashlight (aimed at the crosshair) falls on it at night.
    await look(page, 0, 120);
    // The flashlight starts off by day (#397); a player switches it on as the light goes.
    let torch = false;
    const flashlight = async (on: boolean) => {
      if (on === torch) return;
      await press(page, 'KeyF');
      torch = on;
    };
    for (const p of phases) {
      await flashlight(p !== 'DAY');
      await phase(page, p);
      await shoot(page, `${node}-${quality}-${p.toLowerCase()}`);
    }
    if (close) {
      // The aiming camera: closer and over the shoulder, with the crosshair on the node; by
      // day, then at night where the flashlight (aimed at the crosshair) falls on it.
      await flashlight(false);
      await phase(page, 'DAY');
      await page.mouse.down({ button: 'right' });
      await look(page, 800, 400);
      await page.waitForTimeout(SETTLE_MS);
      await shoot(page, `${node}-${quality}-close`);
      await flashlight(true);
      await phase(page, 'NIGHT');
      await shoot(page, `${node}-${quality}-close-night`);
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
            __FCH_INTERACTION__: {
              subscribe(f: (s: { channel: unknown }) => void): () => void;
            };
          }
        ).__FCH_INTERACTION__;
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
        __FCH_INTERACTION__: { setState(s: { channel: unknown; notice: null }): void };
      }
    ).__FCH_INTERACTION__;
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
