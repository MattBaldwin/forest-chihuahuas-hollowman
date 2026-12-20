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

/**
 * Measures each frame of the main loop. `main.ts` brackets the frame:
 *
 *     monitor.beginFrame(dt); scenes.frame(...); monitor.sceneDone(); ...; monitor.endFrame();
 *
 * CPU time is split by subtraction: `render` is the time inside `WebGLRenderer.render` (every
 * pass, timed by wrapping it), `sim` is what the scene marked with `framePhases`, `scene` is the
 * rest of the scene's frame, and `ui` is everything after it (overlay, store updates).
 */
export class PerfMonitor {
  readonly renderer: WebGLRenderer;
  level: QualityLevel;
  private readonly gpuTimer: GpuTimer | null;
  private readonly memory: GpuMemoryTracker | null;
  private readonly unwrapRender: () => void;
  private renderMs = 0;
  private frameStart = 0;
  private sceneEnd = 0;
  private sceneStart = 0;
  private lastDt = 0;
  private lastNow = -1;
  private shadowLights = 0;
  /** Scenes rendered this frame (the game scene and the post passes' own small scenes). */
  private readonly scenes = new Set<Scene>();
  private current: FrameSample | null = null;

  constructor(renderer: WebGLRenderer, level: QualityLevel) {
    this.renderer = renderer;
    this.level = level;
    renderer.info.autoReset = false;
    const gl = renderer.getContext();
    this.gpuTimer = GpuTimer.create(gl);
    this.memory = trackGpuMemory(gl);
    // Time every render call (the post stack makes several per frame).
    const original = renderer.render;
    renderer.render = (scene, camera) => {
      this.scenes.add(scene as Scene);
      const t = performance.now();
      original.call(renderer, scene, camera);
      this.renderMs += performance.now() - t;
    };
    this.unwrapRender = () => {
      renderer.render = original;
    };
  }

  get gpuTimerSupported(): boolean {
    return this.gpuTimer !== null;
  }

  /** `now` is the frame's rAF timestamp: frame time is measured from it, unclamped. */
  beginFrame(now: number): void {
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
    this.gpuTimer?.end();
    this.sceneEnd = performance.now();
  }

  /** Finish the frame and build its sample. */
  endFrame(): FrameSample {
    const end = performance.now();
    const sim = framePhases.take('sim');
    const sceneTotal = this.sceneEnd - this.sceneStart;
    const render = this.renderMs;
    const { render: r, memory, programs } = this.renderer.info;
    // A short walk (instancing keeps the graph small); outside the frame's CPU timings.
    let n = 0;
    if (this.renderer.shadowMap.enabled)
      for (const scene of this.scenes) n += countShadowLights(scene);
    this.shadowLights = n;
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
      gpuMemory: this.memory?.snapshot() ?? null,
      shadowLights: this.shadowLights,
      heapBytes: perf.memory?.usedJSHeapSize ?? null,
      net: netMeter.read(),
      simTick: simTimings.get(),
    };
    return this.current;
  }

  /** The last finished frame's sample. */
  get sample(): FrameSample | null {
    return this.current;
  }

  dispose(): void {
    this.unwrapRender();
    this.gpuTimer?.dispose();
    this.memory?.dispose();
    this.renderer.info.autoReset = true;
  }
}
