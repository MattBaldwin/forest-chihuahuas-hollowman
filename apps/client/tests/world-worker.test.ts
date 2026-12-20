import { sceneryFingerprint, worldFingerprint, type WorldData } from '@fch/worldgen';
import type { Mesh } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  barkPixels,
  cardAtlasPixels,
  generateTexturePixels,
  groundPixels,
  stonePixels,
  type TexturePixels,
} from '../src/scenes/flora/texture-pixels';
import { buildTerrainMeshData } from '../src/scenes/terrain-data';
import { createTerrainView } from '../src/scenes/terrain-view';
import { worldForSeed, zones } from '../src/world';
import { buildClientWorld, type ClientWorld } from '../src/world-worker/build';
import {
  loadClientWorld,
  setWorldWorkers,
  type WorkerPort,
  type WorldWorkers,
} from '../src/world-worker/client-world';
import type { FromWorldWorker, ToTextureWorker, ToWorldWorker } from '../src/world-worker/messages';
import { pack, unpack } from '../src/world-worker/transfer';

/** Byte-for-byte equality (fast for large arrays, unlike a deep equal). */
function sameBytes(a: ArrayBufferView, b: ArrayBufferView): boolean {
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(
    Buffer.from(b.buffer, b.byteOffset, b.byteLength),
  );
}

describe('pack / unpack', () => {
  it('round-trips plain data, typed arrays and numbers JSON cannot hold', () => {
    const value = {
      name: 'world',
      list: [1, 'two', { three: 3 }, null, true],
      floats: Float32Array.of(1.5, -2.25, Number.NaN),
      bytes: Uint8Array.of(1, 2, 3),
      ints: Int32Array.of(-7, 8),
      wide: Uint32Array.of(4_000_000_000),
      doubles: Float64Array.of(Math.PI),
      nested: { deep: [Uint16Array.of(65535, 0)] },
      special: [Number.NaN, Infinity, -Infinity, -0],
      empty: new Float32Array(0),
    };
    const out = unpack<typeof value>(pack(value));
    expect(out.name).toBe('world');
    expect(out.list).toEqual(value.list);
    expect(out.floats).toBeInstanceOf(Float32Array);
    expect([...out.floats.slice(0, 2)]).toEqual([1.5, -2.25]);
    expect(Number.isNaN(out.floats[2])).toBe(true);
    expect(out.bytes).toEqual(value.bytes);
    expect(out.ints).toEqual(value.ints);
    expect(out.wide).toEqual(value.wide);
    expect(out.doubles).toEqual(value.doubles);
    expect(out.nested.deep[0]).toEqual(value.nested.deep[0]);
    expect(Number.isNaN(out.special[0])).toBe(true);
    expect(out.special.slice(1, 3)).toEqual([Infinity, -Infinity]);
    expect(Object.is(out.special[3], -0)).toBe(true);
    expect(out.empty).toEqual(new Float32Array(0));
  });

  it('returns typed arrays as aligned views on the one buffer: no copy', () => {
    const buffer = pack({ a: Uint8Array.of(1, 2, 3), b: Float64Array.of(1, 2), c: 'x' });
    const out = unpack<{ a: Uint8Array; b: Float64Array }>(buffer);
    expect(out.a.buffer).toBe(buffer);
    expect(out.b.buffer).toBe(buffer);
    expect(out.b.byteOffset % 8).toBe(0);
  });

  it('carries a generated world and its terrain bit for bit', () => {
    const built = buildClientWorld('client-terrain');
    const out = unpack<ClientWorld>(pack(built));
    expect(worldFingerprint(out.world)).toBe(worldFingerprint(built.world));
    expect(sceneryFingerprint(out.world)).toBe(sceneryFingerprint(built.world));
    expect(sameBytes(out.world.heightmap.heights, built.world.heightmap.heights)).toBe(true);
    expect(out.world.features).toEqual(built.world.features);
    expect(out.world.pois).toEqual(built.world.pois);
    expect(out.terrain.chunks.length).toBe(built.terrain.chunks.length);
    out.terrain.chunks.forEach((chunk, i) => {
      const want = built.terrain.chunks[i]!;
      for (const key of ['position', 'normal', 'color', 'uv', 'index', 'sphere', 'box'] as const)
        expect(sameBytes(chunk[key], want[key])).toBe(true);
      expect(chunk.water === null).toBe(want.water === null);
    });
  }, 30_000);
});

describe('terrain mesh data', () => {
  const world = worldForSeed('client-terrain');

  it('builds the same terrain view as building it in place', () => {
    const inPlace = createTerrainView(world, zones());
    const fromData = createTerrainView(
      world,
      zones(),
      undefined,
      unpack(pack(buildTerrainMeshData(world, zones()))),
    );
    const meshes = (v: typeof inPlace) => v.root.children.filter((c) => c.name !== 'deadfall');
    expect(meshes(fromData).length).toBe(meshes(inPlace).length);
    for (const [i, a] of meshes(inPlace).entries()) {
      const b = meshes(fromData)[i] as Mesh;
      const ga = (a as Mesh).geometry;
      expect(b.name).toBe(a.name);
      for (const attr of Object.keys(ga.attributes))
        expect(sameBytes(b.geometry.getAttribute(attr).array, ga.getAttribute(attr).array)).toBe(
          true,
        );
      expect(sameBytes(b.geometry.index!.array, ga.index!.array)).toBe(true);
      expect(b.geometry.boundingSphere!.radius).toBeCloseTo(ga.boundingSphere!.radius, 3);
    }
    inPlace.dispose();
    fromData.dispose();
  }, 30_000);
});

/** In-process stand-ins for the two workers: messages cross by structured clone, with transfer. */
class FakeWorker<In> implements WorkerPort<In> {
  readonly received: In[] = [];
  private readonly listeners = new Map<string, Set<(event: never) => void>>();
  private readonly reply: (message: In) => [FromWorldWorker, Transferable[]] | null;
  terminated = false;
  /** `reply` returning null: the worker never answers (it hangs, or died silently). */
  constructor(reply: (message: In) => [FromWorldWorker, Transferable[]] | null) {
    this.reply = reply;
  }
  terminate(): void {
    this.terminated = true;
  }
  postMessage(message: In): void {
    // What crosses into the worker is cloned, as a real postMessage would.
    this.received.push(structuredClone(message));
    queueMicrotask(() => {
      const answer = this.reply(message);
      if (!answer) return;
      const [out, transfer] = answer;
      const data = structuredClone(out, { transfer });
      for (const l of this.listeners.get('message') ?? []) l({ data } as never);
    });
  }
  addEventListener(type: string, listener: (event: never) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: (event: never) => void): void {
    this.listeners.get(type)?.delete(listener);
  }
  fail(message: string): void {
    for (const l of this.listeners.get('error') ?? []) l({ message } as never);
  }
  get listening(): number {
    return [...this.listeners.values()].reduce((n, s) => n + s.size, 0);
  }
}

const smallPixels = (): TexturePixels => ({
  bark: { size: 2, map: new Uint8Array(16), normalMap: new Uint8Array(16) },
  stone: { size: 2, map: new Uint8Array(16), normalMap: new Uint8Array(16) },
  atlas: { size: 2, map: new Uint8Array(16) },
  ground: {
    size: 2,
    map: new Uint8Array(16),
    normalMap: new Uint8Array(16),
    roughnessMap: new Uint8Array(16),
  },
});

describe('loadClientWorld', () => {
  afterEach(() => setWorldWorkers(null));

  const workers = () => {
    const sent: ArrayBuffer[] = [];
    const world = new FakeWorker<ToWorldWorker>((m) => {
      const buffer = pack(buildClientWorld(m.seed));
      sent.push(buffer);
      return [{ type: 'BUILT', id: m.id, world: buffer }, [buffer]];
    });
    const textures = new FakeWorker<ToTextureWorker>((m) => {
      const buffer = pack(smallPixels());
      sent.push(buffer);
      return [{ type: 'TEXTURES', id: m.id, textures: buffer }, [buffer]];
    });
    setWorldWorkers({ world, textures } as WorldWorkers);
    return { world, textures, sent };
  };

  it('asks the workers with the seed only and receives the world by transfer', async () => {
    const { world, textures, sent } = workers();
    const loaded = await loadClientWorld('client-terrain');
    // Only the seed goes in; no world data is posted to a worker.
    expect(world.received).toEqual([
      { type: 'BUILD', id: expect.any(Number), seed: 'client-terrain' },
    ]);
    expect(textures.received).toEqual([{ type: 'TEXTURES', id: expect.any(Number) }]);
    // The worker's buffers were transferred (detached on its side), not copied.
    expect(sent.every((b) => b.byteLength === 0)).toBe(true);
    const expected: WorldData = worldForSeed('client-terrain');
    expect(worldFingerprint(loaded.world)).toBe(worldFingerprint(expected));
    expect(loaded.terrain.chunks.length).toBeGreaterThan(0);
    expect(loaded.textures.ground.roughnessMap).toBeInstanceOf(Uint8Array);
    expect(world.listening + textures.listening).toBe(0);
    expect(world.terminated || textures.terminated).toBe(false); // kept for the next load
  }, 30_000);

  it('rejects when a worker fails to load', async () => {
    const world = new FakeWorker<ToWorldWorker>((m) => [
      { type: 'FAILED', id: m.id, message: 'unreachable' },
      [],
    ]);
    const textures = new FakeWorker<ToTextureWorker>((m) => [
      { type: 'FAILED', id: m.id, message: 'unreachable' },
      [],
    ]);
    setWorldWorkers({ world, textures } as WorldWorkers);
    const failing = loadClientWorld('x');
    world.fail('boom');
    await expect(failing).rejects.toThrow('World worker: boom');
    // Both workers of the pair are stopped, not only the one that failed.
    expect(world.terminated && textures.terminated).toBe(true);
  });

  it('gives up on workers that never answer, and stops both (#161)', async () => {
    const world = new FakeWorker<ToWorldWorker>(() => null);
    const textures = new FakeWorker<ToTextureWorker>((m) => {
      const buffer = pack(smallPixels());
      return [{ type: 'TEXTURES', id: m.id, textures: buffer }, [buffer]];
    });
    setWorldWorkers({ world, textures } as WorldWorkers);
    await expect(loadClientWorld('x', 20)).rejects.toThrow('World worker: no answer in 20 ms');
    expect(world.terminated && textures.terminated).toBe(true);
    expect(world.listening + textures.listening).toBe(0);
  });

  it('rejects with the worker’s message when a build throws', async () => {
    const world = new FakeWorker<ToWorldWorker>((m) => [
      { type: 'FAILED', id: m.id, message: 'no zones' },
      [],
    ]);
    const textures = new FakeWorker<ToTextureWorker>((m) => {
      const buffer = pack(smallPixels());
      return [{ type: 'TEXTURES', id: m.id, textures: buffer }, [buffer]];
    });
    setWorldWorkers({ world, textures } as WorldWorkers);
    await expect(loadClientWorld('x')).rejects.toThrow('World worker: no zones');
  });
});

describe('texture pixels', () => {
  it('are the sizes the textures expect', () => {
    const a = generateTexturePixels();
    expect(a.bark.size).toBe(512);
    expect(a.stone.size).toBe(256);
    expect(a.atlas.size).toBe(1024);
    expect(a.ground.size).toBe(1024);
    expect(a.ground.roughnessMap.length).toBe(1024 * 1024 * 4);
  }, 30_000);

  it('are deterministic', () => {
    // Small sizes: the same code paths, a fraction of the work.
    for (const make of [
      () => barkPixels(64),
      () => stonePixels(64),
      () => cardAtlasPixels(256),
      () => groundPixels(128),
    ]) {
      const a: Record<string, unknown> = { ...make() };
      const b: Record<string, unknown> = { ...make() };
      for (const key of Object.keys(a)) {
        const x = a[key];
        const y = b[key];
        if (ArrayBuffer.isView(x) && ArrayBuffer.isView(y)) expect(sameBytes(x, y)).toBe(true);
        else expect(y).toEqual(x);
      }
    }
  });
});
