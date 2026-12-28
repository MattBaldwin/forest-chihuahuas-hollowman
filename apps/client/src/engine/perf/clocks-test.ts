/**
 * The clock test (#412, speed test 3): `?bench=clocks`. The owner's phone drew the same frame in
 * 17 ms in one state and 52 in another, the main thread and the simulation's worker slowing by
 * two to three times together; a burst of full load brought the fast state back for 15 s or more.
 * A hypothesis, not known: the phone's power management lowers its clocks under a steady, moderate
 * load and raises them on a burst of work, or a touch. Within 170 s of the game's first frame, most
 * telling first:
 * 1. from the start until it drops (60 s at most), then 3 s more: does it come back by itself;
 * 2. at once, in the slow state, what each of a dozen switches saves, roughly, before anyone builds
 *    it: a tiny render size with the same draws (what does not depend on pixels), and that without
 *    the shadow pass, without post, with half the plants; scale 0.6, alone and with half the
 *    plants; ground cover at a quarter; trees at half; ground cover lit plainly with no shadow
 *    lookups; leaves cut at their alpha test; "as is" first and last to show drift. A row measured
 *    with the clocks back up (its script ms near the fast state's) is run again once after the
 *    next drop, else marked not comparable;
 * 3. from the slow state, bursts of 0.1, 0.3 and 1 s: no reaction within 3 s, it goes on; if the
 *    fast state comes back, it is watched until it drops again (40 s at most);
 * 4. if time is left, 8 s of the owner dragging a finger, from the slow state.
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
/** The bursts tried from the slow state, seconds. */
export const BURSTS: readonly number[] = [0.1, 0.3, 1];
/** A burst with no fast second within this many has had no effect. */
export const REACT_S = 3;
/** The longest a fast state after a burst is watched. */
export const BURST_WATCH_S = 40;
export const FINGER_S = 8;

/** The slow state's rows: the parts switched off for each, one second to settle, one measured. */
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

export interface Burst {
  seconds: number;
  /** Whether the fast state came back within REACT_S. */
  back: boolean;
  /** Fast seconds until it dropped again (or the watch ended). */
  fastFor: number;
  /** Whether it was still fast when the watch ended. */
  stillFast: boolean;
  bins: Bin[];
  skipped?: string;
}

export interface ClocksResult {
  start: { bins: Bin[]; dropAt: number | null; backBySelf: boolean };
  rows: Row[];
  bursts: Burst[];
  finger: { fast: number; of: number; moves: number; bins: Bin[]; skipped?: string };
  fastMs: number;
  /** The fast state's script ms (median of its seconds at the start; 3.5 if none). */
  fastScript: number;
  /** Seconds the whole test took. */
  seconds: number;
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
  /** Seconds since the test began. */
  elapsed(): number;
  /** Full load on the main thread for `seconds`, in one piece. The second under way starts again. */
  burst(seconds: number): void;
  setPart(part: ScenePart, on: boolean): void;
  say(text: string): void;
  /** Start counting finger moves; the count since. */
  fingerStart(): void;
  fingerStop(): number;
}

/** The test's order, from the first game frame. */
export async function clocksPlan(
  io: ClocksIO,
  opts: { fastMs?: number; budget?: number } = {},
): Promise<ClocksResult> {
  const fastMs = opts.fastMs ?? FAST_MS;
  const budget = opts.budget ?? CLOCKS_BUDGET_S;
  const fast = (b: Bin) => b.frameMs < fastMs;
  const left = () => budget - io.elapsed();
  /** The next slow second, waiting at most until `reserve` seconds are left: whether it came. */
  const untilSlow = async (reserve: number): Promise<boolean> => {
    while (left() >= reserve + 1) if (!fast(await io.nextBin())) return true;
    return false;
  };

  // 1. From the start until it drops, and 3 s more.
  io.say('Clock test 1/4: from the start, hands off');
  const startBins: Bin[] = [];
  let drop = -1;
  while (startBins.length < START_WATCH_S) {
    const b = await io.nextBin();
    startBins.push(b);
    if (drop < 0 && !fast(b)) drop = startBins.length - 1;
    if (drop >= 0 && startBins.length - drop > AFTER_DROP_S) break;
  }
  const start = {
    bins: startBins,
    dropAt: drop < 0 ? null : drop,
    backBySelf: drop >= 0 && startBins.slice(drop + 1).some(fast),
  };
  const fastScriptMs = fastScript(startBins, fastMs);

  // 2. At once, in the slow state: each row; one caught in the fast state again after a drop.
  const ROW = ROW_SETTLE_S + ROW_S;
  const measure = async (row: (typeof SLOW_ROWS)[number]): Promise<Bin> => {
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
  for (const row of SLOW_ROWS) {
    io.say(`Clock test 2/4: ${row.label}`);
    if (left() < ROW + 1) {
      rows.push({ label: row.label, bin: null, skipped: 'no time' });
      continue;
    }
    const bin = await measure(row);
    rows.push({ label: row.label, bin, fast: backFast(bin, fastScriptMs) || undefined });
  }
  for (const [i, row] of rows.entries()) {
    if (!row.fast) continue;
    io.say(`Clock test 2/4: ${row.label}, again after the drop`);
    if (!(await untilSlow(ROW))) continue;
    const bin = await measure(SLOW_ROWS[i]!);
    rows[i] = {
      label: row.label,
      bin,
      again: true,
      fast: backFast(bin, fastScriptMs) || undefined,
    };
  }

  // 3. From the slow state: bursts, each watched until the drop if the fast state comes back.
  const bursts: Burst[] = [];
  for (const seconds of BURSTS) {
    io.say(`Clock test 3/4: a ${seconds} s burst, from the slow state`);
    const none = { seconds, back: false, fastFor: 0, stillFast: false, bins: [] };
    if (!(await untilSlow(REACT_S + seconds))) {
      bursts.push({ ...none, skipped: 'no time' });
      continue;
    }
    io.burst(seconds);
    const bins: Bin[] = [];
    let back = false;
    while (left() >= 1 && bins.length < BURST_WATCH_S) {
      const b = await io.nextBin();
      bins.push(b);
      if (fast(b)) back = true;
      if (!back && bins.length >= REACT_S) break;
      // Dropped again: two slow seconds in a row after the fast ones.
      if (back && bins.length >= 2 && !fast(b) && !fast(bins.at(-2)!)) break;
    }
    const fastFor = bins.filter(fast).length;
    const last = bins.at(-1);
    bursts.push({ seconds, back, fastFor, stillFast: back && !!last && fast(last), bins });
  }

  // 4. If time is left: a finger on the screen, from the slow state.
  let finger: ClocksResult['finger'] = { fast: 0, of: 0, moves: 0, bins: [], skipped: 'no time' };
  if (left() >= FINGER_S + 1 && (await untilSlow(FINGER_S))) {
    io.fingerStart();
    io.say('Clock test 4/4: DRAG A FINGER on the screen now, 8 s');
    const bins: Bin[] = [];
    for (let i = 0; i < FINGER_S; i++) bins.push(await io.nextBin());
    finger = { fast: bins.filter(fast).length, of: bins.length, moves: io.fingerStop(), bins };
  }
  return {
    start,
    rows,
    bursts,
    finger,
    fastMs,
    fastScript: fastScriptMs,
    seconds: Math.round(io.elapsed()),
  };
}

/** Busy the main thread for `ms`. */
function spin(ms: number): void {
  const until = performance.now() + ms;
  let x = 0;
  while (performance.now() < until) x = (x + Math.sqrt(x + 1)) % 1e6;
  if (x < 0) throw new Error('unreachable');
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
  private banner: HTMLElement | null = null;
  private moves = 0;
  private readonly countMove = () => void this.moves++;

  constructor(opts: { monitor: PerfMonitor; preset: string; doc?: Document }) {
    this.monitor = opts.monitor;
    this.preset = opts.preset;
    this.doc = opts.doc ?? document;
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
    elapsed: () => (performance.now() - this.startedAt) / 1000,
    burst: (seconds) => {
      spin(seconds * 1000);
      this.bin = null;
      this.dropNext = true;
    },
    setPart: (part, on) => this.ctx?.parts?.set(part, on),
    say: (text) => {
      this.status.step = text;
      if (this.banner && this.banner.textContent !== text) this.banner.textContent = text;
    },
    fingerStart: () => {
      this.moves = 0;
      this.doc.addEventListener('pointermove', this.countMove, { passive: true });
      this.doc.addEventListener('touchmove', this.countMove, { passive: true });
    },
    fingerStop: () => {
      this.doc.removeEventListener('pointermove', this.countMove);
      this.doc.removeEventListener('touchmove', this.countMove);
      return this.moves;
    },
  };

  private frame(camera: PerspectiveCamera): null {
    if (this.status.state !== 'loading' && this.status.state !== 'running') return null;
    const now = performance.now();
    if (this.startedAt < 0) {
      this.startedAt = now;
      this.status.state = 'running';
      this.showBanner();
      void clocksPlan(this.io, { fastMs: this.fastMs })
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
    };
    console.info('[clocks]', JSON.stringify({ env, result }));
    showClocksCard(this.doc, result, env);
  }

  fail(error: unknown): void {
    this.status.state = 'failed';
    this.status.error = String(error);
    this.io.fingerStop();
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

const burstText = (b: Burst) =>
  b.skipped
    ? `skipped (${b.skipped})`
    : !b.back
      ? `no effect in ${REACT_S} s`
      : `fast for ${b.fastFor} s${b.stillFast ? '+ (still fast at the end)' : ', then dropped'}`;

const rowNote = (row: Row) =>
  row.fast ? 'fast state, not comparable' : row.again ? 'again, after a drop' : '';

/** The whole result as plain text, for "Copy results". */
export function clocksText(r: ClocksResult, env: Record<string, string>): string {
  const fast = (b: Bin) => b.frameMs < r.fastMs;
  const bin = (b: Bin | null) =>
    b
      ? `${b.frameMs.toFixed(1)} ms, script ${b.scriptMs.toFixed(1)}, ${b.draws} draws, ${(b.tris / 1e6).toFixed(2)} M tris`
      : 'skipped';
  return [
    'Clock test (#412, speed test 3)',
    ...Object.entries(env).map(([k, v]) => `${k}: ${v}`),
    `${r.seconds} s; fast: a second's median frame under ${r.fastMs} ms; fast script ${r.fastScript.toFixed(1)} ms`,
    `1 start: ${startText(r)}: ${runs(r.start.bins, fast, 8)}`,
    '2 slow state:',
    ...r.rows.map((x) => `  ${x.label}: ${bin(x.bin)}${rowNote(x) ? ` (${rowNote(x)})` : ''}`),
    ...r.bursts.map((b) => `3 burst ${b.seconds} s: ${burstText(b)}: ${runs(b.bins, fast, 8)}`),
    `4 finger: ${r.finger.skipped ? `skipped (${r.finger.skipped})` : `fast ${r.finger.fast}/${r.finger.of} s, ${r.finger.moves} moves: ${runs(r.finger.bins, fast, 8)}`}`,
  ].join('\n');
}

/** One phone screen (440×840 at most): a small row a case. */
export function showClocksCard(
  doc: Document,
  r: ClocksResult,
  env: Record<string, string>,
): HTMLElement {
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
    ...r.rows.map((x) => row(`2 ${x.label}`, bin(x))),
    ...r.bursts.map((b) =>
      row(
        `3 Burst ${b.seconds} s`,
        b.skipped ? grey(burstText(b)) : `${strong(burstText(b))} ${grey(runs(b.bins, fast))}`,
      ),
    ),
    row(
      '4 Finger',
      r.finger.skipped
        ? grey(`skipped (${r.finger.skipped})`)
        : `${strong(`fast ${r.finger.fast}/${r.finger.of} s`)} ${grey(`${r.finger.moves} moves ${runs(r.finger.bins, fast)}`)}`,
    ),
  ].join('');
  card.innerHTML = `
    <h1 style="margin:0 0 2px;font:700 15px system-ui,sans-serif">Clock test</h1>
    <p style="margin:0 0 4px;color:#b8b2a6">${esc(
      [...Object.entries(env).map(([k, v]) => `${k} ${v}`), `${r.seconds} s`].join(' · '),
    )}</p>
    <table style="width:100%;border-collapse:collapse">${rows}</table>
    <p style="margin:4px 0;color:#9a958a">Each figure: frame ms · script ms, ×seconds; in 2, draws and triangles a frame. Fast: a second's median frame under ${r.fastMs} ms. * script near the fast state's (${r.fastScript.toFixed(1)} ms) even after a drop: fast state, not comparable. ² measured again after a drop. Take one screenshot.</p>`;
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
