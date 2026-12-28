/**
 * The speed test (#412): `?bench=parts`, started with one tap from the playable build's menu.
 * Single player as it is (no bots, no stand-ins), the camera held where the game puts it at the
 * start, the render scale pinned (`?dynres=`, the menu's link pins 0.8). After the game has
 * settled, each part of the frame is switched off in turn for a few seconds, then everything is
 * on again (so a drift over the run shows), and one screen gives each case's frame time (median
 * and slowest 5 %), script time per frame, draws, triangles and what was uploaded to the GPU per
 * frame. On a phone nothing else can tell which part its graphics chip is short of.
 *
 * Lazy-loaded with the benchmark; nothing of it is in the menu bundle, and an ordinary build has
 * no button for it.
 */
import { SERVER_TICK_HZ } from '@fch/protocol';
import type { TickTimingSummary } from '@fch/sim';
import type { PerspectiveCamera } from 'three';
import { simMessages } from '../../net/sim-messages';
import { quantile } from './quantile';
import type { FrameSample, PerfMonitor } from './perf-monitor';
import { gpuName } from './device-info';
import {
  sceneDirector,
  type DirectorContext,
  type ScenePart,
  type SceneDirector,
} from './scene-director';

/** A part of the frame the test switches off, or `interface`, which it hides itself. */
export type PartCase = 'all' | ScenePart | 'interface' | 'all-again';

export const PART_CASES: readonly PartCase[] = [
  'all',
  'shadows',
  'groundCover',
  'trees',
  'people',
  'post',
  'interface',
  'simulation',
  'messages',
  'halfResolution',
  // The first case again: a phone that heats up and slows down shows here.
  'all-again',
];

export const PART_LABEL: Record<PartCase, string> = {
  all: 'Everything on',
  shadows: 'No shadow pass',
  groundCover: 'No ground cover',
  trees: 'No trees',
  people: 'No enemies or people',
  post: 'No post (tone, grade)',
  interface: 'No interface',
  simulation: 'No simulation',
  messages: 'No simulation messages',
  halfResolution: 'Half resolution',
  'all-again': 'Everything on again',
};

/** Standing in the game before the first case: its first half minute is not like the rest. */
export const PARTS_SETTLE_S = 18;
/**
 * Each case: frames after a switch are dropped for this long (switching the post stack off
 * compiles programs), then recorded for `RECORD`.
 */
export const PART_SWITCH_S = 1.5;
export const PART_RECORD_S = 4;

export interface PartFrame {
  frameMs: number;
  scriptMs: number;
  drawCalls: number;
  triangles: number;
  uploadBytes: number;
  gpuMs: number | null;
  /** The main thread's time taking in the simulation's messages since the frame before. */
  messagesMs: number;
}

export interface PartRow {
  part: PartCase;
  label: string;
  frames: number;
  medianMs: number;
  /** The slowest 5 % of frames start here (the 95th percentile). */
  slowMs: number;
  /** The longest frame. */
  longestMs: number;
  scriptMs: number;
  /** The main thread's time taking in the simulation's messages, on average a frame. */
  messagesMs: number;
  /** The simulation worker's time a tick, and its ticks a second (null: it reported none). */
  simTickMs: number | null;
  ticksPerS: number | null;
  drawCalls: number;
  triangles: number;
  /** Sent to the GPU, on average a frame (it comes in bursts: a median would hide them). */
  uploadKb: number;
  gpuMs: number | null;
}

const median = (xs: number[]) => quantile(xs, 0.5);

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * Each case's numbers from its recorded frames, and from the simulation worker's reports in that
 * time (one every `ticksPerReport` ticks) over `seconds`.
 */
export function summariseParts(
  cases: ReadonlyMap<PartCase, readonly PartFrame[]>,
  sims: ReadonlyMap<PartCase, readonly TickTimingSummary[]> = new Map(),
  seconds = PART_RECORD_S,
  ticksPerReport = SERVER_TICK_HZ,
): PartRow[] {
  return [...cases].map(([part, frames]) => {
    const gpu = frames.flatMap((f) => (f.gpuMs === null ? [] : [f.gpuMs]));
    const reports = sims.get(part) ?? [];
    return {
      part,
      label: PART_LABEL[part],
      frames: frames.length,
      medianMs: median(frames.map((f) => f.frameMs)),
      slowMs: quantile(
        frames.map((f) => f.frameMs),
        0.95,
      ),
      longestMs: Math.max(0, ...frames.map((f) => f.frameMs)),
      scriptMs: median(frames.map((f) => f.scriptMs)),
      messagesMs: mean(frames.map((f) => f.messagesMs)),
      simTickMs: reports.length ? mean(reports.map((r) => r.mean)) : null,
      ticksPerS: reports.length ? (reports.length * ticksPerReport) / seconds : null,
      drawCalls: median(frames.map((f) => f.drawCalls)),
      triangles: median(frames.map((f) => f.triangles)),
      uploadKb: frames.length
        ? frames.reduce((sum, f) => sum + f.uploadBytes, 0) / frames.length / 1024
        : 0,
      gpuMs: gpu.length ? median(gpu) : null,
    };
  });
}

/** The whole result as plain text, for "Copy results". */
export function partsText(rows: readonly PartRow[], env: Record<string, string>): string {
  const lines = [
    'Speed test (#412)',
    ...Object.entries(env).map(([k, v]) => `${k}: ${v}`),
    'case | median ms (fps) | slowest 5% ms | longest ms | script ms | messages ms | sim ms/tick | ticks/s | draws | triangles | upload KB/frame | gpu ms',
    ...rows.map((r) =>
      [
        r.label,
        `${r.medianMs.toFixed(1)} (${fps(r.medianMs)})`,
        r.slowMs.toFixed(1),
        r.longestMs.toFixed(0),
        r.scriptMs.toFixed(1),
        r.messagesMs.toFixed(1),
        r.simTickMs === null ? '-' : r.simTickMs.toFixed(2),
        r.ticksPerS === null ? '-' : r.ticksPerS.toFixed(0),
        Math.round(r.drawCalls),
        Math.round(r.triangles),
        r.uploadKb.toFixed(0),
        r.gpuMs === null ? '-' : r.gpuMs.toFixed(1),
      ].join(' | '),
    ),
  ];
  return lines.join('\n');
}

const fps = (ms: number) => (ms > 0 ? Math.round(1000 / ms) : 0);

/**
 * Counts what is sent to the GPU through `gl` (buffer data, texture pixels), from now until the
 * page goes: the test reads and resets it every frame.
 */
export function countUploads(gl: WebGLRenderingContext | WebGL2RenderingContext): {
  take(): number;
} {
  let bytes = 0;
  const g = gl as unknown as Record<string, (...args: unknown[]) => unknown>;
  const size = (v: unknown): number => {
    if (typeof v === 'number') return v; // bufferData(target, size, usage)
    if (ArrayBuffer.isView(v)) return v.byteLength;
    if (v instanceof ArrayBuffer) return v.byteLength;
    const img = v as { width?: number; height?: number } | null;
    return img && typeof img.width === 'number' && typeof img.height === 'number'
      ? img.width * img.height * 4
      : 0;
  };
  const wrap = (name: string, measure: (args: unknown[]) => number) => {
    const original = g[name];
    if (typeof original !== 'function') return;
    g[name] = function (this: unknown, ...args: unknown[]) {
      bytes += measure(args);
      return original.apply(this, args);
    };
  };
  wrap('bufferData', (a) => size(a[1]));
  // bufferSubData(target, offset, data, srcOffset?, length?): `length` elements when given.
  wrap('bufferSubData', (a) => {
    const data = a[2];
    if (typeof a[4] === 'number' && ArrayBuffer.isView(data))
      return a[4] * ((data as unknown as { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT ?? 1);
    return size(data);
  });
  // The pixels are the last argument that is an array or an image.
  const pixels = (a: unknown[]) => {
    for (let i = a.length - 1; i >= 0; i--) {
      const v = a[i];
      if (v && typeof v === 'object') return size(v);
    }
    return 0;
  };
  for (const name of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D'])
    wrap(name, pixels);
  return {
    take() {
      const b = bytes;
      bytes = 0;
      return b;
    },
  };
}

export interface PartsState {
  state: 'loading' | 'settling' | 'running' | 'done' | 'failed';
  mode: 'parts';
  part: PartCase | null;
  rows: PartRow[] | null;
  error?: string;
}

export class PartsTest {
  readonly status: PartsState = { state: 'loading', mode: 'parts', part: null, rows: null };
  private readonly monitor: PerfMonitor;
  private readonly doc: Document;
  private readonly preset: string;
  private ctx: DirectorContext | null = null;
  private held: { position: number[]; quaternion: number[] } | null = null;
  private startedAt = -1;
  private caseIndex = -1;
  private caseAt = 0;
  private readonly frames = new Map<PartCase, PartFrame[]>();
  private readonly sims = new Map<PartCase, TickTimingSummary[]>();
  private lastSim: TickTimingSummary | null = null;
  private messagesAt = 0;
  private uploads: { take(): number } | null = null;
  private banner: HTMLElement | null = null;

  constructor(opts: { monitor: PerfMonitor; preset: string; doc?: Document }) {
    this.monitor = opts.monitor;
    this.preset = opts.preset;
    this.doc = opts.doc ?? document;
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

  /** Register the director; the caller then starts single player. */
  start(): void {
    this.uploads = countUploads(this.monitor.renderer.getContext());
    sceneDirector.set(this.director);
    this.monitor.setActive('bench', true);
  }

  private frame(camera: PerspectiveCamera): null {
    if (this.status.state === 'failed' || this.status.state === 'done') return null;
    const now = performance.now();
    if (this.startedAt < 0) {
      this.startedAt = now;
      this.status.state = 'settling';
      this.showBanner();
    }
    // The camera stays where the game first put it: the same view for every case.
    if (this.held) {
      camera.position.fromArray(this.held.position);
      camera.quaternion.fromArray(this.held.quaternion);
      camera.updateMatrixWorld();
    } else if (now - this.startedAt > 2000) {
      this.held = {
        position: camera.position.toArray(),
        quaternion: camera.quaternion.toArray(),
      };
    }
    const t = (now - this.startedAt) / 1000;
    if (this.caseIndex < 0) {
      this.say(`Speed test: settling ${Math.max(0, Math.ceil(PARTS_SETTLE_S - t))} s`);
      if (t >= PARTS_SETTLE_S) this.nextCase(now);
    } else if ((now - this.caseAt) / 1000 >= PART_SWITCH_S + PART_RECORD_S) {
      this.nextCase(now);
    }
    return null;
  }

  private nextCase(now: number): void {
    const was = PART_CASES[this.caseIndex];
    if (was) this.set(was, true);
    this.caseIndex++;
    const part = PART_CASES[this.caseIndex];
    if (!part) {
      this.finish();
      return;
    }
    this.status.state = 'running';
    this.status.part = part;
    this.caseAt = now;
    this.frames.set(part, []);
    this.sims.set(part, []);
    this.set(part, false);
    this.say(`Speed test ${this.caseIndex + 1}/${PART_CASES.length}: ${PART_LABEL[part]}`);
  }

  private set(part: PartCase, on: boolean): void {
    if (part === 'all' || part === 'all-again') return;
    if (part === 'interface') {
      const ui = this.doc.getElementById('ui');
      if (ui) ui.style.visibility = on ? '' : 'hidden';
      return;
    }
    this.ctx?.parts?.set(part, on);
  }

  /** Feed every frame's sample from the main loop. */
  record(sample: FrameSample): void {
    const uploadBytes = this.uploads?.take() ?? 0;
    const messagesMs = simMessages.busyMs - this.messagesAt;
    this.messagesAt = simMessages.busyMs;
    // A new report from the simulation worker (one every second's worth of ticks).
    const sim = sample.simTick !== this.lastSim ? sample.simTick : null;
    this.lastSim = sample.simTick;
    if (this.status.state !== 'running') return;
    const part = PART_CASES[this.caseIndex];
    if (!part || (performance.now() - this.caseAt) / 1000 < PART_SWITCH_S) return;
    if (sim) this.sims.get(part)?.push(sim);
    this.frames.get(part)?.push({
      messagesMs,
      frameMs: sample.frameMs,
      scriptMs: sample.cpu.total,
      drawCalls: sample.drawCalls,
      triangles: sample.triangles,
      uploadBytes,
      gpuMs: sample.gpuMs,
    });
  }

  private finish(): void {
    const rows = summariseParts(this.frames, this.sims);
    this.status.rows = rows;
    this.status.part = null;
    this.status.state = 'done';
    this.monitor.setActive('bench', false);
    this.banner?.remove();
    const gl = this.monitor.renderer.getContext();
    const env = {
      preset: this.preset,
      scale: new URLSearchParams(location.search).get('dynres') ?? 'dynamic',
      buffer: `${gl.drawingBufferWidth}×${gl.drawingBufferHeight}`,
      gpu: gpuName(gl)
        .replace(/^ANGLE \((.*)\)$/, '$1')
        .slice(0, 48),
      screen: `${innerWidth}×${innerHeight} @${devicePixelRatio}`,
    };
    console.info('[parts]', JSON.stringify({ env, rows }));
    showPartsCard(this.doc, rows, env);
  }

  fail(error: unknown): void {
    this.status.state = 'failed';
    this.status.error = String(error);
    this.monitor.setActive('bench', false);
    this.say(`Speed test failed: ${String(error)}`);
  }

  private showBanner(): void {
    const p = this.doc.createElement('p');
    p.dataset.testid = 'parts-progress';
    p.style.cssText =
      'position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 8px);transform:translateX(-50%);z-index:2000;margin:0;padding:6px 12px;background:rgba(8,10,9,.8);color:#f1e9dc;font:600 15px system-ui,sans-serif;border-radius:8px;pointer-events:none;white-space:nowrap';
    this.doc.body.append(p);
    this.banner = p;
  }

  private say(text: string): void {
    if (this.banner && this.banner.textContent !== text) this.banner.textContent = text;
  }
}

/** One upright screen: a row a case, the numbers that tell what the phone is short of. */
export function showPartsCard(
  doc: Document,
  rows: readonly PartRow[],
  env: Record<string, string>,
): HTMLElement {
  const card = doc.createElement('section');
  card.dataset.testid = 'parts-results';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Speed test results');
  card.style.cssText =
    'position:fixed;inset:0;z-index:2000;overflow:auto;padding:calc(env(safe-area-inset-top) + 10px) 10px 10px;box-sizing:border-box;background:#0a0c0b;color:#e8e2d6;font:13px/1.3 system-ui,sans-serif;-webkit-text-size-adjust:100%';
  const base = rows[0]?.medianMs ?? 0;
  const cell = (text: string, strong = false, color = '') =>
    `<td style="padding:5px 4px;text-align:right;${strong ? 'font-weight:700;' : ''}${color ? `color:${color};` : ''}">${text}</td>`;
  const grey = (text: string) => `<br><span style="color:#9a958a">${text}</span>`;
  const body = rows
    .map((r) => {
      // How much faster than everything on: the bigger, the more that part costs.
      const saved = base > 0 ? ((base - r.medianMs) / base) * 100 : 0;
      const tone = saved > 15 ? '#ffb070' : saved > 5 ? '#e8d9a0' : '';
      return `<tr style="border-top:1px solid #2a2a26"><td style="padding:5px 4px">${r.label}</td>${cell(
        `${r.medianMs.toFixed(1)}${grey(`${fps(r.medianMs)} fps`)}`,
        true,
        tone,
      )}${cell(`${r.slowMs.toFixed(0)}${grey(r.longestMs.toFixed(0))}`)}${cell(
        `${r.scriptMs.toFixed(1)}${grey(r.messagesMs.toFixed(1))}`,
      )}${cell(
        `${r.simTickMs === null ? '–' : r.simTickMs.toFixed(1)}${grey(r.ticksPerS === null ? '–' : `${r.ticksPerS.toFixed(0)}/s`)}`,
      )}${cell(`${Math.round(r.drawCalls)}${grey(`${Math.round(r.triangles / 1000)}k`)}`)}${cell(
        r.uploadKb.toFixed(0),
      )}</tr>`;
    })
    .join('');
  card.innerHTML = `
    <h1 style="margin:0 0 4px;font:700 18px system-ui,sans-serif">Speed test</h1>
    <p style="margin:0 0 8px;color:#b8b2a6">${Object.entries(env)
      .map(([k, v]) => `${k} ${v}`)
      .join(' · ')}</p>
    <table style="width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums">
      <thead style="color:#b8b2a6;font-size:12px"><tr>
        <th style="text-align:left;padding:4px">Case</th>
        <th style="text-align:right;padding:4px">Median ms</th>
        <th style="text-align:right;padding:4px">Slow 5% longest</th>
        <th style="text-align:right;padding:4px">Script msgs ms</th>
        <th style="text-align:right;padding:4px">Sim ms/tick ticks</th>
        <th style="text-align:right;padding:4px">Draws tris</th>
        <th style="text-align:right;padding:4px">KB up</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    <p style="margin:8px 0;color:#b8b2a6">Orange: switching that part off saves more than 15 %. Script: the frame's own; msgs: taking in the simulation's messages, a frame. Sim: the worker's time a tick and ticks a second. Take one screenshot of this screen.</p>`;
  const actions = doc.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
  const button = (label: string, testId: string, onClick: () => void) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.testid = testId;
    b.style.cssText =
      'flex:1 1 120px;min-height:44px;font:600 15px system-ui,sans-serif;color:#f1e9dc;background:#3a2a1c;border:1px solid #8a6a44;border-radius:8px';
    b.addEventListener('click', onClick);
    actions.append(b);
  };
  button('Copy results', 'parts-copy', () => {
    void navigator.clipboard?.writeText(partsText(rows, env)).catch(() => undefined);
  });
  button('Run again', 'parts-again', () => location.reload());
  button('Menu', 'parts-menu', () => location.assign(import.meta.env.BASE_URL));
  card.append(actions);
  doc.body.append(card);
  return card;
}
