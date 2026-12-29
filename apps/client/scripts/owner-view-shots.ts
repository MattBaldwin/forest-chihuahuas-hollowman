/**
 * Owner-view review captures (#256). One fixed shot list that reproduces how the owner actually
 * plays: an iPhone with the real touch HUD, held upright AND sideways, by day AND by night, from
 * the default follow camera (no posed camera, no look-dev). Every visual review uses this list,
 * so no review depends on the angles a change's author chose. The shot list only grows: when the
 * owner finds something a review missed, add the shot that would have caught it.
 *
 * Build and serve the end-to-end preview first (it exposes the debug handles):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5373
 * then `pnpm --filter @fch/client owner-view:shots -- <out dir> [base URL] [device filter] [phase]`.
 * `SHOTS=01,09` takes only those shots (by number), for a quick before/after of one change.
 *
 * It also measures the night forest shots (#259): a frame whose median brightness is under
 * `NIGHT_MEDIAN` is too dark to play on a phone in a lit room, and the script then exits with 1.
 */
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
/** Hides the frame-rate counter from the first frame on (a style rule, before the page runs). */
const HIDE_COUNTER_SCRIPT = `document.addEventListener('DOMContentLoaded', () => {
  const s = document.createElement('style');
  s.textContent = '[data-testid="stats-overlay"] { display: none !important; }';
  document.head.append(s);
});`;
// The PNG codec the asset pipeline already uses.
const { PNG } = createRequire(
  new URL('../../../tools/optimize-assets/package.json', import.meta.url),
)('pngjs') as { PNG: { sync: { read(png: Buffer): { data: Buffer } } } };
// `pnpm … owner-view:shots -- <out>` passes the `--` separator through: skip it.
const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'owner-view-shots');
const base = args[1] ?? 'http://localhost:5373';
const only = args[2];
const shots = process.env.SHOTS?.split(',').map((s) => s.trim().padStart(2, '0'));
/** Whether shot `n` (two digits) is wanted. */
const wanted = (n: string) => !shots || shots.includes(n);
const onlyPhase = args[3]?.toUpperCase();
/** The least median luma (0..255) of a frame under the trees at night, and the shots it holds for. */
const NIGHT_MEDIAN = 15;
const NIGHT_FOREST = /-night-(03|06|08)-/;
const tooDark: string[] = [];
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
const PHASES = ['DAY', 'NIGHT'] as const;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/**
 * Hold the game at `phase` (day 3, 2:41 left) for the shots. Through the debug handle, which
 * applies it where the store is published: never by writing back from inside a store
 * subscription, which fought the real clock once it turned (dusk in a slow capture) and set off
 * React's update limit, error #185 (#393).
 */
async function holdPhase(page: Page, phase: string): Promise<void> {
  await page.evaluate((p) => {
    (window as unknown as { __FCH__: { holdPhase(phase: string): void } }).__FCH__.holdPhase(p);
  }, phase);
}

/**
 * Push the on-screen joystick the way a thumb does (real touch events through CDP) and hold it
 * until the returned `release` is called. `dx`/`dy` are -1..1 of the stick's throw (dy -1 =
 * forward). Holding until release keeps the motion going through a slow full-resolution capture.
 */
async function stick(page: Page, dx: number, dy: number): Promise<() => Promise<void>> {
  // A bounded wait: unbounded, a lost touch HUD left the run waiting here for ever instead of
  // saying why.
  const box = await page
    .getByTestId('touch-stick')
    .boundingBox({ timeout: 30_000 })
    .catch(() => null);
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
      touchPoints: at(cx + (dx * r * i) / 6, cy + (dy * r * i) / 6),
    });
    await page.waitForTimeout(16);
  }
  return async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };
}

/** Tap an on-screen button by its label, as a finger would. */
async function tap(page: Page, label: string): Promise<void> {
  const box = await page
    .getByRole('button', { name: label, exact: true })
    .boundingBox({ timeout: 30_000 })
    .catch(() => null);
  if (!box) throw new Error(`no touch button "${label}"`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

/** The median luma (0..255, Rec. 709) of a PNG. */
function medianLuma(png: Buffer): number {
  const { data } = PNG.sync.read(png);
  const counts = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    counts[Math.round(0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!)]!++;
  }
  let seen = 0;
  return counts.findIndex((n) => (seen += n) >= data.length / 8);
}

async function shoot(page: Page, name: string, settleMs = 2500): Promise<void> {
  if (!wanted(/-(\d\d)-/.exec(name)?.[1] ?? '')) return;
  await page.waitForTimeout(settleMs);
  const png = await page.screenshot({
    path: join(out, `${name}.png`),
    type: 'png',
    timeout: 300_000,
  });
  if (!NIGHT_FOREST.test(name)) return console.log(`wrote ${name}.png`);
  const median = medianLuma(png);
  console.log(`wrote ${name}.png (median luma ${median}, at least ${NIGHT_MEDIAN} wanted)`);
  if (median < NIGHT_MEDIAN) tooDark.push(`${name}: ${median}`);
}

for (const [device, options] of Object.entries(DEVICES)) {
  if (only && !device.startsWith(only)) continue;
  for (const phase of PHASES) {
    if (onlyPhase && phase !== onlyPhase) continue;
    const context = await browser.newContext(options);
    await context.addInitScript('window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;');
    await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
    // The frame-rate counter (on by default in playable builds) is not what a review judges, and
    // under software GL it reads "0 fps" in red (#397): hidden in every still.
    await context.addInitScript(HIDE_COUNTER_SCRIPT);
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(`${device}-${phase}: ${e.message}`));
    const tag = `${device}-${phase.toLowerCase()}`;
    const start = async (query: string) => {
      // QUERY adds to every page's address, for a before and after of a switch.
      await page.goto(`${base}/?quality=medium&dynres=0${query}${process.env.QUERY ?? ''}`);
      // The age gate shows once per context; a second start goes straight to the menu.
      const gate = page.getByTestId('age-confirm');
      await gate.or(page.getByTestId('display-name')).first().waitFor({ timeout: 120_000 });
      if (await gate.isVisible()) await gate.click();
      await page.getByTestId('display-name').fill('Ana');
      await page.getByTestId('menu-single-player').click();
      await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
      await holdPhase(page, phase);
      await page.waitForTimeout(12_000);
    };
    if (['01', '02', '03', '04', '05', '06', '07', '08'].some(wanted)) {
      await start('');
      // 1. Spawn, untouched: exactly what the owner sees first.
      await shoot(page, `${tag}-01-spawn`);
      // 2. Flashlight off, then on again: a game starts with it on, and every later shot needs it.
      await tap(page, 'Light');
      await shoot(page, `${tag}-02-light-off`);
      await tap(page, 'Light');
      // 3. Running away from the camera, stick fully forward (gait, back view, forest ahead).
      let release = await stick(page, 0, -1);
      await shoot(page, `${tag}-03-running`, 3000);
      await release();
      // 4. Side profile: turn-to-move swings the body side-on to the camera.
      release = await stick(page, 1, 0);
      await shoot(page, `${tag}-04-profile`, 700);
      await release();
      // 5. Front: walk toward the camera (face, proportions, arms).
      release = await stick(page, 0, 0.6);
      await shoot(page, `${tag}-05-front`, 1200);
      await release();
      // 6. Standing in the forest, idle (trees, ground, fog, sky share of frame).
      release = await stick(page, 0, -1);
      await page.waitForTimeout(6000);
      await release();
      await shoot(page, `${tag}-06-forest-idle`, 1500);
      // 7. Crouched.
      await tap(page, 'Crouch');
      await shoot(page, `${tag}-07-crouch`);
      // 8. Sneaking away from the camera (#262): the crouch as it is mostly seen, in motion.
      release = await stick(page, 0, -1);
      await shoot(page, `${tag}-08-sneaking`, 2000);
      await release();
    }
    // 9. In front of something to use, the prompt up (#296: the prompt covered what it named).
    // The test launch stands the player before a deadfall pile at the default camera pitch.
    if (wanted('09')) {
      await start('&kit=1&spawn=resource-node.deadfall-pile');
      await page.getByTestId('interact-prompt').waitFor({ timeout: 120_000 });
      await shoot(page, `${tag}-09-prompt`);
    }
    await context.close();
  }
}
await browser.close();
if (tooDark.length) {
  console.error(`Too dark to play at night:\n  ${tooDark.join('\n  ')}`);
  process.exitCode = 1;
}
