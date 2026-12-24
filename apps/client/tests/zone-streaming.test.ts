import { describe, expect, it, vi } from 'vitest';
import { Mesh, BufferGeometry, Group } from 'three';
import { AssetManager } from '../src/assets/asset-manager';
import type { AssetManifest } from '../src/assets/manifest-types';
import { zoneBundle, zoneBundleResource } from '../src/assets/zone-bundles';
import {
  radialResource,
  STREAM_PREFETCH_M,
  STREAM_RELEASE_M,
  type StreamRing,
  type ZoneResource,
  ZoneStreamer,
} from '../src/assets/zone-streamer';
import { radialSpan, type TerrainView } from '../src/scenes/terrain-view';
import { createZoneScenery } from '../src/scenes/zone-scenery';

// The content's rings (bible → Zone rings), without loading content.
const RINGS: StreamRing[] = [
  { ring: 1, inner: 0, outer: 220 },
  { ring: 2, inner: 220, outer: 460 },
  { ring: 3, inner: 460, outer: 710 },
  { ring: 4, inner: 710, outer: 960 },
  { ring: 5, inner: 960, outer: 1200 },
];
const WOBBLE = 12;

function streamer(view: number) {
  return new ZoneStreamer(RINGS, {
    view,
    prefetch: STREAM_PREFETCH_M,
    release: STREAM_RELEASE_M,
    wobble: WOBBLE,
  });
}

/** Records acquire/release calls. */
function recorder(): ZoneResource & { log: string[]; held: Set<number> } {
  const log: string[] = [];
  const held = new Set<number>();
  return {
    name: 'recorder',
    log,
    held,
    acquire(ring) {
      log.push(`+${ring}`);
      held.add(ring);
    },
    release(ring) {
      log.push(`-${ring}`);
      held.delete(ring);
    },
  };
}

describe('ZoneStreamer', () => {
  it('wants only the rings the camera can reach, nearest first', () => {
    // Low (120 m) from the camp: ring 1 only, even with the prefetch margin. Medium (180 m)
    // prefetches ring 2 but cannot see it.
    expect(streamer(120).ringsWithin(0, STREAM_PREFETCH_M)).toEqual([1]);
    expect(streamer(180).ringsWithin(0, 0)).toEqual([1]);
    expect(streamer(180).ringsWithin(0, STREAM_PREFETCH_M)).toEqual([1, 2]);
    // Ultra sees 350 m: ring 2 is in view from the camp.
    expect(streamer(350).ringsWithin(0, 0)).toEqual([1, 2]);
    // Standing in ring 3, the nearest rings come first.
    expect(streamer(180).ringsWithin(600, 60)).toEqual([3, 4, 2]);
    // Beyond the last ring is still the last ring (the rim).
    expect(streamer(120).ringsWithin(1260, 0)).toEqual([5]);
  });

  it('has every ring in view loaded, and loaded well before it came into view', () => {
    for (const view of [120, 180, 260, 350]) {
      const s = streamer(view);
      const res = recorder();
      s.add(res);
      // First time each ring became wanted, by distance walked.
      const acquiredAt = new Map<number, number>();
      const walk = [
        ...Array.from({ length: 1260 }, (_, i) => i),
        ...Array.from({ length: 1260 }, (_, i) => 1259 - i),
      ];
      walk.forEach((r) => {
        s.update(r);
        for (const ring of res.held) if (!acquiredAt.has(ring)) acquiredAt.set(ring, r);
        for (const ring of s.ringsWithin(r, 0)) {
          expect(s.isResident(ring), `ring ${ring} in view at ${r} m (view ${view})`).toBe(true);
          expect(res.held.has(ring)).toBe(true);
        }
      });
      // Walking out, each ring beyond the first was wanted `prefetch` metres before it was seen.
      for (const ring of [2, 3, 4, 5]) {
        const seen = RINGS[ring - 1]!.inner - WOBBLE - view;
        expect(acquiredAt.get(ring)).toBeLessThanOrEqual(Math.max(0, seen - STREAM_PREFETCH_M + 1));
      }
    }
  });

  it('releases distant rings, and does not thrash along a boundary', () => {
    const s = streamer(120);
    const res = recorder();
    s.add(res);
    s.update(0);
    expect(res.log).toEqual(['+1']);
    // Out into ring 3 (Low): ring 2 loads 30 m out, ring 3 at 270 m; ring 1 drops beyond 472 m
    // (its edge plus the view and the release margin), ring 4 loads at 520 m.
    for (let r = 0; r <= 600; r += 5) s.update(r);
    expect(s.resident()).toEqual([2, 3, 4]);
    expect(res.log).toEqual(['+1', '+2', '+3', '-1', '+4']);
    // Pacing between 465 and 515 m stays inside every ring's gap between loading and releasing
    // (ring 1: back in at 412, ring 4: out below 458): nothing loads or drops.
    res.log.length = 0;
    for (let i = 0; i < 20; i++) {
      s.update(515);
      s.update(465);
    }
    expect(res.log).toEqual([]);
    s.update(410);
    expect(res.log).toEqual(['+1', '-4']);
    expect(s.stats).toMatchObject({ acquired: 5, released: 2 });
    s.dispose();
    expect(s.resident()).toEqual([]);
    expect(res.held.size).toBe(0);
    s.update(0); // disposed: nothing comes back
    expect(res.held.size).toBe(0);
  });

  it('acquires already-resident rings for a resource added later', () => {
    const s = streamer(350);
    s.update(0);
    const res = recorder();
    s.add(res);
    expect([...res.held].sort()).toEqual([1, 2]);
  });

  it('reports a failed load without breaking the ring', async () => {
    const s = streamer(120);
    const errors: unknown[] = [];
    s.onError = (e) => errors.push(e);
    s.add({ name: 'bad', acquire: () => Promise.reject(new Error('offline')), release: () => {} });
    s.add({
      name: 'throws',
      acquire: () => {
        throw new Error('sync');
      },
      release: () => {},
    });
    s.update(0);
    await s.ready(1);
    expect(errors).toHaveLength(2);
    expect(s.isResident(1)).toBe(true);
  });

  it('refuses a release margin under the prefetch margin', () => {
    expect(
      () => new ZoneStreamer(RINGS, { view: 100, prefetch: 50, release: 10, wobble: 0 }),
    ).toThrow(RangeError);
  });
});

describe('radialResource', () => {
  it('shows a group while any ring it spans is resident', () => {
    const s = streamer(120);
    const shown = new Set<string>();
    const group = (name: string, lo: number, hi: number) => ({
      lo,
      hi,
      show: vi.fn(() => shown.add(name)),
      hide: vi.fn(() => shown.delete(name)),
    });
    const camp = group('camp', 0, 100);
    const border = group('border', 150, 300); // spans rings 1 and 2
    const far = group('far', 1000, 1200);
    const res = radialResource('test', s, [camp, border, far]);
    s.add(res);
    s.update(0);
    expect([...shown].sort()).toEqual(['border', 'camp']);
    s.update(480); // ring 1 released, ring 2 kept: the border group stays up
    expect(s.isResident(1)).toBe(false);
    expect([...shown].sort()).toEqual(['border']);
    expect(border.hide).not.toHaveBeenCalled();
    expect(res.shown()).toBe(1);
    for (let r = 400; r <= 1100; r += 10) s.update(r);
    expect([...shown]).toEqual(['far']);
    expect(border.hide).toHaveBeenCalledTimes(1);
    expect(border.show).toHaveBeenCalledTimes(1);
  });

  it('finds the camp-relative span of a box', () => {
    expect(radialSpan([10, 0, -5, 20, 1, 5])).toEqual({ lo: 10, hi: Math.hypot(20, 5) });
    expect(radialSpan([-5, 0, -5, 5, 1, 5]).lo).toBe(0);
  });
});

const MANIFEST: AssetManifest = {
  assets: {
    'models/camp': { url: '/assets/core/models/camp.glb', bundle: 'core', kind: 'gltf', bytes: 1 },
    'models/z1': { url: '/assets/zone-1/models/z1.glb', bundle: 'zone-1', kind: 'gltf', bytes: 1 },
    'models/z2': { url: '/assets/zone-2/models/z2.glb', bundle: 'zone-2', kind: 'gltf', bytes: 1 },
    'audio/z2': { url: '/assets/zone-2/audio/z2.ogg', bundle: 'zone-2', kind: 'gltf', bytes: 1 },
  },
  bundles: {
    core: ['models/camp'],
    'zone-1': ['models/z1'],
    'zone-2': ['models/z2', 'audio/z2'],
  },
};

function assetSetup() {
  const loaded: string[] = [];
  const disposed: string[] = [];
  const manager = new AssetManager(
    MANIFEST,
    {
      gltf: (entry) => {
        loaded.push(entry.url);
        return Promise.resolve(entry.url);
      },
    },
    (value) => disposed.push(String(value)),
  );
  return { manager, loaded, disposed };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('zone bundles', () => {
  it('names bundles by ring', () => {
    expect(zoneBundle(3)).toBe('zone-3');
  });

  it('holds a reference per asset while resident and frees them on release', async () => {
    const { manager, loaded, disposed } = assetSetup();
    const res = zoneBundleResource(manager);
    await res.acquire(2);
    expect(loaded.sort()).toEqual(['/assets/zone-2/audio/z2.ogg', '/assets/zone-2/models/z2.glb']);
    expect(manager.refCount('models/z2')).toBe(1);
    // Someone else (a creature in view) also holds one: it survives the ring's release.
    await manager.acquire('models/z2');
    res.release(2);
    await tick();
    expect(manager.refCount('models/z2')).toBe(1);
    expect(disposed).toEqual(['/assets/zone-2/audio/z2.ogg']);
    // A ring with no bundle is a no-op.
    await res.acquire(5);
    res.release(5);
  });

  it('never downloads a ring released before its turn', async () => {
    const { manager, loaded } = assetSetup();
    let open = () => {};
    const gate = new Promise<void>((r) => (open = r));
    const res = zoneBundleResource(manager, () => gate);
    const pending = res.acquire(2);
    res.release(2);
    open();
    await pending;
    expect(loaded).toEqual([]);
  });
});

function fakeTerrain(): TerrainView {
  const chunk = (lo: number, hi: number) => ({
    meshes: [new Mesh(new BufferGeometry())],
    lo,
    hi,
  });
  return {
    root: new Group(),
    chunks: [chunk(0, 150), chunk(150, 300), chunk(900, 1200)],
    collidables: [],
    queries: null as never,
    heightAt: () => 0,
    surfaceAt: () => 0,
    update: () => {},
    useBark: () => {},
    dispose: () => {},
  };
}

describe('game zone scenery', () => {
  it('needs only the camp ring’s bundle before the first frame, then streams the rest', async () => {
    const { manager, loaded } = assetSetup();
    const terrain = fakeTerrain();
    const scenery = createZoneScenery({
      zones: RINGS.map((r) => ({
        ring: r.ring,
        innerRadius: r.inner,
        outerRadius: r.outer,
      })) as never,
      // Ultra: ring 2 is in view from the camp.
      viewDistance: 350,
      assets: manager,
      terrain,
      sites: { pois: [], landmarks: [], parts: [], landmarkDefs: [] },
      parent: new Group(),
    });
    // Every chunk starts hidden; the ones in reach are shown by `ready`.
    await scenery.ready({ x: 3, z: 4 });
    expect(terrain.chunks.map((c) => c.meshes[0]!.visible)).toEqual([true, true, false]);
    expect(scenery.streamer.resident()).toEqual([1, 2]);
    // Before the first frame: only zone-1 is fetched (core is the boot's), though ring 2 is up.
    expect(loaded).toEqual(['/assets/zone-1/models/z1.glb']);
    scenery.openDownloads();
    await tick();
    expect(loaded).toContain('/assets/zone-2/models/z2.glb');
    expect(scenery.shown()).toEqual({ chunks: 2, sites: 0 });
    // Far out, the camp's chunk is hidden and its GPU buffers freed.
    const dispose = vi.fn();
    terrain.chunks[0]!.meshes[0]!.geometry.addEventListener('dispose', dispose);
    for (let r = 0; r <= 1100; r += 10) scenery.update({ x: r, z: 0 });
    expect(terrain.chunks.map((c) => c.meshes[0]!.visible)).toEqual([false, false, true]);
    expect(dispose).toHaveBeenCalled();
    expect(manager.refCount('models/z1')).toBe(0);
    scenery.dispose();
    expect(scenery.streamer.resident()).toEqual([]);
  });
});
