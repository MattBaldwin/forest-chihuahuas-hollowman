import type { Object3D, Scene, WebGLRenderer } from 'three';
import type { TickTimingSummary } from '@fch/sim';
import type { QualityLevel } from '../quality';
import { framePhases } from './frame-phases';
import { trackGpuMemory, type GpuMemorySnapshot, type GpuMemoryTracker } from './gpu-memory';
import { GpuTimer } from './gpu-timer';
import { netMeter, type NetRates } from './net-meter';
import { simTimings } from './sim-timings';

/** Everything measured about one frame (#156). Times in ms. */
export interface FrameSample {
  /** Wall time since the previous frame. */
  frameMs: number;
  cpu: { sim: number; scene: number; render: number; ui: number; total: number };
  /** GPU time of a recent frame, or null where the timer extension is missing. */
  gpuMs: number | null;
  /** Whole frame, every pass (`info.autoReset` is off; reset once per frame). */
  drawCalls: number;
  triangles: number;
  programs: number;
  geometries: number;
  textures: number;
  /** GPU memory in textures, render buffers and the canvas (null if not tracked). */
  gpuMemory: GpuMemorySnapshot | null;
  /** Visible lights that cast shadows this frame (0 while the renderer's shadows are off). */
  shadowLights: number;
  /** Used JS heap in bytes (Chromium only), else null. */
  heapBytes: number | null;
  net: NetRates;
  /** The authority's tick timings when it runs in this page (single player). */
  simTick: TickTimingSummary | null;
}

interface MemoryInfo {
  usedJSHeapSize: number;
}

/** Count visible lights that cast shadows (a scene graph walk; call sparingly). */
export function countShadowLights(root: Object3D): number {
  let n = 0;
  root.traverseVisible((o) => {
    const light = o as Object3D & { isLight?: boolean; castShadow: boolean };
    if (light.isLight && light.castShadow) n++;
  });
  return n;
}

/** Who has the monitor on. */
export type PerfUser = 'overlay' | 'bench';

/** How often the costlier fields (scene walk for shadow lights, GPU memory sum) refresh. */
export const DETAIL_INTERVAL_MS = 250;

/**
 * Measures each frame of the main loop. `main.ts` brackets the frame:
 *
 *     monitor.beginFrame(now); scenes.frame(...); monitor.sceneDone(); ...; monitor.endFrame();
 *
 * CPU time is split by subtraction: `render` is the time inside `WebGLRenderer.render` (every
 * pass, timed by wrapping it), `sim` is what the scene marked with `framePhases`, `scene` is the
 * rest of the scene's frame, and `ui` is everything after it (overlay, store updates).
 *
 * It costs nothing until something turns it on (`setActive`): the overlay while it is visible,
 * the benchmark while it runs. Until then the three calls return at once, `render` is not
 * wrapped, `info.autoReset` keeps Three's default, no GPU timer queries are issued, frame phases
 * are not timed and the network meter does not count. GPU memory is counted only when the page
 * is opened to measure (`trackMemory`), because the tracker must be installed before the first
 * upload. While on, the shadow-light walk and the GPU-memory sum refresh at 4 Hz
 * (`DETAIL_INTERVAL_MS`), or every frame when `detailEveryFrame` is set (the CI views).
 */
export class PerfMonitor {
  readonly renderer: WebGLRenderer;
  level: QualityLevel;
  /** Refresh shadow lights and GPU memory every frame instead of at 4 Hz. */
  detailEveryFrame = false;
  private readonly users = new Set<PerfUser>();
  private gpuTimer: GpuTimer | null = null;
  private readonly memory: GpuMemoryTracker | null;
  private readonly originalRender: WebGLRenderer['render'];
  private readonly timedRender: WebGLRenderer['render'];
  private contextLost = false;
  private renderMs = 0;
  private frameStart = 0;
  private sceneEnd = 0;
  private sceneStart = 0;
  private lastDt = 0;
  private lastNow = -1;
  private lastDetail = -Infinity;
  private shadowLights = 0;
  private gpuMemory: GpuMemorySnapshot | null = null;
  /** Scenes rendered this frame (the game scene and the post passes' own small scenes). */
  private readonly scenes = new Set<Scene>();
  private current: FrameSample | null = null;

  constructor(renderer: WebGLRenderer, level: QualityLevel, opts: { trackMemory?: boolean } = {}) {
    this.renderer = renderer;
    this.level = level;
    const gl = renderer.getContext();
    this.memory = opts.trackMemory ? trackGpuMemory(gl) : null;
    this.originalRender = renderer.render;
    const original = this.originalRender;
    // Time every render call (the post stack makes several per frame). Installed only while on.
    this.timedRender = (scene, camera) => {
      this.scenes.add(scene as Scene);
      const t = performance.now();
      original.call(renderer, scene, camera);
      this.renderMs += performance.now() - t;
    };
    const canvas = renderer.domElement as HTMLCanvasElement | undefined;
    canvas?.addEventListener?.('webglcontextlost', this.onContextLost);
    canvas?.addEventListener?.('webglcontextrestored', this.onContextRestored);
  }

  private readonly onContextLost = (): void => {
    this.contextLost = true;
    this.gpuTimer?.lost();
    this.gpuTimer = null;
  };

  private readonly onContextRestored = (): void => {
    this.contextLost = false;
    if (this.active) this.gpuTimer = GpuTimer.create(this.renderer.getContext());
  };

  /** Whether anything has the monitor on. */
  get active(): boolean {
    return this.users.size > 0;
  }

  /** Turn measuring on or off for one user; it stays on while any user wants it. */
  setActive(user: PerfUser, on: boolean): void {
    const was = this.active;
    if (on) this.users.add(user);
    else this.users.delete(user);
    if (this.active === was) return;
    if (this.active) this.start();
    else this.stop();
  }

  private start(): void {
    this.renderer.info.autoReset = false;
    this.renderer.render = this.timedRender;
    if (!this.contextLost) this.gpuTimer = GpuTimer.create(this.renderer.getContext());
    framePhases.enabled = true;
    netMeter.enabled = true;
    simTimings.setWanted(true);
    this.lastNow = -1;
    this.lastDetail = -Infinity;
  }

  private stop(): void {
    this.renderer.render = this.originalRender;
    this.renderer.info.autoReset = true;
    this.gpuTimer?.dispose();
    this.gpuTimer = null;
    framePhases.enabled = false;
    netMeter.enabled = false;
    simTimings.setWanted(false);
    this.current = null;
  }

  get gpuTimerSupported(): boolean {
    return this.gpuTimer !== null;
  }

  /** Whether GPU memory is being counted (the page was opened with `?stats=1` or `?bench=`). */
  get tracksMemory(): boolean {
    return this.memory !== null;
  }

  /** `now` is the frame's rAF timestamp: frame time is measured from it, unclamped. */
  beginFrame(now: number): void {
    if (!this.active) return;
    this.lastDt = this.lastNow < 0 ? 0 : now - this.lastNow;
    this.lastNow = now;
    this.renderer.info.reset();
    this.renderMs = 0;
    this.scenes.clear();
    framePhases.take('sim');
    this.frameStart = performance.now();
    this.gpuTimer?.begin();
    this.sceneStart = this.frameStart;
  }

  /** The scene's frame (update and render) is done. */
  sceneDone(): void {
    if (!this.active) return;
    this.gpuTimer?.end();
    this.sceneEnd = performance.now();
  }

  /** Finish the frame and build its sample (null while off). */
  endFrame(): FrameSample | null {
    if (!this.active) return null;
    const end = performance.now();
    const sim = framePhases.take('sim');
    const sceneTotal = this.sceneEnd - this.sceneStart;
    const render = this.renderMs;
    const { render: r, memory, programs } = this.renderer.info;
    // The costlier fields, outside the frame's CPU timings: at 4 Hz unless asked for every frame.
    if (this.detailEveryFrame || end - this.lastDetail >= DETAIL_INTERVAL_MS) {
      this.lastDetail = end;
      let n = 0;
      if (this.renderer.shadowMap.enabled)
        for (const scene of this.scenes) n += countShadowLights(scene);
      this.shadowLights = n;
      this.gpuMemory = this.memory?.snapshot() ?? null;
    }
    const perf = performance as Performance & { memory?: MemoryInfo };
    this.current = {
      frameMs: this.lastDt,
      cpu: {
        sim,
        render,
        scene: Math.max(0, sceneTotal - sim - render),
        ui: Math.max(0, end - this.sceneEnd),
        total: end - this.frameStart,
      },
      gpuMs: this.gpuTimer?.ms ?? null,
      drawCalls: r.calls,
      triangles: r.triangles,
      programs: programs?.length ?? 0,
      geometries: memory.geometries,
      textures: memory.textures,
      gpuMemory: this.gpuMemory,
      shadowLights: this.shadowLights,
      heapBytes: perf.memory?.usedJSHeapSize ?? null,
      net: netMeter.read(),
      simTick: simTimings.get(),
    };
    return this.current;
  }

  /** The last finished frame's sample (null while off). */
  get sample(): FrameSample | null {
    return this.current;
  }

  dispose(): void {
    this.users.clear();
    this.stop();
    this.memory?.dispose();
    const canvas = this.renderer.domElement as HTMLCanvasElement | undefined;
    canvas?.removeEventListener?.('webglcontextlost', this.onContextLost);
    canvas?.removeEventListener?.('webglcontextrestored', this.onContextRestored);
  }
}
