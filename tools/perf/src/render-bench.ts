/**
 * Browser-side measurements (#156) against a production build of the client, in headless
 * Chromium on SwiftShader (no GPU in CI), at 1920×1080 and device pixel ratio 1:
 *
 * - per preset, `?bench=views`: draw calls, triangles, shader programs and GPU memory at the
 *   camp and at a forest spot in each of rings 1–3. These counters do not depend on the GPU's
 *   speed, so they are gated; frame times are not.
 * - first-playable bytes: every response the page loads until the game's first frame (single
 *   player, no server), gzipped as a static host would serve it.
 * - the 60 s benchmark path (`?bench=1`), archived for its CPU-side numbers.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { chromium, type Browser, type Page } from 'playwright';
import type { BenchResult } from '../../../apps/client/src/engine/perf/bench-results';
import { QUALITY_LEVELS, type QualityLevel } from '../../../apps/client/src/engine/quality';

export const VIEWPORT = { width: 1920, height: 1080 } as const;
const LAUNCH_ARGS = [
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  // Unrounded `performance.memory`, for the path's JS heap (#31).
  '--enable-precise-memory-info',
];

/** Formats a static host compresses (others ship as they are: already compressed). */
const COMPRESSIBLE = /\.(js|mjs|css|html|json|svg|wasm|txt|map)(\?|$)|\/$/;

export interface LoadedBytes {
  /** Sum of response bodies as served (gzipped where a host would). */
  total: number;
  raw: number;
  files: { url: string; bytes: number; gzipped: boolean }[];
}

export interface RenderBenchResult {
  views: Record<QualityLevel, BenchResult>;
  firstPlayable: LoadedBytes;
  path: BenchResult | null;
}

/** Start `vite preview` for a built folder and wait until it answers. */
export async function startPreview(
  clientDir: string,
  outDir: string,
  port: number,
): Promise<{ url: string; stop(): void }> {
  const child: ChildProcess = spawn(
    'pnpm',
    [
      'exec',
      'vite',
      'preview',
      '--outDir',
      outDir,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    { cwd: clientDir, stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const url = `http://127.0.0.1:${port}/`;
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      const res = await fetch(url);
      if (res.ok) break;
    } catch {
      // not up yet
    }
    if (Date.now() > deadline) {
      child.kill();
      throw new Error(`vite preview did not start on ${url}`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { url, stop: () => child.kill() };
}

async function waitForBench(page: Page, timeoutMs: number, onRunning?: () => void) {
  const deadline = Date.now() + timeoutMs;
  let running = false;
  for (;;) {
    const s = await page.evaluate(() => {
      const b = (
        globalThis as { __FCH_BENCH__?: { state: string; error?: string; result: unknown } }
      ).__FCH_BENCH__;
      return b ? { state: b.state, error: b.error, result: b.result } : null;
    });
    if (s?.state === 'running' && !running) {
      running = true;
      onRunning?.();
    }
    if (s?.state === 'done') return s.result as BenchResult;
    if (s?.state === 'failed') throw new Error(`Benchmark failed: ${s.error}`);
    if (Date.now() > deadline) throw new Error(`Benchmark timed out (state ${s?.state ?? 'none'})`);
    await page.waitForTimeout(100);
  }
}

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  // A browser that has already confirmed 18+ (apps/client state/age-confirmation.ts), so the
  // benchmark starts with no input. A first visit shows the warning first (bible NN8).
  await context.addInitScript(() => localStorage.setItem('fch.age-confirmed.v1', 'true'));
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`[page] ${e.message}`));
  return page;
}

/** One preset's fixed views; with `bytes`, also the bytes loaded before the first frame. */
async function runViews(
  browser: Browser,
  base: string,
  level: QualityLevel,
  bytes: LoadedBytes | null,
): Promise<BenchResult> {
  const page = await newPage(browser);
  let counting = bytes !== null;
  const pending: Promise<void>[] = [];
  if (bytes) {
    page.on('response', (res) => {
      if (!counting) return;
      pending.push(
        res
          .body()
          .then((body) => {
            const url = res.url();
            // blob: and data: URLs are made in the page, not downloaded.
            if (!counting || !/^https?:/.test(url)) return;
            const gzipped = COMPRESSIBLE.test(new URL(url).pathname);
            const served = gzipped ? gzipSync(body, { level: 9 }).length : body.length;
            bytes.raw += body.length;
            bytes.total += served;
            bytes.files.push({ url: new URL(url).pathname, bytes: served, gzipped });
          })
          .catch(() => undefined),
      );
    });
  }
  await page.goto(`${base}?bench=views&quality=${level.toLowerCase()}&dynres=0`);
  const result = await waitForBench(page, 300_000, () => {
    // The game's first frame: everything loaded so far is what "first playable" needed.
    void Promise.all(pending).then(() => (counting = false));
  });
  await Promise.all(pending);
  counting = false;
  await page.context().close();
  return result;
}

/** Seconds of the path per frame: about what the software renderer draws in real time. */
const PATH_STEP_S = 1;

export async function runRenderBench(opts: {
  url: string;
  levels?: readonly QualityLevel[];
  path?: boolean;
  log?: (line: string) => void;
}): Promise<RenderBenchResult> {
  const log = opts.log ?? console.log;
  const browser = await chromium.launch({ args: LAUNCH_ARGS });
  try {
    const firstPlayable: LoadedBytes = { total: 0, raw: 0, files: [] };
    const views = {} as Record<QualityLevel, BenchResult>;
    for (const level of opts.levels ?? QUALITY_LEVELS) {
      log(`render: ${level} views…`);
      // Count bytes on the first run, with an empty cache.
      const counted = Object.keys(views).length === 0 ? firstPlayable : null;
      views[level] = await runViews(browser, opts.url, level, counted);
    }
    let path: BenchResult | null = null;
    if (opts.path) {
      log('render: 60 s benchmark path (MEDIUM)…');
      const page = await newPage(browser);
      // Fixed steps: the worst frame's uploads must not depend on the machine's speed (#439).
      await page.goto(`${opts.url}?bench=1&quality=medium&benchStep=${PATH_STEP_S}`);
      path = await waitForBench(page, 300_000);
      await page.context().close();
    }
    return { views, firstPlayable, path };
  } finally {
    await browser.close();
  }
}
