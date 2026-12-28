/**
 * The clock test (#412, speed test 4): `?bench=clocks`. The owner's phone draws the same frame in
 * 17 ms in one state and 52 in another, its clocks lowered under steady load (speed test 3). At
 * 0.15 render scale, with the same draws, the slow state still took 26 ms, with 10 of script: this
 * test splits that fixed part. Within 170 s of the game's first frame, time standing still while
 * the page is hidden:
 * 0. every switch used once, at the start, so that none compiles in the slow state (a compile is a
 *    burst of work that can raise the clocks by itself);
 * 1. from the start until it drops (60 s at most), then 3 s more: does it come back by itself;
 * 2. at once, in the slow state, at scale 0.15 (what does not depend on pixels): the same draws,
 *    the draws skipped (the main thread's part alone), one plain material, plants without wind, no
 *    shadow pass, no post, half the plants, half of each plant's triangles in the same draws; then
 *    the overlay's GPU query as it was, at the test's own scale. "As is" before each and at the
 *    end. A row measured with the clocks back up (its script ms near the fast state's) is run
 *    again once after the next drop, else marked not comparable;
 * 3. 0.15 held for 20 s from the slow state, then 5 s as is: does a light frame bring the fast
 *    state back by itself.
 * Every figure has script ms beside frame ms: script ms shows the state whatever is drawn.
 *
 * The order is `clocksPlan`, over a small interface, so a simulated phone runs it in the unit
 * tests. Lazy-loaded with the benchmark; an ordinary build has no way to start it.
 */
import type { PerspectiveCamera } from 'three';
import { pageSearch, startWith } from '../../page-search';
import { quantile } from './quantile';
import type { FrameSample, PerfMonitor } from './perf-monitor';
import { gpuName } from './device-info';
import { gameLoadStages } from './load-marks';
import {
  sceneDirector,
  type DirectorContext,
  type SceneDirector,
  type ScenePart,
} from './scene-director';

/** The whole test, from the game's first frame, seconds: a step that would not fit is skipped. */
export const CLOCKS_BUDGET_S = 170;
/** A second whose median frame is quicker than this (ms) is in the fast state (`?fast=` sets it). */
export const FAST_MS = 30;
/** How long the start is watched for the drop at most, and after it, seconds. */
export const START_WATCH_S = 60;
export const AFTER_DROP_S = 3;
/** 0.15 held this long from the slow state, then as is this long (seconds). */
export const HOLD_S = 20;
export const AFTER_HOLD_S = 5;
/** Frames each switch is used for at the start, and frames after it before the next. */
export const WARM_FRAMES = 3;

/** The slow state's cases: the parts switched off for each, one second to settle, one measured. */
export interface SlowCase {
  label: string;
  parts: readonly ScenePart[];
  /**
   * The row lowers script ms itself (the draw calls are main-thread work too): its state is that
   * of the "as is" measured just before it, not its own script ms.
   */
  stateFromAsIs?: boolean;
}
export const SLOW_CASES: readonly SlowCase[] = [
  { label: '0.15, same draws', parts: ['tinyScale'] },
  { label: '0.15, draws skipped', parts: ['tinyScale', 'draws'], stateFromAsIs: true },
  { label: '0.15, one plain material', parts: ['tinyScale', 'shading'] },
  { label: '0.15, plants without wind', parts: ['tinyScale', 'plantsStill'] },
  { label: '0.15, no shadow pass', parts: ['tinyScale', 'shadows'] },
  { label: '0.15, no post', parts: ['tinyScale', 'post'] },
  { label: '0.15, plants half', parts: ['tinyScale', 'plantsHalf'] },
  { label: '0.15, plant triangles half', parts: ['tinyScale', 'plantTrisHalf'] },
  { label: 'Overlay GPU query as it was', parts: ['gpuQuery'] },
];
export const AS_IS = 'As is';
/** The rows in order: "as is" before each case and after the last. */
export const rowsOf = (cases: readonly SlowCase[]): readonly SlowCase[] => [
  ...cases.flatMap((c) => [{ label: AS_IS, parts: [] }, c]),
  { label: AS_IS, parts: [] },
];
export const SLOW_ROWS: readonly SlowCase[] = rowsOf(SLOW_CASES);
/** Why a test without step 3 has none. */
export const NO_HOLD = 'not in this test';
export const ROW_SETTLE_S = 1;
export const ROW_S = 1;

/** One second of frames: the medians. */
export interface Bin {
  frameMs: number;
  scriptMs: number;
  frames: number;
  /** Draw calls and triangles of a frame, every pass. */
  draws: number;
  tris: number;
}

export interface Row {
  label: string;
  bin: Bin | null;
  /** Measured again after the next drop, the first time having caught the fast state. */
  again?: boolean;
  /** Still in the fast state: not comparable. */
  fast?: boolean;
  skipped?: string;
}

/** 0.15 held from the slow state, then as is. */
export interface Hold {
  bins: Bin[];
  /** The first second of the hold with script ms near the fast state's, or null. */
  backAt: number | null;
  /** The seconds as is after it, and how many of them were in the fast state (by script ms). */
  after: Bin[];
  afterFast: number;
  skipped?: string;
}

export interface ClocksResult {
  /** `dropAt`: seconds from the game's first frame to the first slow second. */
  start: { bins: Bin[]; dropAt: number | null; backBySelf: boolean };
  rows: Row[];
  hold: Hold;
  /** Seconds the switches took to use once at the start. */
  warmS: number;
  fastMs: number;
  /** The fast state's script ms (median of its seconds at the start; 3.5 if none). */
  fastScript: number;
  /** Seconds the whole test took, not counting the page hidden. */
  seconds: number;
  /** Seconds the page was hidden (not counted: time stood still). */
  hiddenS: number;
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

/** A row measured with the clocks back up has script ms this close to the fast state's. */
export const NEAR_FAST_MS = 1;

/** The fast state's script ms: the median of the seconds seen in it, or 3.5 if none. */
export function fastScript(bins: readonly Bin[], fastMs: number): number {
  const fast = bins.filter((b) => b.frameMs < fastMs).map((b) => b.scriptMs);
  return fast.length ? median(fast) : 3.5;
}

/**
 * A row measured with the clocks back up: its script ms near the fast state's. (Its frame ms can't
 * tell: a row at a tiny scale is quick in either state.)
 */
export function backFast(b: Bin, fastScriptMs: number): boolean {
  return b.scriptMs <= fastScriptMs + NEAR_FAST_MS;
}

/** What the test needs from the page, or from a simulated phone in the unit tests. */
export interface ClocksIO {
  /** The next whole second of frames. */
  nextBin(): Promise<Bin>;
  /** Seconds since the test began, the page hidden not counted. */
  elapsed(): number;
  /** Seconds the page has been hidden. */
  hidden(): number;
  /** The next `n` frames. The second under way starts again after. */
  frames(n: number): Promise<void>;
  setPart(part: ScenePart, on: boolean): void;
  say(text: string): void;
}

/** The test's order, from the first game frame. */
export async function clocksPlan(
  io: ClocksIO,
  opts: {
    fastMs?: number;
    budget?: number;
    /** The slow state's cases (test 4's by default). */
    cases?: readonly SlowCase[];
    /** Step 3, 0.15 held (test 4's; on by default). */
    hold?: boolean;
    /** The name on the banner. */
    name?: string;
  } = {},
): Promise<ClocksResult> {
  const fastMs = opts.fastMs ?? FAST_MS;
  const budget = opts.budget ?? CLOCKS_BUDGET_S;
  const cases = opts.cases ?? SLOW_CASES;
  const slowRows = opts.cases ? rowsOf(opts.cases) : SLOW_ROWS;
  const holds = opts.hold ?? true;
  const name = opts.name ?? 'Speed test 4';
  const steps = holds ? 3 : 2;
  const fast = (b: Bin) => b.frameMs < fastMs;
  const left = () => budget - io.elapsed();
  /** The next slow second, waiting at most until `reserve` seconds are left: whether it came. */
  const untilSlow = async (reserve: number): Promise<boolean> => {
    while (left() >= reserve + 1) if (!fast(await io.nextBin())) return true;
    return false;
  };

  // 0. Every switch used once, so that nothing compiles in the slow state.
  io.say(`${name}: getting ready`);
  const warmFrom = io.elapsed();
  for (const c of cases) {
    for (const part of c.parts) io.setPart(part, false);
    await io.frames(WARM_FRAMES);
    for (const part of [...c.parts].reverse()) io.setPart(part, true);
    await io.frames(WARM_FRAMES);
  }
  const warmS = io.elapsed() - warmFrom;

  // 1. From the start until it drops, and 3 s more.
  io.say(`${name} (1/${steps}): from the start, hands off`);
  const startBins: Bin[] = [];
  let drop = -1;
  let dropAt: number | null = null;
  while (startBins.length < START_WATCH_S) {
    const b = await io.nextBin();
    startBins.push(b);
    if (drop < 0 && !fast(b)) {
      drop = startBins.length - 1;
      dropAt = Math.round(io.elapsed() - 1);
    }
    if (drop >= 0 && startBins.length - drop > AFTER_DROP_S) break;
  }
  const start = {
    bins: startBins,
    dropAt,
    backBySelf: drop >= 0 && startBins.slice(drop + 1).some(fast),
  };
  const fastScriptMs = fastScript(startBins, fastMs);
  const HOLD = holds ? HOLD_S + AFTER_HOLD_S + 1 : 0;

  // 2. At once, in the slow state: each row; one caught in the fast state again after a drop.
  const ROW = ROW_SETTLE_S + ROW_S;
  const measure = async (row: SlowCase): Promise<Bin> => {
    for (const part of row.parts) io.setPart(part, false);
    try {
      for (let i = 0; i < ROW_SETTLE_S; i++) await io.nextBin();
      const bins: Bin[] = [];
      for (let i = 0; i < ROW_S; i++) bins.push(await io.nextBin());
      return pool(bins)!;
    } finally {
      for (const part of [...row.parts].reverse()) io.setPart(part, true);
    }
  };
  const rows: Row[] = [];
  /** Whether a row was measured in the fast state: by its own script ms, or its "as is". */
  const caught = (row: SlowCase, bin: Bin, asIs: Bin | null | undefined) =>
    (row.stateFromAsIs ? !asIs || backFast(asIs, fastScriptMs) : backFast(bin, fastScriptMs)) ||
    undefined;
  for (const row of slowRows) {
    io.say(`${name} (2/${steps}): ${row.label}`);
    if (left() < ROW + HOLD + 1) {
      rows.push({ label: row.label, bin: null, skipped: 'no time' });
      continue;
    }
    const bin = await measure(row);
    rows.push({ label: row.label, bin, fast: caught(row, bin, rows.at(-1)?.bin) });
  }
  for (const [i, row] of rows.entries()) {
    if (!row.fast) continue;
    const of = slowRows[i]!;
    io.say(`${name} (2/${steps}): ${row.label}, again after the drop`);
    const asIsToo = of.stateFromAsIs ? ROW : 0;
    if (!(await untilSlow(ROW + asIsToo + HOLD))) continue;
    // Its own "as is" measured again with it, to tell its state.
    const asIs = of.stateFromAsIs ? await measure(slowRows[i - 1]!) : null;
    const bin = await measure(of);
    rows[i] = { label: row.label, bin, again: true, fast: caught(of, bin, asIs) };
  }

  // 3. 0.15 held from the slow state, then as is: does a light frame bring the fast state back?
  let hold: Hold = {
    bins: [],
    backAt: null,
    after: [],
    afterFast: 0,
    skipped: holds ? 'no time' : NO_HOLD,
  };
  if (holds) io.say(`${name} (3/3): 0.15 held for 20 s`);
  if (holds && (await untilSlow(HOLD - 1))) {
    // By the clock, not by seconds of frames: a frame can take longer than a second.
    const forS = async (seconds: number) => {
      const until = io.elapsed() + seconds - 0.5;
      const out: Bin[] = [];
      do out.push(await io.nextBin());
      while (io.elapsed() < until);
      return out;
    };
    let bins: Bin[];
    io.setPart('tinyScale', false);
    try {
      bins = await forS(HOLD_S);
    } finally {
      io.setPart('tinyScale', true);
    }
    io.say(`${name} (3/3): as is again, 5 s`);
    const after = await forS(AFTER_HOLD_S);
    const back = bins.findIndex((b) => backFast(b, fastScriptMs));
    hold = {
      bins,
      backAt: back < 0 ? null : back,
      after,
      afterFast: after.filter((b) => backFast(b, fastScriptMs)).length,
    };
  }
  return {
    start,
    rows,
    hold,
    warmS,
    fastMs,
    fastScript: fastScriptMs,
    seconds: Math.round(io.elapsed()),
    hiddenS: Math.round(io.hidden()),
  };
}

/**
 * Seconds since a start, the time the page was hidden left out: a phone that puts the page in the
 * background (a call, the lock button) stops its frames, and the test's budget waits with them.
 */
export class VisibleClock {
  private readonly from: number;
  private hiddenMs = 0;
  private hiddenAt: number | null = null;
  private readonly now: () => number;
  constructor(
    doc: Pick<Document, 'visibilityState' | 'addEventListener'>,
    now: () => number = () => performance.now(),
    /** Called when the page is shown again. */
    onShown: () => void = () => undefined,
  ) {
    this.now = now;
    this.from = now();
    if (doc.visibilityState === 'hidden') this.hiddenAt = this.from;
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') this.hiddenAt ??= this.now();
      else if (this.hiddenAt !== null) {
        this.hiddenMs += this.now() - this.hiddenAt;
        this.hiddenAt = null;
        onShown();
      }
    });
  }
  /** Seconds hidden so far. */
  hidden(): number {
    return (this.hiddenMs + (this.hiddenAt === null ? 0 : this.now() - this.hiddenAt)) / 1000;
  }
  /** Seconds since the start, shown. */
  elapsed(): number {
    return (this.now() - this.from) / 1000 - this.hidden();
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
  private ctx: DirectorContext | null = null;
  private held: { position: number[]; quaternion: number[] } | null = null;
  private startedAt = -1;
  private clock: VisibleClock | null = null;
  private bin: {
    at: number;
    frames: number[];
    script: number[];
    draws: number[];
    tris: number[];
  } | null = null;
  /** The next frame's sample is dropped (it spans the page hidden). */
  private dropNext = false;
  private waiters: ((bin: Bin) => void)[] = [];
  private frameWaiters: { left: number; done: () => void }[] = [];
  private banner: HTMLElement | null = null;
  private readonly plan: (io: ClocksIO, fastMs: number) => Promise<ClocksResult>;
  private readonly done: (result: ClocksResult, env: Record<string, string>, doc: Document) => void;
  private readonly started: () => void;

  constructor(opts: {
    monitor: PerfMonitor;
    preset: string;
    doc?: Document;
    /** The test's order (test 4's by default). */
    plan?: (io: ClocksIO, fastMs: number) => Promise<ClocksResult>;
    /** What follows the result (test 4's card by default). */
    done?: (result: ClocksResult, env: Record<string, string>, doc: Document) => void;
    /** Called when the test's banner first shows. */
    started?: () => void;
  }) {
    this.started = opts.started ?? (() => undefined);
    this.monitor = opts.monitor;
    this.preset = opts.preset;
    this.doc = opts.doc ?? document;
    this.plan = opts.plan ?? ((io, fastMs) => clocksPlan(io, { fastMs }));
    this.done = opts.done ?? ((result, env, doc) => showClocksCard(doc, result, env));
    const fast = Number(new URLSearchParams(pageSearch()).get('fast'));
    this.fastMs = fast > 0 ? fast : FAST_MS;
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

  private readonly io: ClocksIO = {
    nextBin: () => new Promise((resolve) => this.waiters.push(resolve)),
    elapsed: () => this.clock?.elapsed() ?? 0,
    hidden: () => this.clock?.hidden() ?? 0,
    frames: (n) =>
      new Promise((resolve) =>
        this.frameWaiters.push({
          left: n,
          done: () => {
            this.bin = null;
            resolve();
          },
        }),
      ),
    setPart: (part, on) => this.ctx?.parts?.set(part, on),
    say: (text) => {
      this.status.step = text;
      if (this.banner && this.banner.textContent !== text) this.banner.textContent = text;
    },
  };

  private frame(camera: PerspectiveCamera): null {
    if (this.status.state !== 'loading' && this.status.state !== 'running') return null;
    const now = performance.now();
    if (this.startedAt < 0) {
      this.startedAt = now;
      // A second that spans the page hidden is not a second of frames: it starts again.
      this.clock = new VisibleClock(this.doc, undefined, () => {
        this.bin = null;
        this.dropNext = true;
      });
      this.status.state = 'running';
      this.showBanner();
      this.started();
      void this.plan(this.io, this.fastMs)
        .then((result) => this.finish(result))
        .catch((error: unknown) => this.fail(error));
    }
    // The same view throughout: the camera stays where the game first put it.
    if (this.held) {
      camera.position.fromArray(this.held.position);
      camera.quaternion.fromArray(this.held.quaternion);
      camera.updateMatrixWorld();
    } else if (now - this.startedAt > 1000) {
      this.held = { position: camera.position.toArray(), quaternion: camera.quaternion.toArray() };
    }
    return null;
  }

  /** Feed every frame's sample from the main loop. */
  record(sample: FrameSample): void {
    if (this.status.state !== 'running') return;
    if (this.dropNext) {
      this.dropNext = false;
      return;
    }
    if (this.frameWaiters.length) {
      for (const w of this.frameWaiters) if (--w.left <= 0) w.done();
      this.frameWaiters = this.frameWaiters.filter((w) => w.left > 0);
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
    const waiting = this.waiters;
    this.waiters = [];
    for (const w of waiting) w(bin);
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
      // The opening, from load-start, by the game's own marks (made before the test began).
      opening: openingText(gameLoadStages()),
    };
    console.info('[clocks]', JSON.stringify({ env, result }));
    this.done(result, env, this.doc);
  }

  fail(error: unknown): void {
    this.status.state = 'failed';
    this.status.error = String(error);
    this.monitor.setActive('bench', false);
    this.io.say(`Clock test failed: ${String(error)}`);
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

const startText = (r: ClocksResult) =>
  r.start.dropAt === null
    ? `no drop in ${r.start.bins.length} s`
    : `drops at ${r.start.dropAt} s, back by itself within ${AFTER_DROP_S} s: ${r.start.backBySelf ? 'yes' : 'no'}`;

const holdText = (h: Hold) =>
  h.skipped
    ? `skipped (${h.skipped})`
    : `${h.backAt === null ? `not back in ${h.bins.length} s` : `back after ${h.backAt + 1} s`}; as is after: fast ${h.afterFast}/${h.after.length} s`;

/** The opening, step by step, from the marks the game made: "tap › connected 0.4 › … · total 20.4 s". */
export const openingText = (opening: ReturnType<typeof gameLoadStages>): string =>
  opening
    ? [
        opening.fromTap ? 'tap' : 'load start',
        ...opening.stages.map((s) => `${s.name} ${(s.stepMs / 1000).toFixed(1)}`),
      ].join(' › ') + ` · total ${(opening.totalMs / 1000).toFixed(1)} s`
    : 'not marked';

const hiddenText = (r: ClocksResult) =>
  r.hiddenS > 0 ? `page hidden ${r.hiddenS} s, not counted` : 'page never hidden';

const rowNote = (row: Row) =>
  row.fast ? 'fast state, not comparable' : row.again ? 'again, after a drop' : '';

/** In the hold, the state by script ms: a light frame is quick in either state. */
const slowScript = (r: ClocksResult) => (b: Bin) => backFast(b, r.fastScript);

/** The whole result as plain text, for "Copy results". */
export function clocksText(
  r: ClocksResult,
  env: Record<string, string>,
  more: CardMore = {},
): string {
  const fast = (b: Bin) => b.frameMs < r.fastMs;
  const bin = (b: Bin | null) =>
    b
      ? `${b.frameMs.toFixed(1)} ms, script ${b.scriptMs.toFixed(1)}, ${b.draws} draws, ${(b.tris / 1e6).toFixed(2)} M tris`
      : 'skipped';
  const { far } = more;
  const rows = (x: ClocksResult, prefix = '') =>
    x.rows.map(
      (y) => `  ${prefix}${y.label}: ${bin(y.bin)}${rowNote(y) ? ` (${rowNote(y)})` : ''}`,
    );
  return [
    more.title ? `${more.title} (#412)` : 'Clock test (#412, speed test 4)',
    ...Object.entries(env).map(([k, v]) => `${k}: ${v}`),
    ...(more.note ? [more.note] : []),
    `${r.seconds} s (${hiddenText(r)}); switches used first, ${r.warmS.toFixed(1)} s; fast: a second's median frame under ${r.fastMs} ms; fast script ${r.fastScript.toFixed(1)} ms`,
    `1 start: ${startText(r)}: ${runs(r.start.bins, fast, 8)}`,
    ...(far
      ? [
          `1 start, ${FAR}: ${startText(far)}: ${runs(far.start.bins, fast, 8)} (${far.seconds} s, ${hiddenText(far)})`,
        ]
      : []),
    '2 slow state:',
    ...rows(r),
    ...(far ? rows(far, `${FAR}: `) : []),
    ...(r.hold.skipped === NO_HOLD
      ? []
      : [
          `3 0.15 held: ${holdText(r.hold)}: ${runs(r.hold.bins, slowScript(r), 8)} | ${runs(r.hold.after, slowScript(r), 8)}`,
        ]),
  ].join('\n');
}

/** The second half's rows on the card (speed test 5: after a reload with `&trees=far`). */
export const FAR = 'trees=far';

/** What a card can show beyond test 4's. */
export interface CardMore {
  title?: string;
  /** A second half, run after a reload. */
  far?: ClocksResult;
  /** A line under the title. */
  note?: string;
  /** "Run again" (by default the page loaded again as it is). */
  again?: () => void;
  /** A second way to run again, beside the first: its label and what it starts. */
  againOther?: { label: string; run: () => void };
}

/** One phone screen (440×840 at most): a small row a case. */
export function showClocksCard(
  doc: Document,
  r: ClocksResult,
  env: Record<string, string>,
  more: CardMore = {},
): HTMLElement {
  const { far } = more;
  const fast = (b: Bin) => b.frameMs < r.fastMs;
  const card = doc.createElement('section');
  card.dataset.testid = 'clocks-results';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Clock test results');
  card.style.cssText =
    'position:fixed;inset:0;z-index:2000;overflow:auto;padding:calc(env(safe-area-inset-top) + 6px) 6px 6px;box-sizing:border-box;background:#0a0c0b;color:#e8e2d6;font:11px/1.25 system-ui,sans-serif;-webkit-text-size-adjust:100%';
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const grey = (s: string) => `<span style="color:#9a958a">${esc(s)}</span>`;
  const strong = (s: string) => `<b style="color:#ffd9a8">${esc(s)}</b>`;
  const row = (label: string, value: string) =>
    `<tr style="border-top:1px solid #24241f"><td style="padding:2px 3px;white-space:nowrap;vertical-align:top">${esc(label)}</td><td style="padding:2px 3px;font-variant-numeric:tabular-nums">${value}</td></tr>`;
  const bin = (x: Row) => {
    if (!x.bin) return grey(`skipped (${x.skipped ?? 'no time'})`);
    const figure = `${x.bin.frameMs.toFixed(1)}·${x.bin.scriptMs.toFixed(1)}`;
    const mark = x.fast ? '*' : x.again ? '²' : '';
    return `${x.fast ? grey(`*${figure}`) : strong(`${figure}${mark}`)} ${grey(`${x.bin.draws} dr ${(x.bin.tris / 1e6).toFixed(2)}M`)}`;
  };
  const rows = [
    row('1 Start', `${strong(startText(r))} ${grey(runs(r.start.bins, fast))}`),
    ...(far
      ? [
          row(
            `1 Start, ${FAR}`,
            `${strong(startText(far))} ${grey(`${runs(far.start.bins, fast)} · ${far.seconds} s`)}`,
          ),
        ]
      : []),
    ...r.rows.map((x) => row(`2 ${x.label}`, bin(x))),
    ...(far ? far.rows.map((x) => row(`2 ${FAR}: ${x.label}`, bin(x))) : []),
    ...(r.hold.skipped === NO_HOLD
      ? []
      : [
          row(
            '3 0.15 held 20 s',
            r.hold.skipped
              ? grey(holdText(r.hold))
              : `${strong(holdText(r.hold))} ${grey(`${runs(r.hold.bins, slowScript(r))} | ${runs(r.hold.after, slowScript(r))}`)}`,
          ),
        ]),
  ].join('');
  card.innerHTML = `
    <h1 style="margin:0 0 2px;font:700 15px system-ui,sans-serif">${esc(more.title ?? 'Speed test 4')}</h1>
    <p style="margin:0 0 4px;color:#b8b2a6">${esc(
      [
        ...Object.entries(env).map(([k, v]) => `${k} ${v}`),
        `${r.seconds} s`,
        hiddenText(r),
        `switches used first (${r.warmS.toFixed(1)} s)`,
        ...(more.note ? [more.note] : []),
      ].join(' · '),
    )}</p>
    <table style="width:100%;border-collapse:collapse">${rows}</table>
    <p style="margin:4px 0;color:#9a958a">Each figure: frame ms · script ms, ×seconds; in 2, draws and triangles a frame. Fast: a second's median frame under ${r.fastMs} ms. * script near the fast state's (${r.fastScript.toFixed(1)} ms) even after a drop: fast state, not comparable. ² measured again after a drop. In 3, runs split by script ms (fast state: near ${r.fastScript.toFixed(1)}). Take one screenshot.</p>`;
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
    void navigator.clipboard?.writeText(clocksText(r, env, more)).catch(() => undefined);
  });
  button('Run again', 'clocks-again', more.again ?? (() => location.reload()));
  if (more.againOther) button(more.againOther.label, 'clocks-again-other', more.againOther.run);
  button('Menu', 'clocks-menu', () => startWith(null));
  card.append(actions);
  doc.body.append(card);
  return card;
}
