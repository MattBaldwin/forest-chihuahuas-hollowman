/**
 * Zone streaming (#31): which zone rings' presentation resources are resident, decided by the
 * camera's distance from the camp. Presentation only: nothing here reads or changes the sim (the
 * sim's colliders are always loaded), and no Three.js, so it is unit-tested headlessly.
 *
 * A ring is a band of distance from the camp, `[inner, outer]`, padded by how far its boundary
 * wanders (`RingMap`). The camera sees everything within `view` metres (its far plane, the
 * preset's draw distance), so from radius `r` it can see radii `[r − view, r + view]`. A ring is:
 *
 * - **wanted** when that band, widened by `prefetch`, overlaps the ring: it is acquired before the
 *   camera can see into it, so nothing pops in at gameplay distance;
 * - **kept** while the band widened by `release` (more than `prefetch`) still overlaps it, so a
 *   player pacing along a boundary does not load and drop the same ring over and over;
 * - released once it is neither.
 *
 * Each resident ring holds one reference on every registered `ZoneResource` (asset bundles,
 * terrain chunks, site meshes, ...). Resources do their own reference counting for anything two
 * rings share.
 */

/** A ring as the streamer sees it: a band of distance from the camp, in metres. */
export interface StreamRing {
  ring: number;
  inner: number;
  outer: number;
}

/** Something loaded per ring. `acquire` may be async (a download); `release` is immediate. */
export interface ZoneResource {
  readonly name: string;
  acquire(ring: number): void | Promise<void>;
  release(ring: number): void;
}

export interface StreamDistances {
  /** How far the camera sees (its far plane). */
  view: number;
  /** Extra distance at which a ring starts loading. */
  prefetch: number;
  /** Extra distance beyond which a resident ring is released; more than `prefetch`. */
  release: number;
  /** How far ring boundaries wander from their nominal radii (`BOUNDARY_WOBBLE`). */
  wobble: number;
}

/**
 * Streaming margins (agent's choice). Loading a ring's local resources takes a frame or two and
 * its downloads a few seconds; 60 m is about 9 s at a sprint. Releasing 60 m further out than
 * loading gives 120 m of hysteresis.
 */
export const STREAM_PREFETCH_M = 60;
export const STREAM_RELEASE_M = 120;
/**
 * The camera must move this far (radially) before the rings are worked out again, so a frame
 * that barely moved allocates nothing. Far below the margins above.
 */
export const STREAM_STEP_M = 2;

export interface StreamStats {
  acquired: number;
  released: number;
  worstStepMs: number;
}

type Clock = () => number;

interface Held {
  ready: Promise<void>;
}

export class ZoneStreamer {
  private readonly rings: readonly StreamRing[];
  private readonly resources: ZoneResource[] = [];
  private readonly distances: StreamDistances;
  private readonly held = new Map<number, Held>();
  private readonly now: Clock;
  private lastRadius = Number.NaN;
  private disposed = false;
  readonly stats: StreamStats = { acquired: 0, released: 0, worstStepMs: 0 };
  /** Called when a resource fails to load a ring (it is retried the next time it is wanted). */
  onError: (error: unknown, ring: number, resource: string) => void = (error, ring, resource) =>
    console.warn(`[zone-streamer] ${resource} failed for ring ${ring}`, error);

  constructor(
    rings: readonly StreamRing[],
    distances: StreamDistances,
    now: Clock = () => performance.now(),
  ) {
    if (!(distances.release >= distances.prefetch))
      throw new RangeError('Release distance must be at least the prefetch distance');
    this.rings = [...rings].sort((a, b) => a.ring - b.ring);
    this.distances = distances;
    this.now = now;
  }

  /** Register a resource; rings already resident are acquired for it at once. */
  add(resource: ZoneResource): this {
    this.resources.push(resource);
    for (const [ring, held] of this.held) {
      const loading = this.acquireOne(resource, ring);
      held.ready = Promise.all([held.ready, loading]).then(() => undefined);
    }
    return this;
  }

  /** Rings the camera may see from `radius` with `extra` metres of margin, nearest first. */
  ringsWithin(radius: number, extra: number): number[] {
    const reach = this.distances.view + extra;
    return this.ringsOverlapping(radius - reach, radius + reach, radius);
  }

  /**
   * Rings whose padded band overlaps the distances `[lo, hi]` from the camp, ordered by distance
   * from `from` (default `lo`). Something spanning those distances (a terrain chunk, a site) can
   * be seen only while one of these rings is resident.
   */
  ringsOverlapping(lo: number, hi: number, from: number = lo): number[] {
    const last = this.rings.length - 1;
    const hits: { ring: number; gap: number }[] = [];
    this.rings.forEach((r, i) => {
      // The innermost ring reaches the camp; the outermost runs to the world's rim.
      const inner = i === 0 ? -Infinity : r.inner - this.distances.wobble;
      const outer = i === last ? Infinity : r.outer + this.distances.wobble;
      if (outer < lo || inner > hi) return;
      const gap = from < inner ? inner - from : from > outer ? from - outer : 0;
      hits.push({ ring: r.ring, gap });
    });
    return hits.sort((a, b) => a.gap - b.gap || a.ring - b.ring).map((h) => h.ring);
  }

  /** The ring the camera is in (by nominal radius). */
  ringAt(radius: number): number {
    for (const r of this.rings) if (radius < r.outer) return r.ring;
    return this.rings[this.rings.length - 1]?.ring ?? 1;
  }

  /**
   * Move the camera to `radius` (metres from the camp). Acquires newly wanted rings, nearest
   * first, and releases rings out of reach. Does nothing until the camera has moved
   * `STREAM_STEP_M` since the last time.
   */
  update(radius: number): void {
    if (this.disposed || Math.abs(radius - this.lastRadius) < STREAM_STEP_M) return;
    this.lastRadius = radius;
    const start = this.now();
    const wanted = this.ringsWithin(radius, this.distances.prefetch);
    const keep = new Set(this.ringsWithin(radius, this.distances.release));
    let changed = false;
    // Acquire before releasing, so something two rings share (a terrain chunk across a boundary)
    // is never dropped and rebuilt in the same step.
    for (const ring of wanted) {
      if (this.held.has(ring)) continue;
      this.acquireRing(ring);
      changed = true;
    }
    for (const ring of [...this.held.keys()]) {
      if (keep.has(ring)) continue;
      this.releaseRing(ring);
      changed = true;
    }
    if (changed) this.stats.worstStepMs = Math.max(this.stats.worstStepMs, this.now() - start);
  }

  /** Resolves once every resource has loaded `ring` (immediately if it is not resident). */
  ready(ring: number): Promise<void> {
    return this.held.get(ring)?.ready ?? Promise.resolve();
  }

  isResident(ring: number): boolean {
    return this.held.has(ring);
  }

  /** Resident rings, innermost first. */
  resident(): number[] {
    return [...this.held.keys()].sort((a, b) => a - b);
  }

  /** Release every ring and stop. */
  dispose(): void {
    for (const ring of [...this.held.keys()]) this.releaseRing(ring);
    this.disposed = true;
  }

  private acquireRing(ring: number): void {
    const loads = this.resources.map((r) => this.acquireOne(r, ring));
    this.held.set(ring, { ready: Promise.all(loads).then(() => undefined) });
    this.stats.acquired++;
  }

  private acquireOne(resource: ZoneResource, ring: number): Promise<void> {
    try {
      return Promise.resolve(resource.acquire(ring)).catch((error: unknown) =>
        this.onError(error, ring, resource.name),
      );
    } catch (error) {
      this.onError(error, ring, resource.name);
      return Promise.resolve();
    }
  }

  private releaseRing(ring: number): void {
    this.held.delete(ring);
    for (const r of this.resources) r.release(ring);
    this.stats.released++;
  }
}

/** Something placed over a band of distance from the camp, shown only while it may be seen. */
export interface RadialGroup {
  /** Nearest and farthest distance from the camp that it covers, in metres. */
  lo: number;
  hi: number;
  /** Make it drawable (build it, or add it back). */
  show(): void;
  /** Free what it holds on the GPU; `show` must be able to bring it back. */
  hide(): void;
}

/**
 * A `ZoneResource` over groups placed by distance (terrain chunks, sites): each group is shown
 * while at least one resident ring overlaps its band, and hidden when the last one is released.
 */
export function radialResource(
  name: string,
  streamer: ZoneStreamer,
  groups: readonly RadialGroup[],
): ZoneResource & { shown(): number } {
  const byRing = new Map<number, RadialGroup[]>();
  for (const g of groups) {
    for (const ring of streamer.ringsOverlapping(g.lo, g.hi)) {
      let list = byRing.get(ring);
      if (!list) byRing.set(ring, (list = []));
      list.push(g);
    }
  }
  const count = new Map<RadialGroup, number>();
  return {
    name,
    acquire(ring) {
      for (const g of byRing.get(ring) ?? []) {
        const n = count.get(g) ?? 0;
        count.set(g, n + 1);
        if (n === 0) g.show();
      }
    },
    release(ring) {
      for (const g of byRing.get(ring) ?? []) {
        const n = count.get(g) ?? 0;
        if (n <= 0) continue;
        if (n === 1) {
          count.delete(g);
          g.hide();
        } else count.set(g, n - 1);
      }
    },
    shown() {
      return count.size;
    },
  };
}
