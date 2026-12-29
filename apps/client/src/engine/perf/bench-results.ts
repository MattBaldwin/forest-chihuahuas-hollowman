import type { LoadTasks } from './load-tasks';
import type { UploadSummary } from './upload-count';
import { quantile } from './quantile';
import type { QualityLevel } from '../quality';
import { FRAME_BUDGETS, budgetState, type BudgetState } from './budgets';
import type { FrameSample } from './perf-monitor';

const MB = 1024 * 1024;

/** Device and run details printed on the results card. */
export interface BenchEnvironment {
  /** Unmasked GPU string (`WEBGL_debug_renderer_info`) or the masked one. */
  gpu: string;
  userAgent: string;
  viewport: { width: number; height: number; devicePixelRatio: number };
  /** Drawing buffer at the end of the run (after any dynamic resolution). */
  drawingBuffer: { width: number; height: number };
  /** Whether GPU frame timing (`EXT_disjoint_timer_query_webgl2`) was available. */
  gpuTimer: boolean;
  dynamicResolution: boolean;
}

/** Counters of one fixed view (CI's deterministic numbers). */
export interface ViewCounters {
  drawCalls: number;
  triangles: number;
  programs: number;
  /** Total GPU memory: textures + render buffers + canvas (what the budget checks). */
  textureBytes: number;
  /** The parts of `textureBytes`, in bytes. */
  memory: { textures: number; renderbuffers: number; canvas: number; buffers?: number };
  shadowLights: number;
  frames: number;
}

export interface BenchResult {
  /** Bumped when the JSON's shape changes. */
  version: 1;
  kind: 'path' | 'views';
  preset: QualityLevel;
  seed: string;
  durationS: number;
  frames: number;
  env: BenchEnvironment;
  frameMs: { mean: number; p50: number; p95: number; p99: number; worst: number };
  /** Mean CPU ms per part of the frame. */
  cpuMs: { sim: number; scene: number; render: number; ui: number; total: number };
  /** GPU ms (median and p95), or null where unsupported. */
  gpuMs: { p50: number; p95: number } | null;
  drawCalls: { p50: number; max: number };
  triangles: { p50: number; max: number };
  programs: number;
  textureMB: number;
  /** Peak vertex and index buffer memory (not in `textureMB`; #31). */
  bufferMB?: number;
  /** Zone streaming over the run (#31): main-thread cost of loads and releases. */
  streaming?: StreamingStats | null;
  heapMB: number | null;
  /** The authority's sim tick (single player worker), last summary of the run. */
  simTickMs: { mean: number; p95: number } | null;
  /** Network rates (single player measures the messages it would send in multiplayer). */
  netKBps: { down: number; up: number };
  /** Whether the 40 chihuahua and Hollowman stand-ins were added (the path's projected load). */
  standIns: boolean;
  /** Per fixed view, in `kind: 'views'` runs. */
  views?: Record<string, ViewCounters>;
  /** Each headline value against the preset's budget. */
  verdict: Record<string, BudgetState>;
  /** The game load before the run: phase times and the longest main-thread task (#161). */
  load?: LoadTasks | null;
  /** Texture and buffer uploads over the path in the flight (#412, #439), counted per frame. */
  uploads?: UploadSummary | null;
  /** The same for the circle round the camp before the flight, after the warm-up (#439). */
  uploadsAtCamp?: UploadSummary | null;
}

/** What zone streaming did during a run (#31). */
export interface StreamingStats {
  /** Rings loaded and released. */
  acquired: number;
  released: number;
  /** The longest single streaming step on the main thread, in ms. */
  worstStepMs: number;
  /** Rings resident at the end of the run. */
  resident: number[];
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Summarise a run's frame samples (pure; unit tested). */
export function summarise(
  samples: readonly FrameSample[],
  meta: {
    kind: BenchResult['kind'];
    preset: QualityLevel;
    seed: string;
    durationS: number;
    env: BenchEnvironment;
    standIns: boolean;
    views?: Record<string, ViewCounters>;
  },
): BenchResult {
  const frame = samples.map((s) => s.frameMs);
  const mean = (f: (s: FrameSample) => number) =>
    samples.length > 0 ? samples.reduce((a, s) => a + f(s), 0) / samples.length : 0;
  const max = (f: (s: FrameSample) => number) => samples.reduce((a, s) => Math.max(a, f(s)), 0);
  const gpu = samples.map((s) => s.gpuMs).filter((v): v is number => v !== null);
  const heap = samples.map((s) => s.heapBytes).filter((v): v is number => v !== null);
  const last = samples[samples.length - 1];
  const b = FRAME_BUDGETS[meta.preset];
  const result: BenchResult = {
    version: 1,
    kind: meta.kind,
    preset: meta.preset,
    seed: meta.seed,
    durationS: r1(meta.durationS),
    frames: samples.length,
    env: meta.env,
    frameMs: {
      mean: r2(mean((s) => s.frameMs)),
      p50: r2(quantile(frame, 0.5)),
      p95: r2(quantile(frame, 0.95)),
      p99: r2(quantile(frame, 0.99)),
      worst: r2(max((s) => s.frameMs)),
    },
    cpuMs: {
      sim: r2(mean((s) => s.cpu.sim)),
      scene: r2(mean((s) => s.cpu.scene)),
      render: r2(mean((s) => s.cpu.render)),
      ui: r2(mean((s) => s.cpu.ui)),
      total: r2(mean((s) => s.cpu.total)),
    },
    gpuMs: gpu.length > 0 ? { p50: r2(quantile(gpu, 0.5)), p95: r2(quantile(gpu, 0.95)) } : null,
    drawCalls: {
      p50: quantile(
        samples.map((s) => s.drawCalls),
        0.5,
      ),
      max: max((s) => s.drawCalls),
    },
    triangles: {
      p50: quantile(
        samples.map((s) => s.triangles),
        0.5,
      ),
      max: max((s) => s.triangles),
    },
    programs: max((s) => s.programs),
    textureMB: r1(max((s) => s.gpuMemory?.totalBytes ?? 0) / MB),
    bufferMB: r1(max((s) => s.gpuMemory?.bufferBytes ?? 0) / MB),
    heapMB: heap.length > 0 ? r1(Math.max(...heap) / MB) : null,
    simTickMs: last?.simTick ? { mean: r2(last.simTick.mean), p95: r2(last.simTick.p95) } : null,
    netKBps: {
      down: r2((last?.net.downBytesPerSecond ?? 0) / 1024),
      up: r2((last?.net.upBytesPerSecond ?? 0) / 1024),
    },
    standIns: meta.standIns,
    verdict: {},
  };
  if (meta.views) result.views = meta.views;
  result.verdict = {
    frameP95: budgetState(result.frameMs.p95, b.frameMs),
    drawCalls: budgetState(result.drawCalls.max, b.drawCalls),
    triangles: budgetState(result.triangles.max, b.triangles),
    programs: budgetState(result.programs, b.programs),
    textureMemory: budgetState(result.textureMB * MB, b.textureBytes),
  };
  if (result.gpuMs) result.verdict.gpuP95 = budgetState(result.gpuMs.p95, b.frameMs);
  return result;
}

/** The results as plain text, for "copy results" (pasted into a chat or an issue). */
export function resultsText(r: BenchResult): string {
  const b = FRAME_BUDGETS[r.preset];
  const fps = r.frameMs.p50 > 0 ? 1000 / r.frameMs.p50 : 0;
  const lines = [
    `Forest Chihuahuas benchmark (${r.kind}) · ${r.preset}`,
    `GPU: ${r.env.gpu}`,
    `Screen: ${r.env.viewport.width}×${r.env.viewport.height} @${r.env.viewport.devicePixelRatio}x, buffer ${r.env.drawingBuffer.width}×${r.env.drawingBuffer.height}`,
    `Frames: ${r.frames} in ${r.durationS} s (~${fps.toFixed(0)} fps median)`,
    `Frame ms: p50 ${r.frameMs.p50} · p95 ${r.frameMs.p95} · p99 ${r.frameMs.p99} · worst ${r.frameMs.worst} (budget ${b.frameMs.toFixed(1)})`,
    `CPU ms: sim ${r.cpuMs.sim} · scene ${r.cpuMs.scene} · render ${r.cpuMs.render} · ui ${r.cpuMs.ui}`,
    `GPU ms: ${r.gpuMs ? `p50 ${r.gpuMs.p50} · p95 ${r.gpuMs.p95}` : 'n/a'}`,
    `Draw calls: p50 ${r.drawCalls.p50} · max ${r.drawCalls.max} (budget ${b.drawCalls})`,
    `Triangles: max ${r.triangles.max.toLocaleString('en-US')} (budget ${b.triangles.toLocaleString('en-US')})`,
    `Programs: ${r.programs} (budget ${b.programs}) · GPU memory: ${r.textureMB} MB (budget ${b.textureBytes / MB})`,
    `Heap: ${r.heapMB === null ? 'n/a' : `${r.heapMB} MB`} · Sim tick: ${r.simTickMs ? `${r.simTickMs.mean} ms (p95 ${r.simTickMs.p95})` : 'n/a'}`,
    `Net: ↓ ${r.netKBps.down} KB/s ↑ ${r.netKBps.up} KB/s`,
    `Browser: ${r.env.userAgent}`,
  ];
  return lines.join('\n');
}
