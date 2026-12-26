import { chromium, devices } from 'playwright';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

/**
 * How long the main thread is blocked when an item's ground model first appears (#341, #352).
 *
 * On a software renderer every frame is itself a long task (hundreds of milliseconds at 4×), so
 * a find's cost can't be read off frames. Instead the game is paused behind the inventory, so it
 * draws nothing (#354), and each item's ground model is loaded from scratch on its own
 * (`__FCH_GROUND_MODEL__`), with the CPU throttled `RATE` times (CDP
 * `Emulation.setCPUThrottlingRate`) to stand in for a phone. Chrome's trace times every
 * main-thread task from the request until the model is ready: the longest is that find's hitch.
 *
 * A ready model asks the paused game to draw once (`requestRedraw`, #354). That frame is a task
 * too, and on a software renderer it is hundreds of milliseconds whatever is in it, so tasks that
 * run an animation frame are reported in their own column and not counted as the find's hitch.
 * (Uploading the model to the GPU happens at that first draw and is not counted either.)
 *
 * Needs the end-to-end preview (`VITE_DEBUG_HANDLES=true … vite build --outDir dist-e2e`, then
 * `vite preview --outDir dist-e2e --port 5373`); then
 *   pnpm --filter @fch/client find-hitch -- [base URL] [item ids, comma-separated]
 */

const ALL = [
  'bone',
  'camp-jacket',
  'cloth',
  'fiber',
  'flashlight-battery',
  'hiking-boots',
  'lucky-acorn',
  'marshmallow',
  'rock',
  'scrap-metal',
  'splitting-maul',
  'stick',
  'stone',
  'torch',
  'wood',
  'work-gloves',
].map((n) => `item.${n}`);

const args = process.argv.slice(2).filter((a) => a !== '--');
const base = args[0] ?? 'http://localhost:5373';
const items = args[1] ? args[1].split(',') : ALL;
const RATE = 4;
/** Paused and idle before the first load: what the main thread does with nothing to do. */
const IDLE_MS = 3000;

interface TraceEvent {
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  pid: number;
  tid: number;
  args?: { data?: { message?: string } };
}

type Handle = (itemId: string) => Promise<boolean>;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const context = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await context.newPage();
  page.setDefaultTimeout(180_000);
  await page.goto(`${base}/?kit=1&quality=medium`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor();
  await page.getByTestId('open-inventory').tap();
  await page.locator('[data-testid="inventory-status"][data-mode="paused"]').waitFor();
  await page.waitForTimeout(2000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  const path = join(tmpdir(), `find-hitch-${process.pid}.json`);
  await browser.startTracing(page, {
    path,
    categories: ['toplevel', 'devtools.timeline', 'disabled-by-default-devtools.timeline'],
  });
  await page.evaluate(() => console.timeStamp('fch-idle'));
  await page.waitForTimeout(IDLE_MS);
  const loaded: Record<string, boolean> = {};
  for (const item of items) {
    loaded[item] = await page.evaluate(async (id) => {
      console.timeStamp(`fch-start ${id}`);
      const load = (window as unknown as { __FCH_GROUND_MODEL__: Handle }).__FCH_GROUND_MODEL__;
      const ok = await load(id);
      console.timeStamp(`fch-end ${id}`);
      return ok;
    }, item);
  }
  await browser.stopTracing();
  await context.close();

  const { traceEvents } = JSON.parse(await readFile(path, 'utf8')) as {
    traceEvents: TraceEvent[];
  };
  await rm(path);
  const stamp = (m: string) => {
    const e = traceEvents.find((x) => x.name === 'TimeStamp' && x.args?.data?.message === m);
    if (!e) throw new Error(`trace has no "${m}" stamp`);
    return e;
  };
  const idle = stamp('fch-idle');
  const tasks = traceEvents.filter(
    (e) =>
      e.name === 'RunTask' &&
      e.ph === 'X' &&
      e.pid === idle.pid &&
      e.tid === idle.tid &&
      e.dur !== undefined,
  );
  const frames = traceEvents.filter(
    (e) => e.name === 'FireAnimationFrame' && e.pid === idle.pid && e.tid === idle.tid,
  );
  const isFrame = (t: TraceEvent) =>
    frames.some((f) => f.ts >= t.ts && f.ts <= t.ts + (t.dur as number));
  // A task counts for a window if it overlaps it (the load starts inside an evaluate task).
  const longest = (from: number, to: number) => {
    const inWindow = tasks.filter((t) => t.ts < to && t.ts + (t.dur as number) > from);
    const ms = (ts: TraceEvent[]) => ts.map((t) => (t.dur as number) / 1000).sort((a, b) => b - a);
    const work = ms(inWindow.filter((t) => !isFrame(t)));
    const drawn = ms(inWindow.filter(isFrame));
    // What fills a long task: its longest named events below the task itself (GC, parsing, ...).
    const why = inWindow
      .filter((t) => !isFrame(t) && (t.dur as number) > 16_000)
      .flatMap((t) =>
        traceEvents.filter(
          (e) =>
            e.ph === 'X' &&
            e.tid === t.tid &&
            e.pid === t.pid &&
            e.ts >= t.ts &&
            e.ts <= t.ts + (t.dur as number) &&
            (e.dur ?? 0) > 4_000 &&
            /GC|Parse|Compile|Decode|Texture|Image|FunctionCall/i.test(e.name),
        ),
      )
      .map((e) => `${e.name} ${((e.dur as number) / 1000).toFixed(0)} ms`);
    return {
      why: [...new Set(why)].slice(0, 4).join(', '),
      max: work[0] ?? 0,
      over16: work.filter((d) => d > 16).length,
      frames: drawn.length,
      frameMax: drawn[0] ?? 0,
    };
  };
  const first = stamp(`fch-start ${items[0] as string}`);
  const quiet = longest(idle.ts, first.ts);
  console.log(`CPU ${RATE}× throttle, game paused. Idle: longest task ${quiet.max.toFixed(1)} ms`);
  console.log('item                     longest task   tasks over 16 ms   frames (longest)   wall');
  let worst = 0;
  for (const item of items) {
    const a = stamp(`fch-start ${item}`);
    const b = stamp(`fch-end ${item}`);
    const r = longest(a.ts, b.ts);
    worst = Math.max(worst, r.max);
    const wall = `${((b.ts - a.ts) / 1000).toFixed(0)} ms${loaded[item] ? '' : ' (NOT LOADED)'}`;
    console.log(
      `${item.padEnd(24)} ${`${r.max.toFixed(1)} ms`.padStart(12)}   ${String(r.over16).padStart(16)}   ${`${r.frames} (${r.frameMax.toFixed(0)} ms)`.padStart(16)}   ${wall}${r.why ? `   [${r.why}]` : ''}`,
    );
  }
  console.log(`worst: ${worst.toFixed(1)} ms (frames not counted)`);
} finally {
  await browser.close();
}
