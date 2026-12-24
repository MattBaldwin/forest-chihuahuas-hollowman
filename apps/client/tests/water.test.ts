import { SoundEmitterType, SoundscapeType } from '@fch/content';
import { TerrainQueries, type TerrainFeature, type WorldData } from '@fch/worldgen';
import {
  PerspectiveCamera,
  ShaderLib,
  Vector3,
  type Mesh,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { AudioEngine } from '../src/audio/engine';
import { GameAudio } from '../src/audio/game-audio';
import { gameContent } from '../src/content';
import { buildTerrainMeshData } from '../src/scenes/terrain-data';
import { createTerrainView } from '../src/scenes/terrain-view';
import { INITIAL_GAME_STATE, type ClientGameState } from '../src/state/game-store';
import { FEET_IN_WATER_DEPTH } from '../src/water/active-terrain';
import { SHORE_NOISE, SHORE_REACH, shoreField } from '../src/water/shore-field';
import { StretchSlots } from '../src/water/stretch-slots';
import { SHADOW_SINK, sinkInWater } from '../src/water/water-contact';
import { WadingFx } from '../src/water/wading-fx';
import { createWadeTracker, STRIDE, stepWade, type WadeEvent } from '../src/water/wading';
import { WATER_NORMAL_SIZE, waterNormalPixels } from '../src/water/water-normals';
import {
  nearestOnStretch,
  nearestStretches,
  waterStretches,
  type StretchPoint,
} from '../src/water/water-stretches';
import { createWaterSurface, RIPPLE_LIFE, WATER_RIPPLES } from '../src/water/water-surface';
import { worldForSeed, zones } from '../src/world';
import { FakeAudioContext, fetchUrlBytes, flush } from './fixtures/fake-audio';

const world = worldForSeed('client-terrain');
const queries = new TerrainQueries(world);

/** A straight open stream along +x: vertices every 10 m, the middle third deep. */
function straightStream(): Pick<WorldData, 'features'> {
  const points = Array.from({ length: 13 }, (_, i) => ({
    x: i * 10,
    z: 0,
    halfWidth: 4,
    core: 2,
    magnitude: i >= 4 && i <= 7 ? 1.2 : 0.3,
    level: 5 - i * 0.1,
  }));
  const f: TerrainFeature = {
    id: 7,
    type: 'STREAM',
    kind: 'STREAM',
    role: 'SCATTER',
    ring: 1,
    closed: false,
    points,
    flow: points.map(() => 0.5),
  };
  return { features: [f] };
}

const length = (s: { xs: Float64Array; zs: Float64Array }) => {
  let l = 0;
  for (let i = 1; i < s.xs.length; i++)
    l += Math.hypot(s.xs[i]! - s.xs[i - 1]!, s.zs[i]! - s.zs[i - 1]!);
  return l;
};

describe('water emitter placement (#242)', () => {
  it('splits a watercourse into its shallow and deep sections, no stretch over the limit', () => {
    const stretches = waterStretches(straightStream(), ['STREAM'], 25);
    // 0–40 m shallow, 40–80 m deep (the joining segment belongs to the earlier section), 80–120 m shallow.
    expect(stretches.map((s) => s.deep)).toEqual([false, false, true, true, false, false]);
    for (const s of stretches) expect(length(s)).toBeLessThanOrEqual(25 + 1e-6);
    // Consecutive stretches join: no gap along the stream.
    for (let i = 1; i < stretches.length; i++) {
      const a = stretches[i - 1]!;
      const b = stretches[i]!;
      expect(b.xs[0]).toBeCloseTo(a.xs[a.xs.length - 1]!);
    }
    const total = stretches.reduce((n, s) => n + length(s), 0);
    expect(total).toBeCloseTo(120);
    // Heights follow the water surface.
    expect(stretches[0]!.ys[0]).toBeCloseTo(5);
  });

  it('places stretches on every stream of a generated world, along the water', () => {
    const stretches = waterStretches(world, ['STREAM'], 40);
    const streams = world.features.filter((f) => f.type === 'STREAM');
    expect(streams.length).toBeGreaterThan(3);
    expect(new Set(stretches.map((s) => s.featureId))).toEqual(new Set(streams.map((f) => f.id)));
    let wet = 0;
    for (const s of stretches) {
      expect(length(s)).toBeLessThanOrEqual(40 + 1e-6);
      const mid = Math.floor(s.xs.length / 2);
      if (queries.waterAt(s.xs[mid]!, s.zs[mid]!)) wet++;
    }
    // Stretches run down the middle of the water. (A few centre points sit where the 4 m
    // heightmap rises a few centimetres above the water level: still the stream's line.)
    expect(wet / stretches.length).toBeGreaterThan(0.97);
    // Bogs only when asked for.
    const bogs = new Set(world.features.filter((f) => f.type === 'BOG').map((f) => f.id));
    expect(new Set(waterStretches(world, ['BOG'], 40).map((s) => s.featureId))).toEqual(bogs);
  });

  it('finds the nearest stretches within reach, nearest first, as a brute force would', () => {
    const stretches = waterStretches(world, ['STREAM'], 40);
    const out = new Int32Array(3);
    const d2 = new Float64Array(3);
    const p: StretchPoint = { x: 0, y: 0, z: 0, d2: 0 };
    for (let k = 0; k < 40; k++) {
      const x = Math.cos(k * 2.4) * (50 + k * 17);
      const z = Math.sin(k * 2.4) * (50 + k * 17);
      const n = nearestStretches(stretches, x, z, 60, 3, out, d2);
      const brute = stretches
        .map((s, i) => ({ i, d: Math.sqrt(nearestOnStretch(s, x, z, p).d2) }))
        .filter((e) => e.d <= 60)
        .sort((a, b) => a.d - b.d)
        .slice(0, 3);
      expect(n).toBe(brute.length);
      for (let j = 0; j < n; j++) expect(Math.sqrt(d2[j]!)).toBeCloseTo(brute[j]!.d, 6);
    }
  });

  it('puts a stretch’s voice at its point nearest the listener', () => {
    const [s] = waterStretches(straightStream(), ['STREAM'], 200);
    const p = nearestOnStretch(s!, 23, 9, { x: 0, y: 0, z: 0, d2: 0 });
    expect(p.x).toBeCloseTo(23);
    expect(p.z).toBeCloseTo(0);
    expect(Math.sqrt(p.d2)).toBeCloseTo(9);
  });
});

describe('water voice cap (#242)', () => {
  it('never sounds more stretches than it has slots, and never moves a voice while audible', () => {
    const slots = new StretchSlots(3, 0.5);
    const held = new Map<number, number>();
    let rng = 3;
    const next = () => (rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let frame = 0; frame < 2000; frame++) {
      if (frame % 8 === 0) {
        const want = Array.from({ length: 5 }, () => Math.floor(next() * 9));
        slots.want(want, want.length);
      }
      const before = Array.from(slots.stretch);
      const levels = Array.from(slots.level);
      slots.step(1 / 60);
      expect(slots.active).toBeLessThanOrEqual(3);
      for (let i = 0; i < 3; i++) {
        // A slot only changes stretch once it has faded to silence.
        if (slots.stretch[i] !== before[i] && before[i] !== -1)
          expect(levels[i]).toBeLessThan(0.05);
        if (slots.stretch[i] !== -1)
          held.set(slots.stretch[i]!, (held.get(slots.stretch[i]!) ?? 0) + 1);
      }
    }
    expect(held.size).toBeGreaterThan(3);
  });

  it('fades a new stretch in and a dropped one out', () => {
    const slots = new StretchSlots(2, 0.5);
    slots.want([4], 1);
    slots.step(0.1);
    expect(slots.stretch[0]).toBe(4);
    for (let i = 0; i < 10; i++) slots.step(0.1);
    expect(slots.level[0]).toBe(1);
    slots.want([], 0);
    slots.step(0.25);
    expect(slots.level[0]).toBeCloseTo(0.5);
    slots.step(0.3);
    expect(slots.stretch[0]).toBe(-1);
    expect(slots.active).toBe(0);
  });
});

describe('water audio (#242)', () => {
  let ctx: FakeAudioContext;
  let store: StoreApi<ClientGameState>;
  let camera: PerspectiveCamera;
  let audio: GameAudio;
  const stretches = waterStretches(world, ['STREAM'], 40);
  // A shallow spot in a stream (fordable), and a spot well away from any water.
  const ford = (() => {
    for (const s of stretches) {
      if (s.deep) continue;
      const x = s.xs[1]!;
      const z = s.zs[1]!;
      const w = queries.waterAt(x, z);
      if (w && !w.deep && w.depth > 0.1 && Math.hypot(x, z) < 600) return { x, z, y: w.surface };
    }
    throw new Error('no ford');
  })();
  const dry = (() => {
    const out = new Int32Array(1);
    const d2 = new Float64Array(1);
    for (let k = 0; k < 400; k++) {
      const x = Math.cos(k) * (30 + k * 3);
      const z = Math.sin(k) * (30 + k * 3);
      if (nearestStretches(stretches, x, z, 70, 1, out, d2) === 0)
        return { x, z, y: queries.heightAt(x, z) };
    }
    throw new Error('no dry spot');
  })();

  const at = (x: number, y: number, z: number) => {
    camera.position.set(x, y + 2, z);
    camera.lookAt(new Vector3(x, y + 2, z - 1));
    camera.updateMatrixWorld(true);
  };
  const run = async (seconds: number, step = 1 / 30) => {
    for (let t = 0; t < seconds; t += step) audio.update(step);
    await flush();
    audio.update(step);
  };
  const player = (x: number, y: number, z: number, movement: 'IDLE' | 'WALK') => ({
    kind: 'PLAYER' as const,
    transform: { x, y, z, yaw: 0 },
    player: {
      playerId: 'a',
      displayName: 'A',
      pitch: 0,
      grounded: true,
      movement,
      connected: true,
      appearance: {} as never,
    },
  });

  beforeEach(() => {
    ctx = new FakeAudioContext();
    ctx.setState('running');
    const engine = new AudioEngine({
      resolveUrl: (ref) => `/assets/audio/${ref}`,
      createContext: () => ctx as unknown as AudioContext,
      oggOpus: true,
      fetchBytes: fetchUrlBytes,
    });
    engine.ensureContext();
    store = createStore<ClientGameState>()(() => ({
      ...INITIAL_GAME_STATE,
      localEntityId: 1,
      phase: 'NIGHT',
      entities: { 1: player(dry.x, dry.y, dry.z, 'IDLE') },
    }));
    camera = new PerspectiveCamera();
    at(dry.x, dry.y, dry.z);
    audio = new GameAudio({
      engine,
      content: gameContent(),
      zones: zones(),
      camera: () => camera,
      store,
      fireRadius: 9,
      terrain: () => queries,
    });
  });
  afterEach(() => audio.dispose());

  it('no longer plays the creek as a zone bed', () => {
    for (const scape of gameContent().all(SoundscapeType))
      for (const layers of Object.values(scape.phases))
        expect(layers.map((l) => l.sound)).not.toContain('sound.creek');
    const water = gameContent()
      .all(SoundEmitterType)
      .find((e) => e.anchor.type === 'WATER');
    expect(water?.layers.map((l) => l.sound)).toEqual(['sound.creek']);
  });

  it('is silent away from water, and sounds from the nearest stretches at the bank', async () => {
    await run(1);
    expect(audio.debug().waterVoices).toBe(0);
    expect(ctx.decoded).not.toContain('/assets/audio/ambience/creek');
    at(ford.x + 3, ford.y, ford.z);
    await run(2);
    const d = audio.debug();
    expect(d.waterVoices).toBeGreaterThan(0);
    expect(d.waterVoices).toBeLessThanOrEqual(3);
    expect(d.nearestWater).toBeLessThan(5);
    expect(ctx.decoded).toContain('/assets/audio/ambience/creek');
    // Walk away: the water fades out and its voices free up.
    at(dry.x, dry.y, dry.z);
    await run(2);
    expect(audio.debug().waterVoices).toBe(0);
  });

  it('switches a player’s footsteps to wading while their feet are in water', async () => {
    store.setState({ entities: { 1: player(dry.x, dry.y, dry.z, 'WALK') } });
    await run(0.3);
    expect(audio.debug().wading).toEqual([]);
    expect(ctx.decoded).toContain('/assets/audio/foley/footsteps-leaves');
    expect(ctx.decoded).not.toContain('/assets/audio/foley/footsteps-wade');
    at(ford.x, ford.y, ford.z + 3);
    store.setState({ entities: { 1: player(ford.x, ford.y - 0.2, ford.z, 'WALK') } });
    await run(0.3);
    expect(audio.debug().wading).toEqual([1]);
    expect(ctx.decoded).toContain('/assets/audio/foley/footsteps-wade');
  });
});

describe('wading steps (#242)', () => {
  const walk = (movement: 'WALK' | 'SPRINT', metres: number, depth: number) => {
    const tr = createWadeTracker();
    const events: WadeEvent[] = [];
    const dt = 1 / 60;
    const speed = movement === 'SPRINT' ? 5 : 1.6;
    for (let x = 0; x <= metres; x += speed * dt)
      stepWade(tr, x, 0, movement, depth, FEET_IN_WATER_DEPTH, dt, events);
    return events;
  };

  it('rings a foot plant every stride, alternating feet, only in water', () => {
    const steps = walk('WALK', 7, 0.3);
    expect(steps.every((e) => e.kind === 'STEP')).toBe(true);
    // One per stride (the last may fall just past the end of the walk).
    expect(steps.length).toBeGreaterThanOrEqual(Math.floor(7 / STRIDE.WALK) - 1);
    expect(steps.length).toBeLessThanOrEqual(Math.floor(7 / STRIDE.WALK));
    expect(Math.sign(steps[0]!.z)).toBe(-Math.sign(steps[1]!.z));
    expect(walk('WALK', 7, 0)).toEqual([]);
    expect(walk('WALK', 7, FEET_IN_WATER_DEPTH / 2)).toEqual([]);
  });

  it('splashes on running steps and on landing in water, not on dry ground', () => {
    const run = walk('SPRINT', 10, 0.4);
    expect(run.filter((e) => e.kind === 'SPLASH').length).toBe(
      run.filter((e) => e.kind === 'STEP').length,
    );
    const tr = createWadeTracker();
    const events: WadeEvent[] = [];
    stepWade(tr, 0, 0, 'IDLE', 0.4, FEET_IN_WATER_DEPTH, 1 / 60, events);
    stepWade(tr, 0.1, 0, 'AIRBORNE', 0.4, FEET_IN_WATER_DEPTH, 1 / 60, events);
    stepWade(tr, 0.2, 0, 'IDLE', 0.4, FEET_IN_WATER_DEPTH, 1 / 60, events);
    expect(events.map((e) => e.kind)).toEqual(['LAND']);
    expect(events[0]!.strength).toBeGreaterThan(1);
    const dryLanding: WadeEvent[] = [];
    const t2 = createWadeTracker();
    stepWade(t2, 0, 0, 'AIRBORNE', 0, FEET_IN_WATER_DEPTH, 1 / 60, dryLanding);
    stepWade(t2, 0.1, 0, 'IDLE', 0, FEET_IN_WATER_DEPTH, 1 / 60, dryLanding);
    expect(dryLanding).toEqual([]);
  });

  it('rings faintly while standing in water, and never splashes on a teleport', () => {
    const tr = createWadeTracker();
    const events: WadeEvent[] = [];
    for (let i = 0; i < 240; i++)
      stepWade(tr, 0, 0, 'IDLE', 0.3, FEET_IN_WATER_DEPTH, 1 / 60, events);
    expect(events.length).toBe(2);
    expect(events.every((e) => e.kind === 'STILL' && e.strength < 0.6)).toBe(true);
    events.length = 0;
    stepWade(tr, 60, 0, 'WALK', 0.3, FEET_IN_WATER_DEPTH, 1 / 60, events);
    expect(events).toEqual([]);
  });

  it('still splashes when one slow frame carries a runner into the water', () => {
    const tr = createWadeTracker();
    const events: WadeEvent[] = [];
    stepWade(tr, 0, 0, 'SPRINT', 0, FEET_IN_WATER_DEPTH, 1 / 60, events);
    // A one-second hitch on a phone: 4.5 m in one frame is running, not a teleport.
    stepWade(tr, 4.5, 0, 'SPRINT', 0.3, FEET_IN_WATER_DEPTH, 1, events);
    expect(events.map((e) => e.kind)).toEqual(['STEP', 'SPLASH']);
  });

  it('drives rings into the water surface and droplets that fall back in', () => {
    const surface = createWaterSurface();
    const fx = new WadingFx(surface, queries);
    const s = stretches0();
    // Run through the ford, then land a jump in it.
    for (let i = 0; i <= 60; i++) {
      surface.update(i / 60);
      fx.track(1, s.x + i * (5 / 60), s.z, 'SPRINT', 1 / 60);
      fx.update(1 / 60);
    }
    expect(fx.stats.rings).toBeGreaterThan(2);
    // The runner stands in the water: a foam collar where the legs cut the surface.
    expect(fx.stats.waders).toBe(1);
    expect(fx.stats.splashes).toBeGreaterThan(0);
    expect(surface.liveRipples()).toBeGreaterThan(0);
    expect(surface.liveRipples()).toBeLessThanOrEqual(WATER_RIPPLES);
    expect(fx.mesh.count).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) fx.update(1 / 60);
    expect(fx.mesh.count).toBe(0);
    surface.update(1 + RIPPLE_LIFE + 0.1);
    expect(surface.liveRipples()).toBe(0);
    fx.dispose();
    surface.dispose();
  });

  it('follows a runner who crossed the ford between two slow frames', () => {
    const surface = createWaterSurface();
    const fx = new WadingFx(surface, queries);
    const s = stretches0();
    // Dry ground before the ford is not needed: a figure placed at its edge, then seen 9 m on in
    // the next (capped, slow) frame, still splashes on the way through.
    fx.track(1, s.x - 1, s.z, 'SPRINT', 1 / 60);
    fx.track(1, s.x + 8, s.z, 'SPRINT', 0.25);
    expect(fx.stats.splashes).toBeGreaterThan(0);
    expect(fx.stats.rings).toBeGreaterThan(2);
    // A respawn far away is not a run through anything.
    const before = fx.stats.rings;
    fx.track(1, s.x + 300, s.z, 'SPRINT', 0.25);
    expect(fx.stats.rings).toBe(before);
    fx.dispose();
    surface.dispose();
  });
});

function stretches0(): { x: number; z: number } {
  for (const s of waterStretches(world, ['STREAM'], 40)) {
    for (let i = 0; i < s.xs.length; i++) {
      const x = s.xs[i]!;
      const z = s.zs[i]!;
      let ok = true;
      for (let k = 0; k <= 6 && ok; k++) {
        const w = queries.waterAt(x + k, z);
        ok = !!w && !w.deep && w.depth > 0.15;
      }
      if (ok) return { x, z };
    }
  }
  throw new Error('no ford along +x');
}

describe('water surface (#242)', () => {
  it('makes a tileable ripple normal map of unit normals', () => {
    const px = waterNormalPixels(64);
    expect(px).toHaveLength(64 * 64 * 4);
    const n = (x: number, y: number) => {
      const i = ((y % 64) * 64 + (x % 64)) * 4;
      return [px[i]! / 127.5 - 1, px[i + 1]! / 127.5 - 1, px[i + 2]! / 127.5 - 1] as const;
    };
    for (let y = 0; y < 64; y += 7) {
      const [a, b, c] = n(5, y);
      expect(Math.hypot(a, b, c)).toBeCloseTo(1, 1);
      expect(c).toBeGreaterThan(0.3);
      // Across the wrap the normals change no more than between any two neighbours.
      const edge = Math.abs(n(63, y)[0] - n(0, y)[0]);
      expect(edge).toBeLessThan(0.35);
    }
    expect(WATER_NORMAL_SIZE).toBe(256);
  });

  it('gives the water mesh its depth (fading out at the bank) and current per vertex', () => {
    const mesh = buildTerrainMeshData(world, zones());
    const waters = mesh.chunks.flatMap((c) => (c.water ? [c.water] : []));
    expect(waters.length).toBeGreaterThan(0);
    let wet = 0;
    let bank = 0;
    let flowing = 0;
    for (const w of waters) {
      const n = w.position.length / 3;
      expect(w.depth).toHaveLength(n);
      expect(w.flow).toHaveLength(n * 2);
      expect(w.shore).toHaveLength(n);
      for (let i = 0; i < n; i++) {
        if (w.depth[i]! > 0.05) wet++;
        else bank++;
        if (Math.hypot(w.flow[i * 2]!, w.flow[i * 2 + 1]!) > 0.05) flowing++;
      }
    }
    expect(wet).toBeGreaterThan(0);
    expect(bank).toBeGreaterThan(0);
    expect(flowing).toBeGreaterThan(0);
  });

  it('knows where the water’s edge runs between grid vertices, as the feature index does', () => {
    const q = new TerrainQueries(world);
    const hm = world.heightmap;
    const w = hm.cols + 1;
    const half = hm.cols / 2;
    const { dist, level } = shoreField(world);
    const inWater = (x: number, z: number) =>
      q.featuresAt(x, z).some((t) => t === 'STREAM' || t === 'BOG');
    const at = (i: number) => ({
      x: ((i % w) - half) * hm.cellSize,
      z: (Math.floor(i / w) - half) * hm.cellSize,
    });
    let inside = 0;
    let crossings = 0;
    let onEdge = 0;
    for (let i = 0; i < dist.length; i++) {
      const d = dist[i]!;
      if (d <= -SHORE_REACH) {
        expect(Number.isNaN(level[i]!)).toBe(true);
        continue;
      }
      const p = at(i);
      // The sign agrees with the index's own footprint test, away from the line itself.
      if (Math.abs(d) > 0.05) expect(inWater(p.x, p.z)).toBe(d > 0);
      if (d > 0) inside++;
      // Along each grid edge that crosses the shore, the interpolated zero is on the real edge.
      const j = i + 1;
      if (i % w === hm.cols || dist[j]! <= -SHORE_REACH || d > 0 === dist[j]! > 0) continue;
      const t = d / (d - dist[j]!);
      const x = p.x + t * hm.cellSize;
      crossings++;
      if (inWater(x - 0.3, p.z) !== inWater(x + 0.3, p.z)) onEdge++;
    }
    expect(inside).toBeGreaterThan(0);
    expect(crossings).toBeGreaterThan(20);
    // Straight footprints interpolate exactly; only round caps and bends are approximate.
    expect(onEdge / crossings).toBeGreaterThan(0.9);
  });

  it('draws water up to the shore line, and no cell the edge can’t reach', () => {
    const mesh = buildTerrainMeshData(world, zones());
    let inside = 0;
    for (const c of mesh.chunks) {
      const wb = c.water;
      if (!wb) continue;
      const drawn = new Set(wb.index);
      // Each cell is two triangles, six indices: one corner at least is within the noise band.
      for (let k = 0; k < wb.index.length; k += 6) {
        const quad = Array.from(wb.index.subarray(k, k + 6));
        expect(Math.max(...quad.map((v) => wb.shore[v]!))).toBeGreaterThan(-SHORE_NOISE);
      }
      // Every vertex inside the water's edge belongs to a drawn cell.
      for (let v = 0; v < wb.shore.length; v++) {
        if (wb.shore[v]! <= 0) continue;
        inside++;
        expect(drawn.has(v)).toBe(true);
      }
    }
    expect(inside).toBeGreaterThan(0);
  });

  it('shows no water on the sheet’s outline or where it dips under the bank (no straight cuts)', async () => {
    // The shader's alpha, bounded from above: the shore noise at its most generous, the soft
    // edge, and the fade to the terrain as the depth above it reaches 0. Both ramps rise with
    // their (linearly interpolated) inputs, so checking each boundary edge at its ends and middle
    // bounds what is drawn along it.
    const smooth = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const alphaAt = (shore: number, depth: number) =>
      shore + SHORE_NOISE <= 0 ? 0 : smooth(0, 1.4, shore + SHORE_NOISE) * smooth(0, 0.09, depth);
    const { SINGLE_PLAYER_SEED } = await import('../src/net/single-player-seed');
    let edges = 0;
    let under = 0;
    let worst = 0;
    for (const w of [world, worldForSeed(SINGLE_PLAYER_SEED)]) {
      const mesh = buildTerrainMeshData(w, zones());
      for (const c of mesh.chunks) {
        const wb = c.water;
        if (!wb) continue;
        // Edges used by one triangle only are the sheet's outline, except along the chunk's own
        // border, where the next chunk's sheet carries on.
        const xs = Array.from({ length: wb.position.length / 3 }, (_, v) => wb.position[v * 3]!);
        const zs = Array.from(
          { length: wb.position.length / 3 },
          (_, v) => wb.position[v * 3 + 2]!,
        );
        const [x0, x1, z0, z1] = [
          Math.min(...xs),
          Math.max(...xs),
          Math.min(...zs),
          Math.max(...zs),
        ];
        const count = new Map<string, number>();
        for (let k = 0; k < wb.index.length; k += 3) {
          const pairs: [number, number][] = [
            [wb.index[k]!, wb.index[k + 1]!],
            [wb.index[k + 1]!, wb.index[k + 2]!],
            [wb.index[k + 2]!, wb.index[k]!],
          ];
          for (const [a, b] of pairs) {
            const key = a < b ? `${a},${b}` : `${b},${a}`;
            count.set(key, (count.get(key) ?? 0) + 1);
          }
        }
        // Inside every triangle: where the sheet sits at or under the ground (the interpolated
        // depth, exact on the terrain's own triangles, at or below 0) nothing shows, so a sheet
        // dipping under a rising bank never draws a straight line where the two cross.
        for (let k = 0; k < wb.index.length; k += 3) {
          const [p, q, r] = [wb.index[k]!, wb.index[k + 1]!, wb.index[k + 2]!];
          for (let i = 0; i <= 6; i++) {
            for (let j = 0; i + j <= 6; j++) {
              const [u, v] = [i / 6, j / 6];
              const lerp = (f: Float32Array) => f[p]! * (1 - u - v) + f[q]! * u + f[r]! * v;
              const depth = lerp(wb.depth);
              if (depth > 0) continue;
              under++;
              worst = Math.max(worst, alphaAt(lerp(wb.shore), depth));
            }
          }
        }
        for (const [key, n] of count) {
          if (n !== 1) continue;
          const [a, b] = key.split(',').map(Number) as [number, number];
          const onBorder = (v: number) =>
            xs[v] === x0 || xs[v] === x1 || zs[v] === z0 || zs[v] === z1;
          if (onBorder(a) && onBorder(b)) continue;
          edges++;
          for (const t of [0, 0.5, 1]) {
            const shore = wb.shore[a]! * (1 - t) + wb.shore[b]! * t;
            const depth = wb.depth[a]! * (1 - t) + wb.depth[b]! * t;
            worst = Math.max(worst, alphaAt(shore, depth));
          }
        }
      }
    }
    expect(edges).toBeGreaterThan(100);
    expect(under).toBeGreaterThan(100);
    expect(worst).toBeLessThanOrEqual(0.1);
  }, 30_000);

  it('extends the standard material’s shader at every anchor it relies on', () => {
    const view = createTerrainView(world, zones());
    const surface = view.root.children.find((c) => c.name === 'water') as Mesh;
    expect(surface.geometry.getAttribute('waterDepth')).toBeDefined();
    expect(surface.geometry.getAttribute('waterFlow')).toBeDefined();
    expect(surface.geometry.getAttribute('waterShore')).toBeDefined();
    const shader = {
      uniforms: {},
      vertexShader: ShaderLib.standard.vertexShader,
      fragmentShader: ShaderLib.standard.fragmentShader,
    } as unknown as WebGLProgramParametersWithUniforms;
    view.water.material.onBeforeCompile(shader, undefined as never);
    expect(shader.vertexShader).toContain('vWaterWorld = ( modelMatrix');
    for (const part of ['uWaterNormal', 'waterDepth', 'waterFoam', 'fresnel', 'uRipples'])
      expect(shader.fragmentShader).toContain(part);
    expect(shader.fragmentShader).toContain('#include <opaque_fragment>');
    // The shoreline cut and the daylight glint ceiling are in place.
    expect(shader.vertexShader).toContain('vWaterShore = waterShore');
    for (const part of [
      'waterShoreN',
      'discard',
      'ceilingS',
      'smoothstep( 0.0, 1.4, waterShoreN )',
      'smoothstep( 0.0, 0.09, vWaterDepth )',
      '#include <lights_fragment_end>',
    ])
      expect(shader.fragmentShader).toContain(part);
    expect(Object.keys(shader.uniforms)).toEqual(
      expect.arrayContaining(['uWaterNormal', 'uWaterTime', 'uRipples', 'uRippleDrift']),
    );
    view.dispose();
  }, 30_000);
});

beforeAll(() => {
  expect(world.features.some((f) => f.type === 'STREAM')).toBe(true);
});

describe('contact shadows in water (#242)', () => {
  it('fades a character’s ground shadow with the water depth, and leaves dry ground alone', () => {
    const q = new TerrainQueries(world);
    const stream = world.features.find((f) => f.type === 'STREAM')!;
    const wet = stream.points
      .map((p) => ({ p, w: q.waterAt(p.x, p.z) }))
      .find((c) => c.w && c.w.depth > 0.1)!;
    expect(wet).toBeDefined();
    const inWater = sinkInWater({ x: wet.p.x, z: wet.p.z, ground: 0, radius: 0.3, height: 0 }, q);
    expect(inWater.height).toBeCloseTo(wet.w!.depth * SHADOW_SINK, 5);
    const dry = { x: 0, z: 0, ground: 0, radius: 0.3, height: 0.05 };
    expect(q.waterAt(0, 0)).toBeNull();
    expect(sinkInWater(dry, q).height).toBe(0.05);
    expect(sinkInWater({ ...dry, height: Infinity }, q).height).toBe(Infinity);
    expect(sinkInWater({ ...dry }, null).height).toBe(0.05);
  });
});

describe('water test spawn (#242)', () => {
  it('finds a shallow ford across the view near the single-player camp, and its bank', async () => {
    const { SINGLE_PLAYER_SEED } = await import('../src/net/single-player-seed');
    const { waterSpot } = await import('../src/net/water-spawn');
    const { wantsTestSpawn } = await import('../src/net/starter-kit');
    const sp = worldForSeed(SINGLE_PLAYER_SEED);
    const q = new TerrainQueries(sp);
    const ford = waterSpot(sp, 'water.ford');
    const bank = waterSpot(sp, 'water.bank');
    expect(ford).not.toBeNull();
    expect(bank?.ford).toEqual(ford?.ford);
    const w = q.waterAt(ford!.x, ford!.z);
    expect(w?.deep).toBe(false);
    expect(w!.depth).toBeGreaterThan(0.15);
    expect(q.waterAt(bank!.x, bank!.z)).toBeNull();
    // The water lies ahead of the bank (down −Z, where yaw 0 faces).
    expect(bank!.z).toBeGreaterThan(ford!.z);
    expect(wantsTestSpawn('?spawn=water.ford', true)).toBe('water.ford');
    expect(wantsTestSpawn('?spawn=water.sea', true)).toBeNull();
  });
});
