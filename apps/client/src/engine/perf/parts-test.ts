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
import { pageSearch, startWith } from '../../page-search';
import { domWrites } from '../../ui/touch/dom-writes';

/**
 * A part of the frame the test switches off. `interface`, `uiFrozen`, `touchHidden`,
 * `cardsHidden` and `touchAlways` are the page's own, which the test changes itself; `heat` is
 * everything on just after 3 s of full load on the main thread.
 */
export type PartCase =
  ScenePart | 'interface' | 'uiFrozen' | 'touchHidden' | 'cardsHidden' | 'touchAlways' | 'heat';

/**
 * In this order, the four that were fast on the phone in the first version (post, interface,
 * simulation, messages) spread among the others; each case follows its own block of everything
 * on, and is compared with that block, so a phone that speeds up or slows down for a while moves
 * both.
 */
export const PART_CASES: readonly PartCase[] = [
  'post',
  'shadows',
  'interface',
  'groundCover',
  'touchAlways',
  'simulation',
  'trees',
  'uiFrozen',
  'messages',
  'people',
  'touchHidden',
  'halfResolution',
  'cardsHidden',
  'heat',
];

export const PART_LABEL: Record<PartCase, string> = {
  shadows: 'No shadow pass',
  groundCover: 'No ground cover',
  trees: 'No trees',
  people: 'No enemies or people',
  post: 'No post (tone, grade)',
  interface: 'No interface',
  uiFrozen: 'Interface shown, frozen',
  touchHidden: 'Touch controls hidden',
  cardsHidden: 'Cards and guide hidden',
  touchAlways: 'Touch rewritten every frame (as before)',
  simulation: 'No simulation',
  messages: 'No simulation messages',
  halfResolution: 'Half resolution',
  heat: 'Everything on, after 3 s full load',
  // The clock test's (not run here).
  lowScale: 'Scale 0.6',
  plantsHalf: 'Trees and cover at half',
  tinyScale: 'Scale 0.15',
  coverQuarter: 'Cover at a quarter',
  treesHalf: 'Trees at half',
  coverPlain: 'Cover lit plainly, no shadows',
  alphaCut: 'Leaves cut at their alpha test',
  draws: 'No draws (main thread as is)',
  shading: 'One plain material',
  gpuQuery: 'Overlay asks the GPU each time (as before)',
  plantsStill: 'Plants without wind',
  plantTrisHalf: 'Plants at half their triangles, same draws',
  coverShaded: 'Cover without shadow lookups',
  coverFarShade: 'Cover: one shadow sample from 15 m',
  // Its block of everything on is "grass: opaque, as now" (the page has `&grass=opaque`).
  grassOpaque: 'Grass: before',
  drawOrder: 'order=near',
};

/** Standing in the game before the first block: its first half minute is not like the rest. */
export const PARTS_SETTLE_S = 15;
/** In settling, the post stack is off this long from `PARTS_WARM_AT_S`: its programs compile then. */
export const PARTS_WARM_AT_S = 5;
export const PARTS_WARM_S = 2;
/** The block of everything on before each case: frames after switching back are dropped first. */
export const BASE_SWITCH_S = 1;
export const BASE_RECORD_S = 2;
/**
 * Each case: frames after a switch are dropped for this long (a hidden interface or a different
 * scale takes a frame or two to settle), then recorded for `RECORD`.
 */
export const PART_SWITCH_S = 1.2;
export const PART_RECORD_S = 3;
/** The heat case: the main thread busy this long, then the frame time each second for `HEAT_S`. */
export const HEAT_LOAD_S = 3;
export const HEAT_S = 15;

/** The whole test from the first frame in the game, in seconds (the loading before it aside). */
export function partsSeconds(cases: readonly PartCase[] = PART_CASES): number {
  return (
    PARTS_SETTLE_S +
    cases.reduce(
      (sum, c) =>
        sum +
        BASE_SWITCH_S +
        BASE_RECORD_S +
        (c === 'heat' ? HEAT_LOAD_S + HEAT_S : PART_SWITCH_S + PART_RECORD_S),
      0,
    )
  );
}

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
  /** The case, or `base:` and the case for the block of everything on before it. */
  part: string;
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

/** A row's label: the case's, or "Everything on" for the block before it. */
export const labelOf = (part: string): string =>
  part.startsWith('base:') ? 'Everything on' : (PART_LABEL[part as PartCase] ?? part);

/** Each case beside the block of everything on just before it. */
export interface PartCompare {
  part: PartCase;
  label: string;
  base: PartRow;
  run: PartRow;
  /** How much faster the case ran than its block (0.3: 30 % less time a frame; negative: slower). */
  saved: number;
}

export function compareParts(rows: readonly PartRow[]): PartCompare[] {
  const by = new Map(rows.map((r) => [r.part, r]));
  return PART_CASES.flatMap((part) => {
    const base = by.get(`base:${part}`);
    const run = by.get(part);
    if (!base || !run) return [];
    const saved = base.medianMs > 0 ? (base.medianMs - run.medianMs) / base.medianMs : 0;
    return [{ part, label: PART_LABEL[part], base, run, saved }];
  });
}

/** The heat case's frame time, second by second (a median each), from its frames' times. */
export function perSecond(
  frames: readonly { at: number; frameMs: number }[],
  seconds = HEAT_S,
): number[] {
  const out: number[] = [];
  for (let i = 0; i < seconds; i++) {
    const these = frames.filter((f) => f.at >= i && f.at < i + 1).map((f) => f.frameMs);
    out.push(these.length ? median(these) : 0);
  }
  return out;
}

/** A case counts as saving time when it runs at least this much faster than its own block. */
export const CLEAR_SAVING = 0.25;

/**
 * Which explanation the numbers fit (#412):
 * A, the interface's updates: hiding or freezing the interface saves time, or rewriting the touch
 * controls every frame costs it, compared case by case with the block before.
 * B, the phone's clocks: just after a full load the phone runs clearly faster than just before
 * it, and the cases that were fast in the first version are not faster than their own blocks.
 */
export function verdict(
  compared: readonly PartCompare[],
  heat: readonly number[] | null,
): { fits: 'A' | 'B' | 'both' | 'unclear'; why: string } {
  const saved = (p: PartCase) => compared.find((c) => c.part === p)?.saved ?? null;
  const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)} %`);
  const ui = saved('interface');
  const frozen = saved('uiFrozen');
  const touch = saved('touchHidden');
  const always = saved('touchAlways');
  const a =
    (ui ?? 0) >= CLEAR_SAVING &&
    ((frozen ?? 0) >= CLEAR_SAVING || (touch ?? 0) >= CLEAR_SAVING || -(always ?? 0) >= 0.1);
  const base = compared.find((c) => c.part === 'heat')?.base.medianMs ?? 0;
  const early = heat && heat.length >= 6 ? median(heat.slice(1, 6).filter((x) => x > 0)) : 0;
  const heatSaved = base > 0 && early > 0 ? (base - early) / base : null;
  const fastFour = (['post', 'interface', 'simulation', 'messages'] as const)
    .map(saved)
    .filter((x): x is number => x !== null);
  const fourFast = fastFour.filter((x) => x >= CLEAR_SAVING).length;
  const b = (heatSaved ?? 0) >= CLEAR_SAVING && fourFast <= 1;
  const why = `interface ${pct(ui)}, frozen ${pct(frozen)}, touch hidden ${pct(touch)}, touch every frame ${pct(
    always === null ? null : -always,
  )} slower; after load ${pct(heatSaved)} faster; ${fourFast} of the first version's 4 fast cases fast again`;
  if (a && b) return { fits: 'both', why };
  if (a) return { fits: 'A', why };
  if (b) return { fits: 'B', why };
  return { fits: 'unclear', why };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * Each case's numbers from its recorded frames, and from the simulation worker's reports in that
 * time (one every `ticksPerReport` ticks) over `seconds`.
 */
export function summariseParts(
  cases: ReadonlyMap<string, readonly PartFrame[]>,
  sims: ReadonlyMap<string, readonly TickTimingSummary[]> = new Map(),
  seconds: number | ((part: string) => number) = PART_RECORD_S,
  ticksPerReport = SERVER_TICK_HZ,
): PartRow[] {
  return [...cases].map(([part, frames]) => {
    const gpu = frames.flatMap((f) => (f.gpuMs === null ? [] : [f.gpuMs]));
    const reports = sims.get(part) ?? [];
    const span = typeof seconds === 'number' ? seconds : seconds(part);
    return {
      part,
      label: labelOf(part),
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
      ticksPerS: reports.length ? (reports.length * ticksPerReport) / span : null,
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
export function partsText(
  rows: readonly PartRow[],
  env: Record<string, string>,
  heat: readonly number[] | null = null,
): string {
  const compared = compareParts(rows);
  const v = verdict(compared, heat);
  const lines = [
    'Speed test v2 (#412)',
    ...Object.entries(env).map(([k, v]) => `${k}: ${v}`),
    `fits: ${v.fits} (${v.why})`,
    'case | block ms -> case ms (saved) | slowest 5% ms | longest ms | script ms block -> case | messages ms | sim ms/tick | ticks/s | draws | triangles | upload KB/frame | gpu ms',
    ...compared.map(({ label, base, run, saved }) =>
      [
        label,
        `${base.medianMs.toFixed(1)} -> ${run.medianMs.toFixed(1)} (${fps(run.medianMs)} fps, saved ${Math.round(saved * 100)} %)`,
        run.slowMs.toFixed(1),
        run.longestMs.toFixed(0),
        `${base.scriptMs.toFixed(1)} -> ${run.scriptMs.toFixed(1)}`,
        run.messagesMs.toFixed(1),
        run.simTickMs === null ? '-' : run.simTickMs.toFixed(2),
        run.ticksPerS === null ? '-' : run.ticksPerS.toFixed(0),
        Math.round(run.drawCalls),
        Math.round(run.triangles),
        run.uploadKb.toFixed(0),
        run.gpuMs === null ? '-' : run.gpuMs.toFixed(1),
      ].join(' | '),
    ),
    `after 3 s full load, ms each second: ${heat ? heat.map((x) => (x > 0 ? x.toFixed(0) : '–')).join(' ') : '-'}`,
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
  heat?: number[] | null;
  verdict?: ReturnType<typeof verdict>;
  error?: string;
}

/** One step of the test: the block of everything on before a case, or the case. */
interface Step {
  part: PartCase;
  base: boolean;
  /** Seconds dropped after the switch, then seconds recorded. */
  drop: number;
  record: number;
}

const STEPS: readonly Step[] = PART_CASES.flatMap((part) => [
  { part, base: true, drop: BASE_SWITCH_S, record: BASE_RECORD_S },
  part === 'heat'
    ? { part, base: false, drop: 0, record: HEAT_S }
    : { part, base: false, drop: PART_SWITCH_S, record: PART_RECORD_S },
]);

const keyOf = (step: Step) => (step.base ? `base:${step.part}` : step.part);

/** The cards and the guide over the game: what `cardsHidden` hides. */
const CARDS = '[data-testid="guide-line"], [data-testid$="-card"], [data-testid$="-notice"]';

export class PartsTest {
  readonly status: PartsState = { state: 'loading', mode: 'parts', part: null, rows: null };
  private readonly monitor: PerfMonitor;
  private readonly doc: Document;
  private readonly preset: string;
  private ctx: DirectorContext | null = null;
  private held: { position: number[]; quaternion: number[] } | null = null;
  private startedAt = -1;
  private warm: 'before' | 'on' | 'done' = 'before';
  private stepIndex = -1;
  private stepAt = 0;
  private readonly frames = new Map<string, PartFrame[]>();
  private readonly sims = new Map<string, TickTimingSummary[]>();
  private readonly heatFrames: { at: number; frameMs: number }[] = [];
  private lastSim: TickTimingSummary | null = null;
  private messagesAt = 0;
  private uploads: { take(): number } | null = null;
  private banner: HTMLElement | null = null;
  private frozen: HTMLElement | null = null;
  private readonly hidden: HTMLElement[] = [];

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
    if (this.stepIndex < 0) {
      // The post stack off for a moment while settling: the programs the frame needs without it
      // compile now, not in the middle of a case.
      if (this.warm === 'before' && t >= PARTS_WARM_AT_S) {
        this.warm = 'on';
        this.ctx?.parts?.set('post', false);
      } else if (this.warm === 'on' && t >= PARTS_WARM_AT_S + PARTS_WARM_S) {
        this.warm = 'done';
        this.ctx?.parts?.set('post', true);
      }
      this.say(`Speed test: settling ${Math.max(0, Math.ceil(PARTS_SETTLE_S - t))} s`);
      if (t >= PARTS_SETTLE_S) this.nextStep(now);
    } else {
      const step = STEPS[this.stepIndex]!;
      if ((now - this.stepAt) / 1000 >= step.drop + step.record) this.nextStep(performance.now());
    }
    return null;
  }

  private nextStep(now: number): void {
    const was = STEPS[this.stepIndex];
    if (was && !was.base) this.set(was.part, true);
    this.stepIndex++;
    const step = STEPS[this.stepIndex];
    if (!step) {
      this.finish();
      return;
    }
    this.status.state = 'running';
    this.status.part = step.part;
    this.frames.set(keyOf(step), []);
    this.sims.set(keyOf(step), []);
    const n = PART_CASES.indexOf(step.part) + 1;
    this.say(
      `Speed test ${n}/${PART_CASES.length}: ${step.base ? 'everything on' : PART_LABEL[step.part]}`,
    );
    if (!step.base) {
      if (step.part === 'heat') {
        // Full load on the main thread, in one piece, as the first version's 4.5 s stall was.
        const until = performance.now() + HEAT_LOAD_S * 1000;
        let spin = 0;
        while (performance.now() < until) spin = (spin + Math.sqrt(spin + 1)) % 1e6;
        this.status.heat = spin < 0 ? null : [];
        now = performance.now();
      } else this.set(step.part, false);
    }
    this.stepAt = now;
  }

  private set(part: PartCase, on: boolean): void {
    const ui = this.doc.getElementById('ui');
    switch (part) {
      case 'heat':
        return;
      case 'interface':
        if (ui) ui.style.visibility = on ? '' : 'hidden';
        return;
      case 'uiFrozen':
        // The same picture, but nothing written to what is shown: a still copy in its place,
        // while the live interface goes on taking messages unseen.
        if (!ui) return;
        if (!on) {
          const copy = ui.cloneNode(true) as HTMLElement;
          copy.id = 'ui-frozen';
          copy.style.pointerEvents = 'none';
          ui.style.display = 'none';
          ui.after(copy);
          this.frozen = copy;
        } else {
          this.frozen?.remove();
          this.frozen = null;
          ui.style.display = '';
        }
        return;
      case 'touchHidden':
      case 'cardsHidden': {
        if (on) {
          for (const el of this.hidden.splice(0)) el.style.visibility = '';
          return;
        }
        const sel = part === 'touchHidden' ? '[data-testid="touch-controls"]' : CARDS;
        for (const el of this.doc.querySelectorAll<HTMLElement>(sel)) {
          el.style.visibility = 'hidden';
          this.hidden.push(el);
        }
        return;
      }
      case 'touchAlways':
        domWrites.always = !on;
        return;
      default:
        this.ctx?.parts?.set(part, on);
    }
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
    const step = STEPS[this.stepIndex];
    if (!step) return;
    const at = (performance.now() - this.stepAt) / 1000;
    if (at < step.drop) return;
    if (step.part === 'heat' && !step.base)
      this.heatFrames.push({ at: at - step.drop, frameMs: sample.frameMs });
    if (sim) this.sims.get(keyOf(step))?.push(sim);
    this.frames.get(keyOf(step))?.push({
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
    const rows = summariseParts(this.frames, this.sims, (part) => {
      const step = STEPS.find((s) => keyOf(s) === part);
      return step ? step.record : PART_RECORD_S;
    });
    const heat = perSecond(this.heatFrames);
    this.status.rows = rows;
    this.status.heat = heat;
    this.status.verdict = verdict(compareParts(rows), heat);
    this.status.part = null;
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
        .slice(0, 48),
      screen: `${innerWidth}×${innerHeight} @${devicePixelRatio}`,
    };
    console.info('[parts]', JSON.stringify({ env, rows, heat, verdict: this.status.verdict }));
    showPartsCard(this.doc, rows, env, heat);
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

/** One upright screen: a row a case beside its own block, and which explanation fits. */
export function showPartsCard(
  doc: Document,
  rows: readonly PartRow[],
  env: Record<string, string>,
  heat: readonly number[] | null = null,
): HTMLElement {
  const card = doc.createElement('section');
  card.dataset.testid = 'parts-results';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Speed test results');
  card.style.cssText =
    'position:fixed;inset:0;z-index:2000;overflow:auto;padding:calc(env(safe-area-inset-top) + 8px) 8px 8px;box-sizing:border-box;background:#0a0c0b;color:#e8e2d6;font:12px/1.25 system-ui,sans-serif;-webkit-text-size-adjust:100%';
  const compared = compareParts(rows);
  const v = verdict(compared, heat);
  const cell = (text: string, strong = false, color = '') =>
    `<td style="padding:3px 3px;text-align:right;${strong ? 'font-weight:700;' : ''}${color ? `color:${color};` : ''}">${text}</td>`;
  const grey = (text: string) => `<br><span style="color:#9a958a">${text}</span>`;
  const body = compared
    .map(({ label, base, run, saved }) => {
      const tone =
        saved > CLEAR_SAVING ? '#ffb070' : saved > 0.1 ? '#e8d9a0' : saved < -0.1 ? '#9ec4ff' : '';
      return `<tr style="border-top:1px solid #2a2a26"><td style="padding:3px 3px">${label}</td>${cell(
        `${run.medianMs.toFixed(1)}${grey(`was ${base.medianMs.toFixed(1)}`)}`,
        true,
        tone,
      )}${cell(`${Math.round(saved * 100)}%`, false, tone)}${cell(
        `${run.slowMs.toFixed(0)}${grey(run.longestMs.toFixed(0))}`,
      )}${cell(`${run.scriptMs.toFixed(1)}${grey(`was ${base.scriptMs.toFixed(1)}`)}`)}${cell(
        `${run.simTickMs === null ? '–' : run.simTickMs.toFixed(1)}${grey(run.ticksPerS === null ? '–' : `${run.ticksPerS.toFixed(0)}/s`)}`,
      )}${cell(`${Math.round(run.drawCalls)}${grey(`${run.uploadKb.toFixed(0)} KB`)}`)}</tr>`;
    })
    .join('');
  const fits = {
    A: 'A: the interface\u2019s updates',
    B: 'B: the phone\u2019s clocks',
    both: 'both A and B',
    unclear: 'unclear',
  }[v.fits];
  card.innerHTML = `
    <h1 style="margin:0 0 2px;font:700 17px system-ui,sans-serif">Speed test v2</h1>
    <p style="margin:0 0 6px;color:#b8b2a6">${Object.entries(env)
      .map(([k, v]) => `${k} ${v}`)
      .join(' · ')}</p>
    <p data-testid="parts-verdict" style="margin:0 0 6px;font-weight:700;color:#ffd9a8">Fits: ${fits}<br><span style="font-weight:400;color:#b8b2a6">${v.why}</span></p>
    <table style="width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums">
      <thead style="color:#b8b2a6;font-size:11px"><tr>
        <th style="text-align:left;padding:3px">Case</th>
        <th style="text-align:right;padding:3px">ms (block)</th>
        <th style="text-align:right;padding:3px">Saved</th>
        <th style="text-align:right;padding:3px">Slow 5% longest</th>
        <th style="text-align:right;padding:3px">Script ms</th>
        <th style="text-align:right;padding:3px">Sim ms ticks</th>
        <th style="text-align:right;padding:3px">Draws up</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    <p data-testid="parts-heat" style="margin:6px 0 0">After 3 s full load, ms each second: <b>${heat ? heat.map((x) => (x > 0 ? x.toFixed(0) : '–')).join(' ') : '–'}</b></p>
    <p style="margin:6px 0;color:#b8b2a6">Each case is compared with the 3 s of everything on just before it. Orange: over 25 % faster than its block; blue: over 10 % slower. Take one screenshot of this screen.</p>`;
  const actions = doc.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
  const button = (label: string, testId: string, onClick: () => void) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.testid = testId;
    b.style.cssText =
      'flex:1 1 100px;min-height:44px;font:600 15px system-ui,sans-serif;color:#f1e9dc;background:#3a2a1c;border:1px solid #8a6a44;border-radius:8px';
    b.addEventListener('click', onClick);
    actions.append(b);
  };
  button('Copy results', 'parts-copy', () => {
    void navigator.clipboard?.writeText(partsText(rows, env, heat)).catch(() => undefined);
  });
  button('Run again', 'parts-again', () => location.reload());
  // The menu again: the options the test started with are forgotten (`?bench=` in the address stays).
  button('Menu', 'parts-menu', () => startWith(null));
  card.append(actions);
  doc.body.append(card);
  return card;
}
