/**
 * Capture the turn-to-move run (#231) into docs/screenshots/gait/, on an iPhone 13 (390×844 at
 * deviceScaleFactor 3) in portrait and landscape, one native-resolution frame per file:
 * - `run-{body}-{orientation}-{k}.jpg`: the run cycle side on, six evenly spaced phases from
 *   the left heel strike (`/lookdev?lineup=gait&gait=run&only=k`);
 * - `turn-{orientation}-{k}.jpg`: the sim's own mover running with the stick up and then
 *   pushed right, from the tick before the push, one frame every 1/30 s, seen from behind as the
 *   game camera sees it (`/lookdev?lineup=turn&only=k`).
 * Start the dev server first (`pnpm dev`), then run `pnpm --filter @fch/client gait:shots`.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type BrowserContextOptions } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/gait');
await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const portrait: BrowserContextOptions = { ...devices['iPhone 13'] };
const landscape: BrowserContextOptions = { ...devices['iPhone 13 landscape'] };
const FRAMES = 6;

async function shot(options: BrowserContextOptions, query: string, name: string): Promise<void> {
  // The CPU rasterizer can lose a large WebGL context (a black frame): try again.
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (await tryShot(options, query, name)) return;
    console.error(`${name}: WebGL context lost, attempt ${attempt}`);
  }
  throw new Error(`${name}: no frame after 3 attempts`);
}

async function tryShot(
  options: BrowserContextOptions,
  query: string,
  name: string,
): Promise<boolean> {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`${name}: ${e.message}`));
  await page.goto(`${base}/lookdev?${query}&panel=0&stats=0&quality=high`, { waitUntil: 'load' });
  // Models load, shaders compile and the shadows settle.
  await page.waitForTimeout(9000);
  // The look-dev key hint is for people at a keyboard, not part of the frame.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('div')) {
      if (el.textContent?.startsWith('LOOK-DEV ·')) el.remove();
    }
  });
  const lost = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
    return !gl || gl.isContextLost();
  });
  if (lost) {
    await context.close();
    return false;
  }
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 88,
    timeout: 300_000,
  });
  await context.close();
  console.log(`wrote ${name}.jpg`);
  return true;
}

// `--only=name,name`: re-shoot just these frames (by file name, without the extension).
const only = process.argv
  .find((a) => a.startsWith('--only='))
  ?.slice('--only='.length)
  .split(',');
const jobs: (() => Promise<void>)[] = [];
const add = (options: BrowserContextOptions, query: string, name: string) => {
  if (!only || only.includes(name)) jobs.push(() => shot(options, query, name));
};
for (const [orientation, options] of [
  ['portrait', portrait],
  ['landscape', landscape],
] as const) {
  for (let k = 0; k < FRAMES; k++) {
    for (const body of ['MASCULINE', 'FEMININE'] as const) {
      add(
        options,
        `lineup=gait&gait=run&body=${body}&frames=${FRAMES}&only=${k}`,
        `run-${body.toLowerCase()}-${orientation}-${k}`,
      );
    }
    add(
      options,
      `lineup=turn&body=FEMININE&frames=${FRAMES}&only=${k}`,
      `turn-${orientation}-${k}`,
    );
  }
}
// A few pages at a time: each frame is rendered on the CPU.
const PARALLEL = Number(process.env.SHOTS_PARALLEL ?? 3);
await Promise.all(
  [...Array(PARALLEL).keys()].map(async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  }),
);
await browser.close();
