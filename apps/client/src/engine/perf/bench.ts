/**
 * Hands-free benchmark (#156): `?bench=1` (or Settings → Run benchmark) boots single player with
 * the fixed seed, 10 players (the local one and 9 scripted bots) and 40 chihuahua stand-ins
 * following them, then flies `BenchPath` for 60 s with no input and shows a results card.
 * `?bench=views` holds the fixed CI viewpoints instead and records their counters.
 *
 * Results are also on `window.__FCH_BENCH__` (`{ state, result }`), which `pnpm perf:check`
 * reads in CI. Lazy-loaded: none of this is in the menu bundle.
 */
import { Group, type Object3D, type PerspectiveCamera } from 'three';
import { mergeStatic } from '../look/merge-static';
import { createChihuahua, createHollowman } from '../../lookdev/stand-ins';
import type { QualityLevel } from '../quality';
import { BENCH_DURATION_S, BENCH_VIEWS, BenchPath, type CameraPose } from './bench-path';
import { showResultsCard } from './bench-card';
import { summarise, type BenchResult, type ViewCounters } from './bench-results';
import { gpuName } from './device-info';
import { watchLoadTasks } from './load-tasks';
import type { FrameSample, PerfMonitor } from './perf-monitor';
import { sceneDirector, type DirectorContext, type SceneDirector } from './scene-director';
import { ProgramCensusRecorder } from './program-census';

import { benchModeFromSearch, type BenchMode } from './bench-url';

export { benchModeFromSearch, type BenchMode };

/** Chihuahuas per player (bible: up to 4 per party; 10 players → 40). */
export const CHIHUAHUAS_PER_PLAYER = 4;
/** Frames ignored at the start of the path (first-use shader compiles and uploads). */
const WARMUP_S = 1;
/** Frames to settle, then frames to record, at each CI view. */
const VIEW_SETTLE_FRAMES = 4;
const VIEW_RECORD_FRAMES = 3;
/**
 * The sim tick the CI views start at (15 s of sim at 20 Hz). The bots walk on the sim's clock, so
 * starting at a fixed tick shows them where they were in every run, however long the load took
 * (#339: the shader warm-up made loading 0.4 s longer and moved them). Above any load seen so far.
 */
export const VIEW_START_TICK = 300;

export interface BenchState {
  state: 'loading' | 'running' | 'done' | 'failed';
  mode: BenchMode;
  result: BenchResult | null;
  error?: string;
}

/** A chihuahua stand-in merged to a few draw calls, like a skinned model would be. */
function chihuahuaPack(count: number): Object3D[] {
  const proto = createChihuahua();
  const merged = mergeStatic(proto.root);
  merged.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  const list: Object3D[] = [];
  for (let i = 0; i < count; i++) {
    const c = merged.clone();
    list.push(c);
  }
  return list;
}

/**
 * Whether to add the stand-in load (40 chihuahuas, the Hollowman). On for the path: it projects
 * the bible's "10 players + 40 chihuahuas" load before those creatures exist in the sim. Off for
 * the CI views, which gate the game as it is. `?standins=1|0` overrides.
 */
/**
 * `?benchAt=<seconds>` pins the path at one moment (for same-view captures, #31), or null. The
 * run then never finishes on its own.
 */
export function benchAtFromSearch(search: string): number | null {
  const v = new URLSearchParams(search).get('benchAt');
  if (v === null || v.trim() === '') return null;
  const t = Number(v);
  return Number.isFinite(t) && t >= 0 ? t : null;
}

export function standInsFromSearch(search: string, mode: BenchMode): boolean {
  const v = new URLSearchParams(search).get('standins');
  if (v === '1') return true;
  if (v === '0') return false;
  return mode === 'path';
}

export class Benchmark {
  readonly mode: BenchMode;
  readonly standIns: boolean;
  readonly preset: QualityLevel;
  readonly status: BenchState;
  private readonly monitor: PerfMonitor;
  private readonly doc: Document;
  private readonly seed: string;
  private path: BenchPath | null = null;
  private ctx: DirectorContext | null = null;
  private readonly extras = new Group();
  private dogs: Object3D[] = [];
  private startedAt = -1;
  private elapsed = 0;
  private readonly pinnedAt = benchAtFromSearch(location.search);
  private readonly samples: FrameSample[] = [];
  private viewIndex = 0;
  private viewFrame = 0;
  /** The sim tick the views started at (null until then, or when the scene gives no tick). */
  private viewStartTick: number | null = null;
  private viewsStarted = false;
  private readonly views: Record<string, ViewCounters> = {};
  private loadTasks: ReturnType<typeof watchLoadTasks> | null = null;
  /** Which shader programs the run holds, and why (#339). */
  private readonly census: ProgramCensusRecorder;

  constructor(opts: {
    mode: BenchMode;
    preset: QualityLevel;
    monitor: PerfMonitor;
    seed: string;
    doc?: Document;
  }) {
    this.mode = opts.mode;
    this.preset = opts.preset;
    this.monitor = opts.monitor;
    this.seed = opts.seed;
    this.doc = opts.doc ?? document;
    this.standIns = standInsFromSearch(location.search, this.mode);
    this.status = { state: 'loading', mode: this.mode, result: null };
    // Before the game scene loads, so the warm-up's compiles are seen.
    this.census = new ProgramCensusRecorder(this.monitor.renderer);
    Object.assign(globalThis, { __FCH_BENCH__: this.status });
  }

  /** The director the game scene drives (registered by `start`). */
  readonly director: SceneDirector = {
    load: (ctx) => {
      this.ctx = ctx;
      const trail = ctx.world.trails[0]?.points;
      if (!trail) throw new Error('The benchmark needs a world with a trail');
      this.path = new BenchPath({ trail, heightAt: ctx.heightAt });
      if (!this.standIns) return;
      const hollowman = createHollowman();
      const m = this.path.hollowman;
      hollowman.root.position.set(m.x, m.y, m.z);
      hollowman.root.rotation.y = this.path.hollowmanYaw;
      const merged = mergeStatic(hollowman.root);
      merged.traverse((o) => (o.castShadow = true));
      this.extras.add(merged);
      const players = [...ctx.players()].length || 10;
      this.dogs = chihuahuaPack(players * CHIHUAHUAS_PER_PLAYER);
      this.extras.add(...this.dogs);
      ctx.applyLook(this.extras);
      ctx.scene.add(this.extras);
    },
    frame: (dt, camera) => this.frame(dt, camera),
    unload: () => {
      this.extras.removeFromParent();
      this.ctx = null;
    },
  };

  private placeDogs(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const players = [...ctx.players()];
    if (players.length === 0) return;
    const t = this.elapsed;
    this.dogs.forEach((dog, i) => {
      const owner = players[i % players.length] as Object3D;
      const k = Math.floor(i / players.length);
      // Trot in a loose ring around the owner, each at its own pace.
      const a = t * (0.8 + 0.15 * k) + (k * Math.PI) / 2 + i * 0.37;
      const r = 1.1 + 0.25 * k;
      const x = owner.position.x + Math.cos(a) * r;
      const z = owner.position.z + Math.sin(a) * r;
      dog.position.set(x, ctx.heightAt(x, z), z);
      dog.rotation.y = -a;
    });
  }

  private frame(_dt: number, camera: PerspectiveCamera): { x: number; z: number } | null {
    const path = this.path;
    if (!path || this.status.state === 'failed') return null;
    if (this.startedAt < 0) {
      this.startedAt = performance.now();
      this.status.state = 'running';
      this.census.play();
    }
    // Wall-clock time, so the path takes 60 s even when frames are slow (CI's software GPU).
    if (this.pinnedAt !== null) this.elapsed = this.pinnedAt;
    else if (this.status.state === 'running')
      this.elapsed = (performance.now() - this.startedAt) / 1000;
    this.placeDogs();
    let pose: CameraPose;
    if (this.mode === 'views') {
      const view = BENCH_VIEWS[Math.min(this.viewIndex, BENCH_VIEWS.length - 1)]!;
      pose = path.view(view);
    } else {
      pose = path.pose(this.elapsed);
    }
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    camera.updateMatrixWorld();
    return { x: pose.position.x, z: pose.position.z };
  }

  /** Feed every frame's sample from the main loop. */
  record(sample: FrameSample): void {
    if (this.status.state !== 'running') return;
    if (this.mode === 'views') {
      this.recordView(sample);
      return;
    }
    if (this.elapsed >= WARMUP_S) this.samples.push(sample);
    if (this.elapsed >= BENCH_DURATION_S) this.finish(BENCH_DURATION_S - WARMUP_S);
  }

  private recordView(sample: FrameSample): void {
    if (!this.viewsStarted) {
      // Hold the first view until the sim reaches the start tick.
      const tick = this.ctx?.tick?.();
      if (tick !== undefined && tick < VIEW_START_TICK) return;
      this.viewsStarted = true;
      this.viewStartTick = tick ?? null;
    }
    const name = BENCH_VIEWS[this.viewIndex]!;
    this.viewFrame++;
    if (this.viewFrame > VIEW_SETTLE_FRAMES) {
      this.samples.push(sample);
      const v = (this.views[name] ??= {
        drawCalls: 0,
        triangles: 0,
        programs: 0,
        textureBytes: 0,
        memory: { textures: 0, renderbuffers: 0, canvas: 0, buffers: 0 },
        shadowLights: 0,
        frames: 0,
      });
      v.drawCalls = Math.max(v.drawCalls, sample.drawCalls);
      v.triangles = Math.max(v.triangles, sample.triangles);
      v.programs = Math.max(v.programs, sample.programs);
      const mem = sample.gpuMemory;
      if (mem && mem.totalBytes >= v.textureBytes) {
        v.textureBytes = mem.totalBytes;
        v.memory = {
          textures: mem.textureBytes,
          renderbuffers: mem.renderbufferBytes,
          canvas: mem.canvasBytes,
          buffers: mem.bufferBytes,
        };
      }
      v.shadowLights = Math.max(v.shadowLights, sample.shadowLights);
      v.frames++;
    }
    if (this.viewFrame >= VIEW_SETTLE_FRAMES + VIEW_RECORD_FRAMES) {
      this.viewIndex++;
      this.viewFrame = 0;
      if (this.viewIndex >= BENCH_VIEWS.length) this.finish(this.elapsed);
    }
  }

  private finish(durationS: number): void {
    const gl = this.monitor.renderer.getContext();
    const result = summarise(this.samples, {
      kind: this.mode,
      preset: this.preset,
      seed: this.seed,
      durationS,
      standIns: this.standIns,
      env: {
        gpu: gpuName(gl),
        userAgent: navigator.userAgent,
        viewport: {
          width: innerWidth,
          height: innerHeight,
          devicePixelRatio: devicePixelRatio,
        },
        drawingBuffer: { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight },
        gpuTimer: this.monitor.gpuTimerSupported,
        dynamicResolution: new URLSearchParams(location.search).get('dynres') !== '0',
      },
      ...(this.mode === 'views' ? { views: this.views } : {}),
    });
    result.load = this.loadTasks?.read() ?? null;
    result.programCensus = this.census.read();
    if (this.mode === 'views') result.viewStartTick = this.viewStartTick;
    result.streaming = this.ctx?.streaming?.() ?? null;
    this.loadTasks?.stop();
    this.status.result = result;
    this.status.state = 'done';
    this.monitor.setActive('bench', false);
    console.info('[bench]', JSON.stringify(result));
    showResultsCard(this.doc, result, { menuUrl: import.meta.env.BASE_URL });
  }

  fail(error: unknown): void {
    this.status.state = 'failed';
    this.monitor.setActive('bench', false);
    this.status.error = String(error);
    const p = this.doc.createElement('p');
    p.dataset.testid = 'bench-failed';
    p.textContent = `Benchmark failed: ${String(error)}`;
    p.style.cssText =
      'position:fixed;inset:auto 16px 16px;z-index:2000;padding:12px;background:#4a1d17;color:#fff;font:16px system-ui;border-radius:8px';
    this.doc.body.append(p);
  }

  /** Register the director; the caller then starts single player. */
  start(): void {
    // From before Play, so the load's long tasks are seen (bible NN 11, #161).
    this.loadTasks = watchLoadTasks();
    sceneDirector.set(this.director);
    // The CI views record shadow lights and GPU memory on every recorded frame.
    this.monitor.detailEveryFrame = this.mode === 'views';
    this.monitor.setActive('bench', true);
  }
}
