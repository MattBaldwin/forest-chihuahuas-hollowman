import { describe, expect, it, vi } from 'vitest';
import { AssetManager, type BundleProgress } from '../src/assets/asset-manager';
import type { AssetManifest } from '../src/assets/manifest-types';

const manifest: AssetManifest = {
  assets: {
    'models/a': { url: '/assets/core/models/a.glb', bundle: 'core', kind: 'gltf', bytes: 300 },
    'models/b': { url: '/assets/core/models/b.glb', bundle: 'core', kind: 'gltf', bytes: 100 },
    'textures/c': {
      url: '/assets/zone-1/textures/c.ktx2',
      bundle: 'zone-1',
      kind: 'ktx2',
      bytes: 50,
    },
    'audio/d': { url: '/assets/core/audio/d.ogg', bundle: 'other', kind: 'audio', bytes: 1 },
  },
  bundles: { core: ['models/a', 'models/b'], 'zone-1': ['textures/c'], other: ['audio/d'] },
};

function setup() {
  const loads: string[] = [];
  const disposed: string[] = [];
  const pending = new Map<
    string,
    { resolve: (v: unknown) => void; progress: (f: number) => void }
  >();
  const loader = vi.fn((entry: { url: string }, onProgress: (f: number) => void) => {
    loads.push(entry.url);
    return new Promise((resolve) => pending.set(entry.url, { resolve, progress: onProgress }));
  });
  const manager = new AssetManager(manifest, { gltf: loader, ktx2: loader }, (value) =>
    disposed.push(String(value)),
  );
  return { manager, loads, disposed, pending };
}

describe('AssetManager', () => {
  it('loads once, caches and reference-counts', async () => {
    const { manager, loads, disposed, pending } = setup();
    const p1 = manager.acquire('models/a');
    const p2 = manager.acquire('models/a');
    expect(loads).toEqual(['/assets/core/models/a.glb']);
    expect(manager.refCount('models/a')).toBe(2);
    pending.get('/assets/core/models/a.glb')?.resolve('A');
    expect(await p1).toBe('A');
    expect(await p2).toBe('A');
    expect(manager.isLoaded('models/a')).toBe(true);
    manager.release('models/a');
    await Promise.resolve();
    expect(disposed).toEqual([]);
    manager.release('models/a');
    await new Promise((r) => setTimeout(r));
    expect(disposed).toEqual(['A']);
    expect(manager.refCount('models/a')).toBe(0);
    manager.release('models/a'); // no-op
    const p3 = manager.acquire('models/a');
    expect(loads).toHaveLength(2);
    pending.get('/assets/core/models/a.glb')?.resolve('A2');
    expect(await p3).toBe('A2');
  });

  it('rejects unknown refs and kinds without a loader, and evicts failed loads', async () => {
    const { manager } = setup();
    expect(() => manager.entry('models/nope')).toThrow(/Unknown asset ref/);
    await expect(manager.acquire('audio/d')).rejects.toThrow(/No loader/);
    const failing = new AssetManager(manifest, { gltf: () => Promise.reject(new Error('404')) });
    await expect(failing.acquire('models/a')).rejects.toThrow('404');
    expect(failing.refCount('models/a')).toBe(0);
  });

  it('reports byte-weighted bundle progress', async () => {
    const { manager, pending } = setup();
    const events: BundleProgress[] = [];
    const off = manager.onProgress((p) => events.push(p));
    const done = manager.loadBundle('core');
    expect(events[0]).toMatchObject({ bundle: 'core', fraction: 0, total: 400 });
    pending.get('/assets/core/models/a.glb')?.progress(0.5);
    expect(events.at(-1)?.fraction).toBeCloseTo(150 / 400);
    pending.get('/assets/core/models/a.glb')?.resolve('A');
    pending.get('/assets/core/models/b.glb')?.resolve('B');
    await done;
    expect(events.at(-1)?.fraction).toBe(1);
    expect(manager.refCount('models/b')).toBe(1);
    manager.unloadBundle('core');
    expect(manager.refCount('models/b')).toBe(0);
    off();
    await manager.loadBundle('empty');
    expect(events.at(-1)?.bundle).toBe('core');
  });
});
