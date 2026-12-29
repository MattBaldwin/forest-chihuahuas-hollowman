import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { describe, expect, it, vi } from 'vitest';
import { QUALITY_LEVELS } from '../src/engine/quality';
import {
  FRAME_BUDGETS,
  GLOBAL_BUDGETS,
  WARN_FRACTION,
  budgetState,
} from '../src/engine/perf/budgets';
import {
  BENCH_DURATION_S,
  BENCH_VIEWS,
  BenchPath,
  FLIGHT_END_RADIUS,
  VIEW_RADII,
} from '../src/engine/perf/bench-path';
import { resultsText, summarise, type BenchEnvironment } from '../src/engine/perf/bench-results';
import { benchUrl } from '../src/engine/perf/bench-url';
import {
  benchAtFromSearch,
  benchStepFromSearch,
  pathTime,
  benchModeFromSearch,
  standInsFromSearch,
} from '../src/engine/perf/bench';
import {
  GpuMemoryTracker,
  bytesPerTexel,
  mipChainBytes,
  storageBytes,
} from '../src/engine/perf/gpu-memory';
import { NetMeter, SAMPLE_EVERY, netMeter } from '../src/engine/perf/net-meter';
import { PerfMonitor } from '../src/engine/perf/perf-monitor';
import { simTimings } from '../src/engine/perf/sim-timings';
import type { FrameSample } from '../src/engine/perf/perf-monitor';
import { overlayLines } from '../src/engine/perf/perf-overlay';
import { quantile } from '../src/engine/perf/quantile';
import { framePhases } from '../src/engine/perf/frame-phases';
import { LocalGameHost, TIMING_REPORT_TICKS } from '../src/net/local-host';
import { meterTransport } from '../src/net/metered-transport';
import type { GameTransport } from '../src/net/transport';

const MB = 1024 * 1024;

describe('performance budgets', () => {
  it('has the issue’s table, growing from Low to Ultra', () => {
    expect(FRAME_BUDGETS.MEDIUM).toMatchObject({
      drawCalls: 600,
      triangles: 800_000,
      textureBytes: 256 * MB,
      programs: 60,
      shadowLights: 1,
      localFlashlightShadow: true,
    });
    expect(FRAME_BUDGETS.LOW.frameMs).toBeCloseTo(1000 / 30);
    expect(FRAME_BUDGETS.MEDIUM.frameMs).toBeCloseTo(1000 / 60);
    for (let i = 1; i < QUALITY_LEVELS.length; i++) {
      const a = FRAME_BUDGETS[QUALITY_LEVELS[i - 1]!];
      const b = FRAME_BUDGETS[QUALITY_LEVELS[i]!];
      for (const key of ['drawCalls', 'triangles', 'textureBytes', 'programs'] as const)
        expect(b[key]).toBeGreaterThan(a[key]);
    }
    // The issue's CPU split is sim / render / UI; scene + render share its "render" number.
    const issueCpu = { LOW: [1, 6, 1], MEDIUM: [1, 5, 1], HIGH: [1, 6, 1], ULTRA: [1, 7, 1] };
    for (const level of QUALITY_LEVELS) {
      const { sim, scene, render, ui } = FRAME_BUDGETS[level].cpu;
      expect([sim, scene + render, ui]).toEqual(issueCpu[level]);
    }
    expect(GLOBAL_BUDGETS.ciSimTickMs).toBe(GLOBAL_BUDGETS.serverTickMs / 2);
    // Bible: under 40 kbps; the gate keeps headroom under it.
    expect(GLOBAL_BUDGETS.networkDownBytesPerSecond * 8).toBeLessThan(40_000);
  });

  it('judges values ok, near (above 85%) or over', () => {
    expect(budgetState(50, 100)).toBe('ok');
    expect(budgetState(100 * WARN_FRACTION + 1, 100)).toBe('warn');
    expect(budgetState(100, 100)).toBe('warn');
    expect(budgetState(101, 100)).toBe('over');
    expect(budgetState(1, 0)).toBe('ok');
  });
});

describe('benchmark path', () => {
  // A straight trail north out of the camp over gently rolling ground.
  const trail = Array.from({ length: 80 }, (_, i) => ({ x: 2, z: 10 + i * 10 }));
  const heightAt = (x: number, z: number) => Math.sin(x * 0.01) + z * 0.01;
  const path = new BenchPath({ trail, heightAt });

  it('orbits the camp, then flies the trail, then faces the Hollowman', () => {
    const start = path.pose(0);
    expect(Math.hypot(start.position.x, start.position.z)).toBeCloseTo(14);
    expect(start.target).toMatchObject({ x: 0, z: 0 });
    const mid = path.pose(30);
    expect(mid.position.x).toBeCloseTo(2);
    expect(mid.position.y).toBeCloseTo(heightAt(2, mid.position.z) + 2.8);
    expect(mid.target.z).toBeGreaterThan(mid.position.z);
    const flightEnd = path.pose(49.99);
    expect(Math.hypot(flightEnd.position.x, flightEnd.position.z)).toBeCloseTo(
      FLIGHT_END_RADIUS,
      0,
    );
    const end = path.pose(BENCH_DURATION_S + 5); // clamped
    const m = path.hollowman;
    expect(Math.hypot(end.position.x - m.x, end.position.z - m.z)).toBeCloseTo(5);
    expect(end.target.y).toBeCloseTo(m.y + 2.2);
    expect(path.pose(12)).toEqual(new BenchPath({ trail, heightAt }).pose(12));
  });

  it('flies outwards when the trail starts at the clearing’s edge, beyond 22 m (#31)', () => {
    // Worldgen's trails start at the camp clearing's edge (30 m): the flight must still begin
    // there and head out, not start at the trail's far end.
    const fromEdge = Array.from({ length: 80 }, (_, i) => ({ x: 0, z: 30 + i * 10 }));
    const out = new BenchPath({ trail: fromEdge, heightAt });
    const r = (t: number) => {
      const p = out.pose(t).position;
      return Math.hypot(p.x, p.z);
    };
    expect(r(10.01)).toBeCloseTo(30, 0);
    expect(r(30)).toBeGreaterThan(r(20));
    expect(r(49.99)).toBeCloseTo(FLIGHT_END_RADIUS, 0);
  });

  it('puts the CI views at the camp and in rings 1–3', () => {
    expect(BENCH_VIEWS).toEqual(['camp', 'ring1', 'ring2', 'ring3']);
    expect(path.view('camp')).toEqual(path.pose(3));
    for (const ring of ['ring1', 'ring2', 'ring3'] as const) {
      const p = path.view(ring).position;
      expect(Math.hypot(p.x, p.z)).toBeCloseTo(VIEW_RADII[ring], 0);
    }
  });

  it('reads its mode and load from the URL, under any base path', () => {
    expect(benchModeFromSearch('?bench=1')).toBe('path');
    expect(benchModeFromSearch('?bench=views')).toBe('views');
    // `?benchAt=` pins the path for same-view captures (#31).
    expect(benchAtFromSearch('?bench=1&benchAt=24.5')).toBe(24.5);
    expect(benchAtFromSearch('?bench=1')).toBeNull();
    expect(benchAtFromSearch('?benchAt=-3')).toBeNull();
    expect(benchAtFromSearch('?benchAt=')).toBeNull();
    // `?benchStep=` flies it in fixed steps (#439).
    expect(benchStepFromSearch('?bench=1&benchStep=1')).toBe(1);
    for (const q of ['?bench=1', '?benchStep=', '?benchStep=0', '?benchStep=-1', '?benchStep=x'])
      expect(benchStepFromSearch(q)).toBeNull();
    expect([0, 1, 2].map((frame) => pathTime(0.5, frame, 99))).toEqual([0, 0.5, 1]);
    expect(pathTime(null, 7, 3.2)).toBe(3.2);
    expect(benchModeFromSearch('?stats=1')).toBeNull();
    expect(standInsFromSearch('?bench=1', 'path')).toBe(true);
    expect(standInsFromSearch('?bench=views', 'views')).toBe(false);
    expect(standInsFromSearch('?bench=views&standins=1', 'views')).toBe(true);
    expect(benchUrl('HIGH', '/')).toBe('/?bench=1&quality=high');
    expect(benchUrl('LOW', '/forest-chihuahuas-hollowman/')).toBe(
      '/forest-chihuahuas-hollowman/?bench=1&quality=low',
    );
    expect(benchUrl('LOW', './')).toBe('./?bench=1&quality=low');
  });
});

function sample(patch: Partial<FrameSample> = {}): FrameSample {
  return {
    frameMs: 16,
    cpu: { sim: 0.5, scene: 3, render: 4, ui: 0.2, total: 7.7 },
    gpuMs: null,
    drawCalls: 300,
    triangles: 400_000,
    programs: 20,
    geometries: 50,
    textures: 30,
    gpuMemory: {
      textureBytes: 100 * MB,
      renderbufferBytes: 50 * MB,
      canvasBytes: 16 * MB,
      textures: 30,
      renderbuffers: 2,
      totalBytes: 166 * MB,
      bufferBytes: 12 * MB,
      buffers: 40,
    },
    shadowLights: 1,
    heapBytes: null,
    net: { downBytesPerSecond: 2048, upBytesPerSecond: 512 },
    simTick: null,
    ...patch,
  };
}

const ENV: BenchEnvironment = {
  gpu: 'Test GPU',
  userAgent: 'test',
  viewport: { width: 390, height: 844, devicePixelRatio: 3 },
  drawingBuffer: { width: 1170, height: 2532 },
  gpuTimer: false,
  dynamicResolution: true,
};

describe('benchmark results', () => {
  it('summarises frame times, counters and verdicts', () => {
    const frames = [10, 12, 14, 16, 60].map((frameMs, i) =>
      sample({ frameMs, drawCalls: 500 + i * 50, gpuMs: i === 0 ? null : 8 + i }),
    );
    const r = summarise(frames, {
      kind: 'path',
      preset: 'MEDIUM',
      seed: 's',
      durationS: 59,
      env: ENV,
      standIns: true,
    });
    expect(r.frames).toBe(5);
    expect(r.frameMs).toMatchObject({ p50: 14, p95: 60, p99: 60, worst: 60 });
    expect(r.gpuMs).toEqual({ p50: 10, p95: 12 });
    expect(r.drawCalls).toEqual({ p50: 600, max: 700 });
    expect(r.textureMB).toBe(166);
    expect(r.heapMB).toBeNull();
    expect(r.verdict).toMatchObject({ frameP95: 'over', drawCalls: 'over', programs: 'ok' });
    const text = resultsText(r);
    expect(text).toContain('MEDIUM');
    expect(text).toContain('GPU: Test GPU');
    expect(text).toContain('Draw calls: p50 600 · max 700 (budget 600)');
  });

  it('reports GPU time as n/a where the timer is unsupported', () => {
    const r = summarise([sample()], {
      kind: 'path',
      preset: 'LOW',
      seed: 's',
      durationS: 1,
      env: ENV,
      standIns: false,
    });
    expect(r.gpuMs).toBeNull();
    expect(resultsText(r)).toContain('GPU ms: n/a');
  });

  it('quantile uses nearest rank', () => {
    expect(quantile([3, 1, 2], 0.5)).toBe(2);
    expect(quantile([], 0.9)).toBe(0);
  });
});

describe('stats overlay', () => {
  it('shows every counter coloured against the preset’s budget', () => {
    const s = sample({
      drawCalls: 700,
      simTick: {
        ticks: 20,
        mean: 0.4,
        p50: 0.4,
        p95: 0.6,
        max: 0.9,
        systems: [{ name: 'character-motor', mean: 0.3, max: 0.5 }],
      },
    });
    const lines = overlayLines(s, 'MEDIUM', { fps: 60, frameMs: 16, cpu: s.cpu, gpuMs: null });
    const text = lines.join('\n');
    expect(text).toContain('GPU n/a');
    expect(text).toMatch(/color:#ff7b6b">700 draws/); // over 600
    expect(text).toMatch(/color:#9fd39a">20 programs/);
    expect(text).toContain('166 MB');
    expect(text).toContain('character-motor 0.30');
    expect(text).toContain('MEDIUM');
    const picture = {
      width: 702,
      height: 1519,
      screen: 0.6,
      scale: 0.9,
      formats: 'RGBA16F×4',
      mostSamples: 4,
    };
    const smooth = { fps: 60, frameMs: 16, cpu: s.cpu, gpuMs: null };
    const drawn = overlayLines(s, 'MEDIUM', smooth, '', picture).join('\n');
    expect(drawn).toContain("702×1519 · scale 0.90 · 60% of the screen's pixels");
    expect(drawn).toContain('RGBA16F×4 (most ×4)');
  });
});

describe('frame phases', () => {
  it('reads no clock while off', () => {
    const now = vi.spyOn(performance, 'now');
    framePhases.enabled = false;
    framePhases.begin('sim');
    framePhases.end('sim');
    expect(now).not.toHaveBeenCalled();
    expect(framePhases.take('sim')).toBe(0);
    now.mockRestore();
  });

  it('accumulates marked time until taken', () => {
    framePhases.enabled = true;
    const now = vi.spyOn(performance, 'now');
    now
      .mockReturnValueOnce(10)
      .mockReturnValueOnce(12)
      .mockReturnValueOnce(20)
      .mockReturnValueOnce(21);
    framePhases.begin('sim');
    framePhases.end('sim');
    framePhases.begin('sim');
    framePhases.end('sim');
    expect(framePhases.take('sim')).toBe(3);
    expect(framePhases.take('sim')).toBe(0);
    now.mockRestore();
    framePhases.enabled = false;
  });
});

/** A stand-in WebGL2 context with just the calls the tracker wraps. */
function fakeGl() {
  const noop = () => undefined;
  return {
    drawingBufferWidth: 100,
    drawingBufferHeight: 50,
    activeTexture: noop,
    bindTexture: noop,
    deleteTexture: noop,
    texStorage2D: noop,
    texStorage3D: noop,
    texImage2D: noop,
    texImage3D: noop,
    compressedTexImage2D: noop,
    compressedTexImage3D: noop,
    bindRenderbuffer: noop,
    deleteRenderbuffer: noop,
    renderbufferStorage: noop,
    renderbufferStorageMultisample: noop,
    bindBuffer: noop,
    deleteBuffer: noop,
    bufferData: noop,
  };
}

describe('GPU memory tracker', () => {
  it('sizes mip chains and formats', () => {
    expect(mipChainBytes(4, 4, 1, 3, 4)).toBe((16 + 4 + 1) * 4);
    expect(bytesPerTexel(0x881a)).toBe(8); // RGBA16F
    expect(bytesPerTexel(0x12345)).toBe(4);
  });

  it('sizes compressed formats by their blocks', () => {
    // 256 x 256, one level: BC7, ASTC 4x4 and ETC2 RGBA8 take 1 byte a texel; BC1 and ETC2 RGB8 half.
    for (const format of [0x8e8c, 0x8e8d, 0x93b0, 0x93d0, 0x9278, 0x9279, 0x83f3])
      expect(storageBytes(format, 256, 256, 1, 1)).toBe(65536);
    for (const format of [0x83f0, 0x8c4c, 0x9274, 0x9275])
      expect(storageBytes(format, 256, 256, 1, 1)).toBe(32768);
    // ASTC 8x8 and 12x12 (the last footprint): 16 bytes a block, and part blocks round up.
    expect(storageBytes(0x93b7, 256, 256, 1, 1)).toBe(32 * 32 * 16);
    expect(storageBytes(0x93dd, 256, 256, 1, 1)).toBe(22 * 22 * 16);
    // Full BC7 chain of an 8 x 8 texture: 4 blocks, then one block each for 4, 2 and 1 texels.
    expect(storageBytes(0x8e8c, 8, 8, 1, 4)).toBe((4 + 1 + 1 + 1) * 16);
    // Uncompressed formats are sized by the texel, as before.
    expect(storageBytes(0x8058, 8, 8, 1, 2)).toBe(80 * 4);
  });

  it('counts a compressed texture allocated with texStorage at its real size', () => {
    const gl = fakeGl();
    const tracker = new GpuMemoryTracker(gl as unknown as WebGL2RenderingContext);
    const g = gl as unknown as WebGL2RenderingContext;
    g.activeTexture(0x84c0);
    g.bindTexture(0x0de1, {} as WebGLTexture);
    g.texStorage2D(0x0de1, 1, 0x8e8c, 1024, 1024);
    expect(tracker.snapshot().textureBytes).toBe(1024 * 1024);
    g.bindTexture(0x8c1a, {} as WebGLTexture);
    g.texStorage3D(0x8c1a, 1, 0x8e8c, 256, 256, 3); // a 2D array keeps its three layers
    expect(tracker.snapshot().textureBytes).toBe(1024 * 1024 + 3 * 65536);
    tracker.dispose();
  });

  it('counts textures, cube maps and render buffers, and forgets deleted ones', () => {
    const gl = fakeGl();
    const original = gl.texStorage2D;
    const tracker = new GpuMemoryTracker(gl as unknown as WebGL2RenderingContext);
    expect(gl.texStorage2D).not.toBe(original);
    const g = gl as unknown as WebGL2RenderingContext;
    const a = {} as WebGLTexture;
    const cube = {} as WebGLTexture;
    const img = {} as WebGLTexture;
    g.activeTexture(0x84c0);
    g.bindTexture(0x0de1, a);
    g.texStorage2D(0x0de1, 2, 0x8058, 8, 8); // RGBA8: 64 + 16 texels
    g.bindTexture(0x8513, cube);
    g.texStorage2D(0x8513, 1, 0x881a, 4, 4); // RGBA16F cube: 6 faces × 16 texels × 8 B
    g.activeTexture(0x84c1);
    g.bindTexture(0x0de1, img);
    // texImage2D(target, level, internalformat, format, type, source)
    (g.texImage2D as (...args: unknown[]) => void)(0x0de1, 0, 0x1908, 0x1908, 0x1401, {
      width: 2,
      height: 2,
    });
    const rb = {} as WebGLRenderbuffer;
    g.bindRenderbuffer(0x8d41, rb);
    g.renderbufferStorageMultisample(0x8d41, 4, 0x81a6, 10, 10);
    let snap = tracker.snapshot();
    expect(snap.textureBytes).toBe(80 * 4 + 6 * 16 * 8 + 4 * 4);
    expect(snap.renderbufferBytes).toBe(10 * 10 * 4 * 4);
    expect(snap.canvasBytes).toBe(100 * 50 * 8);
    expect(snap.textures).toBe(3);
    g.deleteTexture(cube);
    g.deleteRenderbuffer(rb);
    snap = tracker.snapshot();
    expect(snap.textureBytes).toBe(80 * 4 + 16);
    expect(snap.renderbufferBytes).toBe(0);
    // The deleted cube map is no longer bound: an upload to the cube target now counts nowhere.
    g.activeTexture(0x84c0);
    g.texStorage2D(0x8513, 1, 0x881a, 4, 4);
    expect(tracker.snapshot().textureBytes).toBe(80 * 4 + 16);
    tracker.dispose();
    expect(gl.texStorage2D).toBe(original);
  });

  it('counts vertex and index buffers apart from the texture total (#31)', () => {
    const fake = fakeGl();
    const tracker = new GpuMemoryTracker(fake as unknown as WebGL2RenderingContext);
    const gl = fake as unknown as WebGL2RenderingContext;
    const vbo = {} as WebGLBuffer;
    const ibo = {} as WebGLBuffer;
    gl.bindBuffer(0x8892, vbo);
    gl.bufferData(0x8892, new Float32Array(30), 0x88e4); // 120 B
    gl.bindBuffer(0x8893, ibo);
    gl.bufferData(0x8893, 64, 0x88e4); // a size
    gl.bindBuffer(0x8892, vbo);
    // A re-upload replaces the old size; an offset/length upload counts only that range.
    (gl.bufferData as (...args: unknown[]) => void)(0x8892, new Float32Array(30), 0x88e4, 0, 10);
    let snap = tracker.snapshot();
    expect(snap.bufferBytes).toBe(40 + 64);
    expect(snap.buffers).toBe(2);
    expect(snap.totalBytes).toBe(snap.canvasBytes); // buffers stay out of the gated total
    gl.deleteBuffer(vbo);
    snap = tracker.snapshot();
    expect(snap.bufferBytes).toBe(64);
    // The deleted buffer is unbound: an upload to its target counts nowhere.
    gl.bufferData(0x8892, 1000, 0x88e4);
    expect(tracker.snapshot().bufferBytes).toBe(64);
    tracker.dispose();
  });

  it('starts from zero when the context is lost', () => {
    const canvas = new EventTarget();
    const gl = { ...fakeGl(), canvas };
    const tracker = new GpuMemoryTracker(gl as unknown as WebGL2RenderingContext);
    const g = gl as unknown as WebGL2RenderingContext;
    g.activeTexture(0x84c0);
    g.bindTexture(0x0de1, {} as WebGLTexture);
    g.texStorage2D(0x0de1, 1, 0x8058, 2, 2);
    expect(tracker.snapshot().textureBytes).toBe(16);
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(tracker.snapshot()).toMatchObject({ textureBytes: 0, textures: 0 });
    // The old binding is gone too.
    g.texStorage2D(0x0de1, 1, 0x8058, 2, 2);
    expect(tracker.snapshot().textureBytes).toBe(0);
    tracker.dispose();
  });
});

/** A stand-in renderer with what `PerfMonitor` touches. */
function fakeRenderer() {
  const render = vi.fn();
  return {
    render,
    info: {
      autoReset: true,
      reset: vi.fn(),
      render: { calls: 3, triangles: 30 },
      memory: { geometries: 1, textures: 2 },
      programs: [],
    },
    shadowMap: { enabled: false },
    domElement: new EventTarget(),
    getContext: () => ({}),
  };
}

describe('perf monitor', () => {
  it('costs nothing until the overlay or the benchmark turns it on', () => {
    const r = fakeRenderer();
    const original = r.render;
    const monitor = new PerfMonitor(r as never, 'MEDIUM');
    expect(r.render).toBe(original);
    monitor.beginFrame(16);
    monitor.sceneDone();
    expect(monitor.endFrame()).toBeNull();
    expect(r.info.reset).not.toHaveBeenCalled();
    expect(netMeter.enabled).toBe(false);
    expect(simTimings.wanted).toBe(false);

    monitor.setActive('overlay', true);
    monitor.setActive('bench', true);
    expect(r.render).not.toBe(original);
    expect(r.info.autoReset).toBe(false);
    expect(netMeter.enabled && framePhases.enabled && simTimings.wanted).toBe(true);
    monitor.beginFrame(32);
    (r.render as unknown as (s: object, c: object) => void)({}, {});
    monitor.sceneDone();
    expect(monitor.endFrame()).toMatchObject({ drawCalls: 3, triangles: 30, gpuMemory: null });
    expect(original).toHaveBeenCalledTimes(1);

    // On while either user wants it.
    monitor.setActive('overlay', false);
    expect(monitor.active).toBe(true);
    monitor.setActive('bench', false);
    expect(r.render).toBe(original);
    expect(r.info.autoReset).toBe(true);
    expect(netMeter.enabled || framePhases.enabled || simTimings.wanted).toBe(false);
    expect(monitor.sample).toBeNull();
    monitor.dispose();
  });
});

describe('network meter', () => {
  it('serialises one message in SAMPLE_EVERY per channel', () => {
    let t = 0;
    const meter = new NetMeter(1000, () => t);
    meter.enabled = true;
    const stringify = vi.spyOn(JSON, 'stringify');
    for (let i = 0; i < SAMPLE_EVERY * 2; i++) meter.message('down', 'snapshot', { i: 1 });
    expect(stringify).toHaveBeenCalledTimes(2);
    stringify.mockRestore();
    t = 1000;
    // Every message counts, at its channel's measured size.
    expect(meter.read().downBytesPerSecond).toBe(
      SAMPLE_EVERY * 2 * JSON.stringify({ i: 1 }).length,
    );
  });

  it('measures bytes per second only while enabled', () => {
    let t = 0;
    const meter = new NetMeter(1000, () => t);
    meter.message('down', 'snapshot', { type: 'SNAPSHOT' });
    meter.enabled = true;
    meter.bytes('down', 2048);
    meter.message('up', 'input', 'abcd'); // JSON: 6 bytes with quotes
    t = 2000;
    expect(meter.read()).toEqual({ downBytesPerSecond: 1024, upBytesPerSecond: 3 });
  });

  it('meters a transport without changing it', async () => {
    let t = 0;
    const meter = new NetMeter(1000, () => t);
    meter.enabled = true;
    let snapshotHandler: ((m: never) => void) | null = null;
    const inner = {
      connect: vi.fn(async () => ({ type: 'WELCOME' })),
      sendInput: vi.fn(),
      sendIntent: vi.fn(() => 7),
      onSnapshot: (h: (m: never) => void) => {
        snapshotHandler = h;
        return () => undefined;
      },
      onEvent: () => () => undefined,
      onIntentResult: () => () => undefined,
      onLobby: () => () => undefined,
      onConnectionChange: () => () => undefined,
      onDisconnect: () => () => undefined,
      disconnect: vi.fn(),
    } as unknown as GameTransport;
    const metered = meterTransport(inner, meter);
    const got: unknown[] = [];
    metered.onSnapshot((m) => got.push(m));
    const snap = { type: 'SNAPSHOT', tick: 1 };
    (snapshotHandler as unknown as (m: unknown) => void)(snap);
    expect(got).toEqual([snap]);
    expect(metered.sendIntent({ type: 'X' } as never)).toBe(7);
    metered.sendInput([]);
    expect(inner.sendInput).toHaveBeenCalledWith([]);
    await metered.connect();
    metered.disconnect();
    expect(inner.disconnect).toHaveBeenCalled();
    t = 1000;
    const rates = meter.read();
    // Snapshots pass through uncounted: the transport counts their binary size as it decodes them.
    expect(rates.downBytesPerSecond).toBe(0);
    expect(rates.upBytesPerSecond).toBeGreaterThan(0);
  });
});

describe('single-player tick timings', () => {
  it('reports the sim’s tick timings once a second while profiling is on', async () => {
    let clock = 0;
    const reports: simModule.TickTimingSummary[] = [];
    const host = new LocalGameHost(
      { seed: 'timing', displayName: 'Solo', staticWorld: testStaticWorld(), bots: 2 },
      () => {},
      () => clock,
      (t) => reports.push(t),
    );
    await host.start(simModule, false);
    const run = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        clock += 50;
        host.update();
      }
    };
    // Off by default (the perf monitor is off): no timing, no reports.
    run(TIMING_REPORT_TICKS * 2);
    expect(reports).toHaveLength(0);
    host.setProfiling(true);
    run(TIMING_REPORT_TICKS);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.ticks).toBe(TIMING_REPORT_TICKS);
    expect(reports[0]!.systems.map((s) => s.name)).toContain('character-motor');
    host.stop();
  });
});
