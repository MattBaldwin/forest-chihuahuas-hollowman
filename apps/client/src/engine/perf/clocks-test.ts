/**
 * The clock test (#412, speed test 3): `?bench=clocks`. The owner's phone drew the same frame in
 * 17 ms in one state and 52 in another, the main thread and the simulation's worker slowing by
 * two to three times together; a burst of full load brought the fast state back. A hypothesis, not
 * known: the phone's power management lowers its processor's clocks under a steady, moderate load
 * and raises them on a burst of work, or a touch. This test asks, most telling first, within two
 * minutes of the game's first frame:
 * 1. how long after the start it drops, and whether it comes back by itself;
 * 2. from the slow state, the shortest burst that brings the fast one back (0.1, 0.3, 1 s), and how
 *    long that lasts (up to 40 s once);
 * 3. from the fast state, whether a steady little extra work keeps it (0, 2, 4 ms a frame, on the
 *    main thread and on a worker);
 * 4. whether a cap of 30 frames a second keeps it;
 * 5. whether dragging a finger brings it back;
 * 6. in the slow state, what each of these saves, roughly, before anyone builds it: a tiny render
 *    size with the same draws (what does not depend on pixels), and that without the shadow pass,
 *    without post, with half the plants; scale 0.6, alone and with half the plants; ground cover at
 *    a quarter; trees at half; ground cover lit plainly with no shadow lookups; leaves cut at their
 *    alpha test (no blending by coverage).
 * The long watch after the 1 s burst runs last, in whatever time is left, so it cannot crowd out
 * the rest. Every row has script ms beside frame ms: script ms shows the state even when frames
 * are capped.
 *
 * Lazy-loaded with the benchmark; an ordinary build has no way to start it.
 */
import type { PerspectiveCamera } from 'three';
import { frameCap } from '../loop';
import { pageSearch, startWith } from '../../page-search';
import { quantile } from './quantile';
import type { FrameSample, PerfMonitor } from './perf-monitor';
import { gpuName } from './device-info';
import {
  sceneDirector,
  type DirectorContext,
  type SceneDirector,
  type ScenePart,
} from './scene-director';

/** The whole test, from the game's first frame, seconds: a step that would not fit is skipped. */
export const CLOCKS_BUDGET_S = 120;
/** A second whose median frame is quicker than this (ms) is in the fast state (`?fast=` sets it). */
export const FAST_MS = 30;
/** How long the start is watched for the drop at most, and after it, seconds. */
export const START_WATCH_S = 20;
export const AFTER_DROP_S = 5;
/**
 * The bursts tried from the slow state, seconds, and how long each is watched at most. The last
 * runs at the end of the test, watched for whatever time is left up to its most.
 */
export const LOADS: readonly { seconds: number; watch: number }[] = [
  { seconds: 0.1, watch: 6 },
  { seconds: 0.3, watch: 6 },
  { seconds: 1, watch: 40 },
];
/** The steady extra work tried from the fast state, ms a frame, and how long each runs. */
export const STEADY: readonly { label: string; mainMs: number; workerMs: number }[] = [
  { label: 'none', mainMs: 0, workerMs: 0 },
  { label: 'main 2 ms', mainMs: 2, workerMs: 0 },
  { label: 'main 4 ms', mainMs: 4, workerMs: 0 },
  { label: 'worker 4 ms', mainMs: 0, workerMs: 4 },
];
export const STEADY_S = 4;
/** The burst that puts the phone in its fast state before a step that starts from it, seconds. */
export const KICK_S = 1;
export const CAP_S = 6;
export const FINGER_S = 8;
/** Waiting for the slow state before a step that starts from it, seconds at most. */
export const WAIT_SLOW_S = 6;

/** The slow state's rows (6): the parts switched off for each, one second to settle, one measured. */
export const SLOW_ROWS: readonly { label: string; parts: readonly ScenePart[] }[] = [
  { label: 'As is', parts: [] },
  { label: 'Scale 0.15, same draws', parts: ['tinyScale'] },
  { label: '0.15, no shadow pass', parts: ['tinyScale', 'shadows'] },
  { label: '0.15, no post', parts: ['tinyScale', 'post'] },
  { label: '0.15, plants half', parts: ['tinyScale', 'plantsHalf'] },
  { label: 'Scale 0.6', parts: ['lowScale'] },
  { label: '0.6, plants half', parts: ['lowScale', 'plantsHalf'] },
  { label: 'Cover at a quarter', parts: ['coverQuarter'] },
  { label: 'Trees at half', parts: ['treesHalf'] },
  { label: 'Cover plain, no shadows', parts: ['coverPlain'] },
  { label: 'Leaves cut at alpha', parts: ['alphaCut'] },
  { label: 'As is, again', parts: [] },
];
export const ROW_SETTLE_S = 1;
export const ROW_S = 1;

/** The steps asked for: `?steps=1,6` runs only those; all six by default. */
export function stepsFromSearch(search: string): ReadonlySet<number> {
  const asked = (new URLSearchParams(search).get('steps') ?? '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 6);
  return new Set(asked.length ? asked : [1, 2, 3, 4, 5, 6]);
}

/** One second of frames: the medians. */
export interface Bin {
  frameMs: number;
  scriptMs: number;
  frames: number;
  /** Draw calls and triangles of a frame, every pass. */
  draws: number;
  tris: number;
}

export interface Watched {
  /** Seconds in the fast state from the step's start until the first slow one (all, if none). */
  fastFor: number;
  of: number;
  bins: Bin[];
  skipped?: string;
}

export interface ClocksResult {
  start: { bins: Bin[]; dropAt: number | null; backBySelf: boolean };
  loads: (Watched & { seconds: number })[];
  steady: (Watched & { label: string })[];
  cap: Watched;
  finger: Watched & { moves: number };
  slow: { rows: { label: string; bin: Bin | null }[]; skipped?: string };
  fastMs: number;
  scriptCut: number;
  /** The fast state's script ms (median of its seconds; 3.5 if none was seen). */
  fastScript: number;
}

const median = (xs: readonly number[]) => quantile([...xs], 0.5);

/** The medians of several seconds together, or null for none. */
export function pool(bins: readonly Bin[]): Bin | null {
  if (!bins.length) return null;
  return {
    frameMs: median(bins.map((b) => b.frameMs)),
    scriptMs: median(bins.map((b) => b.scriptMs)),
    frames: bins.reduce((n, b) => n + b.frames, 0),
    draws: median(bins.map((b) => b.draws)),
    tris: median(bins.map((b) => b.tris)),
  };
}

/** Seconds in the fast state from the first, until the first slow one. */
export function fastRun(bins: readonly Bin[], fast: (b: Bin) => boolean): number {
  const i = bins.findIndex((b) => !fast(b));
  return i < 0 ? bins.length : i;
}

/**
 * The seconds as runs of one state: "17·3.1 ×8 › 52·9.8 ×4" (median frame ms · script ms × seconds),
 * at most `most` runs.
 */
export function runs(bins: readonly Bin[], fast: (b: Bin) => boolean, most = 4): string {
  const out: { fast: boolean; bins: Bin[] }[] = [];
  for (const b of bins) {
    const f = fast(b);
    const last = out.at(-1);
    if (last && last.fast === f) last.bins.push(b);
    else out.push({ fast: f, bins: [b] });
  }
  const text = out.slice(0, most).map((r) => {
    const p = pool(r.bins)!;
    return `${p.frameMs.toFixed(0)}·${p.scriptMs.toFixed(1)} ×${r.bins.length}`;
  });
  if (out.length > most) text.push('…');
  return text.join(' › ') || '–';
}

/** The script ms between the fast and the slow state, from seconds known to be each (else 6). */
/** A slow-state row whose script ms is this close to the fast state's is not comparable. */
export const NEAR_FAST_MS = 1;

/** The fast state's script ms: the median of the seconds seen in it, or 3.5 if none. */
export function fastScript(bins: readonly Bin[], fastMs: number): number {
  const fast = bins.filter((b) => b.frameMs < fastMs).map((b) => b.scriptMs);
  return fast.length ? median(fast) : 3.5;
}

/** A slow-state row measured with the clocks back up: its script ms is near the fast state's. */
export function backFast(b: Bin, fastScriptMs: number): boolean {
  return b.scriptMs <= fastScriptMs + NEAR_FAST_MS;
}

export function scriptCut(bins: readonly Bin[], fastMs: number): number {
  const fast = bins.filter((b) => b.frameMs < fastMs).map((b) => b.scriptMs);
  const slow = bins.filter((b) => b.frameMs >= fastMs).map((b) => b.scriptMs);
  if (!fast.length || !slow.length) return 6;
  return (median(fast) + median(slow)) / 2;
}

/** Busy the main thread for `ms`. */
function spin(ms: number): void {
  const until = performance.now() + ms;
  let x = 0;
  while (performance.now() < until) x = (x + Math.sqrt(x + 1)) % 1e6;
  if (x < 0) throw new Error('unreachable');
}

/** A worker that busies itself for the ms it is sent. */
function busyWorker(): Worker | null {
  try {
    const src =
      'onmessage=(e)=>{const u=performance.now()+e.data;let x=0;while(performance.now()<u)x=(x+Math.sqrt(x+1))%1e6;}';
    return new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  } catch {
    return null;
  }
}

export interface ClocksState {
  state: 'loading' | 'running' | 'done' | 'failed';
  mode: 'clocks';
  step: string | null;
  result: ClocksResult | null;
  error?: string;
}

export class ClocksTest {
  readonly status: ClocksState = { state: 'loading', mode: 'clocks', step: null, result: null };
  private readonly monitor: PerfMonitor;
  private readonly doc: Document;
  private readonly preset: string;
  private readonly fastMs: number;
  /** The steps asked for (`?steps=1,6`; all by default). */
  private readonly steps: ReadonlySet<number>;
  private ctx: DirectorContext | null = null;
  private held: { position: number[]; quaternion: number[] } | null = null;
  private startedAt = -1;
  private bin: {
    at: number;
    frames: number[];
    script: number[];
    draws: number[];
    tris: number[];
  } | null = null;
  /** The next frame's sample is dropped (it holds a burst the test made). */
  private dropNext = false;
  private waiters: ((bin: Bin) => void)[] = [];
  private readonly all: Bin[] = [];
  private perFrame = { mainMs: 0, workerMs: 0 };
  private worker: Worker | null = null;
  private banner: HTMLElement | null = null;

  constructor(opts: { monitor: PerfMonitor; preset: string; doc?: Document }) {
    this.monitor = opts.monitor;
    this.preset = opts.preset;
    this.doc = opts.doc ?? document;
    const fast = Number(new URLSearchParams(pageSearch()).get('fast'));
    this.fastMs = fast > 0 ? fast : FAST_MS;
    this.steps = stepsFromSearch(pageSearch());
    Object.assign(globalThis, { __FCH_BENCH__: this.status });
  }

  readonly director: SceneDirector = {
    load: (ctx) => {
      this.ctx = ctx;
    },
    frame: (_dt, camera) => this.frame(camera),
    unload: () => {
      this.ctx = null;
    },
  };

  start(): void {
    sceneDirector.set(this.director);
    this.monitor.setActive('bench', true);
  }

  private frame(camera: PerspectiveCamera): null {
    if (this.status.state !== 'loading' && this.status.state !== 'running') return null;
    const now = performance.now();
    if (this.startedAt < 0) {
      this.startedAt = now;
      this.status.state = 'running';
      this.showBanner();
      void this.run().catch((error: unknown) => this.fail(error));
    }
    // The same view throughout: the camera stays where the game first put it.
    if (this.held) {
      camera.position.fromArray(this.held.position);
      camera.quaternion.fromArray(this.held.quaternion);
      camera.updateMatrixWorld();
    } else if (now - this.startedAt > 1000) {
      this.held = { position: camera.position.toArray(), quaternion: camera.quaternion.toArray() };
    }
    if (this.perFrame.mainMs > 0) spin(this.perFrame.mainMs);
    if (this.perFrame.workerMs > 0) this.worker?.postMessage(this.perFrame.workerMs);
    return null;
  }

  /** Feed every frame's sample from the main loop. */
  record(sample: FrameSample): void {
    if (this.status.state !== 'running') return;
    if (this.dropNext) {
      this.dropNext = false;
      return;
    }
    const now = performance.now();
    this.bin ??= { at: now, frames: [], script: [], draws: [], tris: [] };
    this.bin.frames.push(sample.frameMs);
    this.bin.script.push(sample.cpu.total);
    this.bin.draws.push(sample.drawCalls);
    this.bin.tris.push(sample.triangles);
    if (now - this.bin.at < 1000) return;
    const bin: Bin = {
      frameMs: median(this.bin.frames),
      scriptMs: median(this.bin.script),
      frames: this.bin.frames.length,
      draws: median(this.bin.draws),
      tris: median(this.bin.tris),
    };
    this.bin = null;
    this.all.push(bin);
    const waiting = this.waiters;
    this.waiters = [];
    for (const w of waiting) w(bin);
  }

  private readonly fast = (b: Bin) => b.frameMs < this.fastMs;

  private elapsed(): number {
    return (performance.now() - this.startedAt) / 1000;
  }

  private left(): number {
    return CLOCKS_BUDGET_S - this.elapsed();
  }

  private nextBin(): Promise<Bin> {
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  private async seconds(n: number): Promise<Bin[]> {
    const out: Bin[] = [];
    while (out.length < n) out.push(await this.nextBin());
    return out;
  }

  /** Wait for a slow second, at most `max`: whether one came. */
  private async untilSlow(max = WAIT_SLOW_S): Promise<boolean> {
    for (let i = 0; i < max; i++) if (!this.fast(await this.nextBin())) return true;
    return false;
  }

  /** Full load on the main thread for `seconds`, in one piece; the second under way starts again. */
  private burst(seconds: number): void {
    spin(seconds * 1000);
    this.bin = null;
    this.dropNext = true;
  }

  /** Seconds until two slow ones in a row, at most `max`. */
  private async watch(max: number): Promise<Bin[]> {
    const out: Bin[] = [];
    while (out.length < max) {
      const b = await this.nextBin();
      out.push(b);
      if (out.length >= 2 && !this.fast(b) && !this.fast(out.at(-2)!)) break;
    }
    return out;
  }

  private say(text: string): void {
    this.status.step = text;
    if (this.banner && this.banner.textContent !== text) this.banner.textContent = text;
  }

  private skip(reason: string): Watched {
    return { fastFor: 0, of: 0, bins: [], skipped: reason };
  }

  private async run(): Promise<void> {
    const fast = this.fast;
    // 1. From the start: when it drops, and whether it comes back by itself.
    this.say('Clock test 1/6: from the start, hands off');
    const startBins: Bin[] = [];
    let drop = -1;
    while (this.steps.has(1) && startBins.length < START_WATCH_S) {
      const b = await this.nextBin();
      startBins.push(b);
      if (drop < 0 && !fast(b)) drop = startBins.length - 1;
      if (drop >= 0 && startBins.length - drop > AFTER_DROP_S) break;
    }
    const start = {
      bins: startBins,
      dropAt: drop < 0 ? null : drop,
      backBySelf: drop >= 0 && startBins.slice(drop).some(fast),
    };
    // 2. From the slow state: the shortest burst that brings the fast one back, and for how long.
    // The last, long one comes at the end.
    const loads: ClocksResult['loads'] = [];
    const burstStep = async ({ seconds, watch }: (typeof LOADS)[number]) => {
      this.say(`Clock test 2/6: a ${seconds} s burst, from the slow state`);
      if (this.left() < WAIT_SLOW_S + 2) return { seconds, ...this.skip('no time') };
      if (!(await this.untilSlow())) return { seconds, ...this.skip('never slow') };
      this.burst(seconds);
      const bins = await this.watch(Math.max(1, Math.min(watch, Math.floor(this.left()))));
      return { seconds, fastFor: fastRun(bins, fast), of: bins.length, bins };
    };
    if (!this.steps.has(2))
      for (const l of LOADS) loads.push({ seconds: l.seconds, ...this.skip('not asked') });
    else for (const l of LOADS.slice(0, -1)) loads.push(await burstStep(l));
    // 3. From the fast state: does steady extra work keep it?
    this.worker = busyWorker();
    const steady: ClocksResult['steady'] = [];
    for (const s of STEADY) {
      this.say(`Clock test 3/6: steady work, ${s.label}`);
      if (!this.steps.has(3)) {
        steady.push({ label: s.label, ...this.skip('not asked') });
        continue;
      }
      if (this.left() < STEADY_S + KICK_S + 1) {
        steady.push({ label: s.label, ...this.skip('no time') });
        continue;
      }
      if (s.workerMs > 0 && !this.worker) {
        steady.push({ label: s.label, ...this.skip('no worker') });
        continue;
      }
      this.burst(KICK_S);
      this.perFrame = { mainMs: s.mainMs, workerMs: s.workerMs };
      const bins = await this.seconds(STEADY_S);
      this.perFrame = { mainMs: 0, workerMs: 0 };
      steady.push({ label: s.label, fastFor: fastRun(bins, fast), of: bins.length, bins });
    }
    this.worker?.terminate();
    this.worker = null;
    // 4. From the fast state: 30 frames a second. Frames are 33 ms then, so script ms tells.
    const cut = scriptCut(this.all, this.fastMs);
    const byScript = (b: Bin) => b.scriptMs < cut;
    let cap: Watched;
    this.say('Clock test 4/6: 30 frames a second');
    if (!this.steps.has(4)) cap = this.skip('not asked');
    else if (this.left() < CAP_S + KICK_S + 1) cap = this.skip('no time');
    else {
      this.burst(KICK_S);
      frameCap.minMs = 1000 / 30;
      const bins = await this.seconds(CAP_S);
      frameCap.minMs = 0;
      cap = { fastFor: fastRun(bins, byScript), of: bins.length, bins };
    }
    // 5. From the slow state: a finger on the screen.
    let finger: ClocksResult['finger'];
    if (!this.steps.has(5)) finger = { ...this.skip('not asked'), moves: 0 };
    else if (this.left() < FINGER_S + WAIT_SLOW_S) finger = { ...this.skip('no time'), moves: 0 };
    else {
      this.say('Clock test 5/6: waiting for the slow state');
      const slow = await this.untilSlow();
      let moves = 0;
      const count = () => void moves++;
      this.doc.addEventListener('pointermove', count, { passive: true });
      this.doc.addEventListener('touchmove', count, { passive: true });
      this.say('Clock test 5/6: DRAG A FINGER on the screen now, 8 s');
      const bins = await this.seconds(FINGER_S);
      this.doc.removeEventListener('pointermove', count);
      this.doc.removeEventListener('touchmove', count);
      this.say('Clock test 5/6: done, hands off');
      const of = { fastFor: bins.filter(fast).length, of: bins.length, bins, moves };
      finger = slow ? of : { ...of, skipped: 'never slow' };
    }
    // 6. In the slow state: what each switch saves, roughly.
    const slowCase: ClocksResult['slow'] = { rows: [] };
    this.say('Clock test 6/6: the slow state, part by part');
    if (!this.steps.has(6)) slowCase.skipped = 'not asked';
    else if (this.left() < ROW_SETTLE_S + ROW_S + WAIT_SLOW_S) slowCase.skipped = 'no time';
    else if (!(await this.untilSlow())) slowCase.skipped = 'never slow';
    for (const row of SLOW_ROWS) {
      if (slowCase.skipped || this.left() < ROW_SETTLE_S + ROW_S + 1) {
        slowCase.rows.push({ label: row.label, bin: null });
        continue;
      }
      this.say(`Clock test 6/6: ${row.label}`);
      for (const part of row.parts) this.ctx?.parts?.set(part, false);
      await this.seconds(ROW_SETTLE_S);
      slowCase.rows.push({ label: row.label, bin: pool(await this.seconds(ROW_S)) });
      for (const part of [...row.parts].reverse()) this.ctx?.parts?.set(part, true);
    }
    // 2, last: the longest burst, watched for what time is left.
    if (this.steps.has(2)) loads.push(await burstStep(LOADS.at(-1)!));
    this.finish({
      start,
      loads,
      steady,
      cap,
      finger,
      slow: slowCase,
      fastMs: this.fastMs,
      scriptCut: cut,
      fastScript: fastScript(this.all, this.fastMs),
    });
  }

  private finish(result: ClocksResult): void {
    this.status.result = result;
    this.status.step = null;
    this.status.state = 'done';
    this.monitor.setActive('bench', false);
    this.banner?.remove();
    const gl = this.monitor.renderer.getContext();
    const env = {
      preset: this.preset,
      scale: new URLSearchParams(pageSearch()).get('dynres') ?? 'dynamic',
      buffer: `${gl.drawingBufferWidth}×${gl.drawingBufferHeight}`,
      gpu: gpuName(gl)
        .replace(/^ANGLE \((.*)\)$/, '$1')
        .slice(0, 40),
    };
    console.info('[clocks]', JSON.stringify({ env, result }));
    showClocksCard(this.doc, result, env);
  }

  fail(error: unknown): void {
    this.status.state = 'failed';
    this.status.error = String(error);
    frameCap.minMs = 0;
    this.perFrame = { mainMs: 0, workerMs: 0 };
    this.worker?.terminate();
    this.monitor.setActive('bench', false);
    this.say(`Clock test failed: ${String(error)}`);
  }

  private showBanner(): void {
    const p = this.doc.createElement('p');
    p.dataset.testid = 'clocks-progress';
    p.style.cssText =
      'position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 8px);transform:translateX(-50%);z-index:2000;margin:0;padding:6px 12px;background:rgba(8,10,9,.85);color:#f1e9dc;font:600 15px system-ui,sans-serif;border-radius:8px;pointer-events:none;white-space:nowrap';
    this.doc.body.append(p);
    this.banner = p;
  }
}

/** The whole result as plain text, for "Copy results". */
export function clocksText(r: ClocksResult, env: Record<string, string>): string {
  const fast = (b: Bin) => b.frameMs < r.fastMs;
  const byScript = (b: Bin) => b.scriptMs < r.scriptCut;
  const w = (x: Watched, f = fast) =>
    x.skipped ? `skipped (${x.skipped})` : `fast ${x.fastFor}/${x.of} s: ${runs(x.bins, f, 8)}`;
  const bin = (b: Bin | null) =>
    b
      ? `${b.frameMs.toFixed(1)} ms, script ${b.scriptMs.toFixed(1)}, ${b.draws} draws, ${(b.tris / 1e6).toFixed(2)} M tris${backFast(b, r.fastScript) ? ' (fast state, not comparable)' : ''}`
      : 'skipped';
  return [
    'Clock test (#412, speed test 3)',
    ...Object.entries(env).map(([k, v]) => `${k}: ${v}`),
    `fast: a second's median frame under ${r.fastMs} ms; at 30 fps, script under ${r.scriptCut.toFixed(1)} ms`,
    r.start.bins.length
      ? `1 start: drops at ${r.start.dropAt === null ? 'never' : `${r.start.dropAt} s`}, back by itself ${r.start.backBySelf ? 'yes' : 'no'}: ${runs(r.start.bins, fast, 8)}`
      : '1 start: skipped (not asked)',
    ...r.loads.map((l) => `2 burst ${l.seconds} s: ${w(l)}`),
    ...r.steady.map((s) => `3 steady ${s.label}: ${w(s)}`),
    `4 cap 30 fps: ${w(r.cap, byScript)}`,
    `5 finger (${r.finger.moves} moves): ${w(r.finger)}`,
    `6 slow state${r.slow.skipped ? ` (skipped: ${r.slow.skipped})` : ''}:`,
    ...r.slow.rows.map((x) => `  ${x.label}: ${bin(x.bin)}`),
  ].join('\n');
}

/** One phone screen (440×840 at most): a small row a case. */
export function showClocksCard(
  doc: Document,
  r: ClocksResult,
  env: Record<string, string>,
): HTMLElement {
  const fast = (b: Bin) => b.frameMs < r.fastMs;
  const byScript = (b: Bin) => b.scriptMs < r.scriptCut;
  const card = doc.createElement('section');
  card.dataset.testid = 'clocks-results';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Clock test results');
  card.style.cssText =
    'position:fixed;inset:0;z-index:2000;overflow:auto;padding:calc(env(safe-area-inset-top) + 6px) 6px 6px;box-sizing:border-box;background:#0a0c0b;color:#e8e2d6;font:11px/1.25 system-ui,sans-serif;-webkit-text-size-adjust:100%';
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const row = (label: string, value: string, note = '') =>
    `<tr style="border-top:1px solid #24241f"><td style="padding:2px 3px;white-space:nowrap;vertical-align:top">${esc(label)}</td><td style="padding:2px 3px;font-variant-numeric:tabular-nums">${value}${note ? ` <span style="color:#9a958a">${esc(note)}</span>` : ''}</td></tr>`;
  const strong = (s: string) => `<b style="color:#ffd9a8">${esc(s)}</b>`;
  const watched = (x: Watched, f = fast) =>
    x.skipped
      ? `<span style="color:#9a958a">skipped (${esc(x.skipped)})</span>`
      : `${strong(`fast ${x.fastFor}/${x.of} s`)} ${esc(runs(x.bins, f))}`;
  const bin = (b: Bin | null) =>
    b
      ? `${backFast(b, r.fastScript) ? `<span style="color:#9a958a">*${b.frameMs.toFixed(1)}·${b.scriptMs.toFixed(1)}</span>` : strong(`${b.frameMs.toFixed(1)}·${b.scriptMs.toFixed(1)}`)} <span style="color:#9a958a">${b.draws} dr ${(b.tris / 1e6).toFixed(2)}M</span>`
      : '<span style="color:#9a958a">skipped</span>';
  const s = r.start;
  const rows = [
    row(
      '1 Start',
      s.bins.length
        ? `${strong(s.dropAt === null ? `no drop in ${s.bins.length} s` : `drops at ${s.dropAt} s`)}, back by itself: ${s.backBySelf ? 'yes' : 'no'}`
        : '<span style="color:#9a958a">skipped (not asked)</span>',
      runs(s.bins, fast),
    ),
    ...r.loads.map((l) => row(`2 Burst ${l.seconds} s`, watched(l))),
    ...r.steady.map((x) => row(`3 Steady ${x.label}`, watched(x))),
    row('4 Cap 30 fps', watched(r.cap, byScript), 'by script'),
    row(`5 Finger`, watched(r.finger), `${r.finger.moves} moves`),
    ...(r.slow.skipped
      ? [row('6 Slow state', `<span style="color:#9a958a">skipped (${esc(r.slow.skipped)})</span>`)]
      : r.slow.rows.map((x) => row(`6 ${x.label}`, bin(x.bin)))),
  ].join('');
  card.innerHTML = `
    <h1 style="margin:0 0 2px;font:700 15px system-ui,sans-serif">Clock test</h1>
    <p style="margin:0 0 4px;color:#b8b2a6">${esc(
      Object.entries(env)
        .map(([k, v]) => `${k} ${v}`)
        .join(' · '),
    )}</p>
    <table style="width:100%;border-collapse:collapse">${rows}</table>
    <p style="margin:4px 0;color:#9a958a">Each figure: frame ms · script ms ×seconds; in 6, draws and triangles a frame; * script back near the fast state's (${r.fastScript.toFixed(1)} ms): fast state, not comparable. Fast: a second's median frame under ${r.fastMs} ms (at 30 fps: script under ${r.scriptCut.toFixed(1)} ms). Take one screenshot.</p>`;
  const actions = doc.createElement('div');
  actions.style.cssText = 'display:flex;gap:6px';
  const button = (label: string, testId: string, onClick: () => void) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.testid = testId;
    b.style.cssText =
      'flex:1;min-height:40px;font:600 14px system-ui,sans-serif;color:#f1e9dc;background:#3a2a1c;border:1px solid #8a6a44;border-radius:8px';
    b.addEventListener('click', onClick);
    actions.append(b);
  };
  button('Copy results', 'clocks-copy', () => {
    void navigator.clipboard?.writeText(clocksText(r, env)).catch(() => undefined);
  });
  button('Run again', 'clocks-again', () => location.reload());
  button('Menu', 'clocks-menu', () => startWith(null));
  card.append(actions);
  doc.body.append(card);
  return card;
}
