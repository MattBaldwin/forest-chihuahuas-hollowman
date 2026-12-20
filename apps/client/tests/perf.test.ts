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
import { benchModeFromSearch, standInsFromSearch } from '../src/engine/perf/bench';
import { GpuMemoryTracker, bytesPerTexel, mipChainBytes } from '../src/engine/perf/gpu-memory';
import { NetMeter } from '../src/engine/perf/net-meter';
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
  });
});

describe('frame phases', () => {
  it('accumulates marked time until taken', () => {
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
  };
}

describe('GPU memory tracker', () => {
  it('sizes mip chains and formats', () => {
    expect(mipChainBytes(4, 4, 1, 3, 4)).toBe((16 + 4 + 1) * 4);
    expect(bytesPerTexel(0x881a)).toBe(8); // RGBA16F
    expect(bytesPerTexel(0x12345)).toBe(4);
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
    tracker.dispose();
    expect(gl.texStorage2D).toBe(original);
  });
});

describe('network meter', () => {
  it('measures bytes per second only while enabled', () => {
    let t = 0;
    const meter = new NetMeter(1000, () => t);
    meter.message('down', { type: 'SNAPSHOT' });
    meter.enabled = true;
    meter.bytes('down', 2048);
    meter.message('up', 'abcd'); // JSON: 6 bytes with quotes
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
    expect(rates.downBytesPerSecond).toBe(JSON.stringify(snap).length);
    expect(rates.upBytesPerSecond).toBeGreaterThan(0);
  });
});

describe('single-player tick timings', () => {
  it('reports the sim’s tick timings once a second when asked', async () => {
    let clock = 0;
    const reports: simModule.TickTimingSummary[] = [];
    const host = new LocalGameHost(
      { seed: 'timing', displayName: 'Solo', staticWorld: testStaticWorld(), bots: 2 },
      () => {},
      () => clock,
      (t) => reports.push(t),
    );
    await host.start(simModule, false);
    for (let i = 0; i < TIMING_REPORT_TICKS; i++) {
      clock += 50;
      host.update();
    }
    expect(reports).toHaveLength(1);
    expect(reports[0]!.ticks).toBe(TIMING_REPORT_TICKS);
    expect(reports[0]!.systems.map((s) => s.name)).toContain('character-motor');
    host.stop();
  });
});
