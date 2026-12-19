import type { AssetManifest, ManifestEntry } from './manifest-types';

/** Progress of a bundle load, 0..1 overall plus per-asset detail. */
export interface BundleProgress {
  bundle: string;
  loaded: number;
  total: number;
  /** Overall fraction in [0, 1]. */
  fraction: number;
}

/**
 * Loads one asset file. Implementations wrap GLTFLoader, KTX2Loader, audio decode, ...
 * `onProgress` receives a fraction in [0, 1] for this one file.
 */
export type AssetLoader<T = unknown> = (
  entry: ManifestEntry,
  onProgress: (fraction: number) => void,
) => Promise<T>;

export type AssetDisposer = (value: unknown, entry: ManifestEntry) => void;

interface CacheSlot {
  promise: Promise<unknown>;
  value?: unknown;
  refs: number;
}

/**
 * Resolves `AssetRef`s through the manifest, loads each file once, and
 * reference-counts users. Releasing the last reference disposes the asset
 * (GPU memory) and evicts it from the cache. Loaders are injected per asset
 * kind, so this class has no Three.js dependency and is unit-testable.
 */
export class AssetManager {
  private readonly cache = new Map<string, CacheSlot>();
  private readonly listeners = new Set<(p: BundleProgress) => void>();
  private readonly manifest: AssetManifest;
  private readonly loaders: Partial<Record<ManifestEntry['kind'], AssetLoader>>;
  private readonly dispose: AssetDisposer;

  constructor(
    manifest: AssetManifest,
    loaders: Partial<Record<ManifestEntry['kind'], AssetLoader>>,
    dispose: AssetDisposer = () => {},
  ) {
    this.manifest = manifest;
    this.loaders = loaders;
    this.dispose = dispose;
  }

  entry(ref: string): ManifestEntry {
    const entry = this.manifest.assets[ref];
    if (!entry) throw new Error(`Unknown asset ref "${ref}" (not in the asset manifest)`);
    return entry;
  }

  bundleRefs(bundle: string): readonly string[] {
    return this.manifest.bundles[bundle] ?? [];
  }

  /** Subscribe to bundle progress events from `loadBundle`. */
  onProgress(listener: (p: BundleProgress) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Load (or reuse) an asset and take a reference to it. Pair with `release(ref)`. */
  acquire<T>(ref: string, onProgress: (fraction: number) => void = () => {}): Promise<T> {
    const existing = this.cache.get(ref);
    if (existing) {
      existing.refs++;
      onProgress(1);
      return existing.promise as Promise<T>;
    }
    const entry = this.entry(ref);
    const loader = this.loaders[entry.kind];
    if (!loader)
      return Promise.reject(new Error(`No loader registered for "${entry.kind}" assets`));
    const slot: CacheSlot = { refs: 1, promise: Promise.resolve() };
    slot.promise = loader(entry, onProgress).then(
      (value) => {
        slot.value = value;
        onProgress(1);
        return value;
      },
      (error: unknown) => {
        this.cache.delete(ref);
        throw error;
      },
    );
    this.cache.set(ref, slot);
    return slot.promise as Promise<T>;
  }

  /** Drop one reference; the last release disposes the asset. */
  release(ref: string): void {
    const slot = this.cache.get(ref);
    if (!slot) return;
    slot.refs--;
    if (slot.refs > 0) return;
    this.cache.delete(ref);
    const entry = this.manifest.assets[ref];
    if (entry) {
      void slot.promise.then(
        (value) => this.dispose(value, entry),
        () => {},
      );
    }
  }

  refCount(ref: string): number {
    return this.cache.get(ref)?.refs ?? 0;
  }

  isLoaded(ref: string): boolean {
    return this.cache.get(ref)?.value !== undefined;
  }

  /** Acquire every asset in a bundle, reporting byte-weighted progress. */
  async loadBundle(bundle: string): Promise<void> {
    const refs = this.bundleRefs(bundle);
    const weights = refs.map((r) => Math.max(1, this.entry(r).bytes));
    const total = weights.reduce((a, b) => a + b, 0);
    const done = refs.map(() => 0);
    const emit = () => {
      const loaded = done.reduce((sum, f, i) => sum + f * (weights[i] as number), 0);
      const progress = { bundle, loaded, total, fraction: total ? loaded / total : 1 };
      for (const l of this.listeners) l(progress);
    };
    emit();
    await Promise.all(
      refs.map((ref, i) =>
        this.acquire(ref, (f) => {
          done[i] = Math.min(1, Math.max(done[i] as number, f));
          emit();
        }),
      ),
    );
  }

  /** Release every asset in a bundle (one reference each). */
  unloadBundle(bundle: string): void {
    for (const ref of this.bundleRefs(bundle)) this.release(ref);
  }
}
