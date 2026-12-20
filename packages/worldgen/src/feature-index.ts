import type { FeatureVertex, TerrainFeature } from './types';

/** What `FeatureIndex.forEachHit` reports. The object is reused: copy what you keep. */
export interface FeatureHit {
  feature: TerrainFeature;
  /** Segment index (from point `seg` to point `seg + 1`, wrapping when closed). */
  seg: number;
  /** Position along the segment, 0..1. */
  t: number;
  /** Distance from the centre line. */
  d: number;
  /** Segment direction (unit), from point `seg` towards `seg + 1`. */
  dirX: number;
  dirZ: number;
  halfWidth: number;
  core: number;
  magnitude: number;
  level: number;
}

const BUCKET = 32;

function segmentCount(f: TerrainFeature): number {
  const n = f.points.length;
  if (n === 1) return 1;
  return f.closed ? n : n - 1;
}

function endpoints(f: TerrainFeature, seg: number): [FeatureVertex, FeatureVertex] {
  const pts = f.points;
  const a = pts[seg] as FeatureVertex;
  const b = (pts.length === 1 ? a : pts[(seg + 1) % pts.length]) as FeatureVertex;
  return [a, b];
}

/**
 * A uniform grid over feature segments, for "which features are at (x, z)?" queries. Used to
 * shape the heightmap, and by the sim's water, flow and gully queries. Built from plain
 * `TerrainFeature` data, so the server and client build identical indexes.
 */
export class FeatureIndex {
  private readonly origin: number;
  private readonly size: number;
  private readonly buckets: Int32Array[];
  private readonly bestD: Float64Array;
  private readonly bestT: Float64Array;
  private readonly bestSeg: Int32Array;
  private readonly stamp: Uint32Array;
  private gen = 0;
  private readonly touched: number[] = [];
  private readonly hit: FeatureHit;

  readonly features: readonly TerrainFeature[];

  constructor(features: readonly TerrainFeature[], extent: number) {
    this.features = features;
    this.origin = extent;
    this.size = Math.ceil((2 * extent) / BUCKET) + 1;
    const lists: number[][] = Array.from({ length: this.size * this.size }, () => []);
    features.forEach((f, fi) => {
      const segs = segmentCount(f);
      for (let s = 0; s < segs; s++) {
        const [a, b] = endpoints(f, s);
        const pad = a.halfWidth > b.halfWidth ? a.halfWidth : b.halfWidth;
        const x0 = this.cell(Math.min(a.x, b.x) - pad);
        const x1 = this.cell(Math.max(a.x, b.x) + pad);
        const z0 = this.cell(Math.min(a.z, b.z) - pad);
        const z1 = this.cell(Math.max(a.z, b.z) + pad);
        for (let cz = z0; cz <= z1; cz++) {
          for (let cx = x0; cx <= x1; cx++) {
            lists[cz * this.size + cx]?.push(fi, s);
          }
        }
      }
    });
    this.buckets = lists.map((l) => Int32Array.from(l));
    this.bestD = new Float64Array(features.length);
    this.bestT = new Float64Array(features.length);
    this.bestSeg = new Int32Array(features.length);
    this.stamp = new Uint32Array(features.length);
    this.hit = {
      feature: features[0] as TerrainFeature,
      seg: 0,
      t: 0,
      d: 0,
      dirX: 0,
      dirZ: 0,
      halfWidth: 0,
      core: 0,
      magnitude: 0,
      level: 0,
    };
  }

  private cell(v: number): number {
    const c = Math.floor((v + this.origin) / BUCKET);
    return c < 0 ? 0 : c >= this.size ? this.size - 1 : c;
  }

  /**
   * Calls `fn` once per feature whose influence (half-width) contains (x, z), with the nearest
   * point on that feature's centre line. Features come in index order.
   */
  forEachHit(x: number, z: number, fn: (hit: FeatureHit) => void): void {
    const list = this.buckets[this.cell(z) * this.size + this.cell(x)];
    if (!list || list.length === 0) return;
    this.gen = (this.gen + 1) >>> 0 || 1;
    const touched = this.touched;
    touched.length = 0;
    for (let i = 0; i < list.length; i += 2) {
      const fi = list[i] as number;
      const s = list[i + 1] as number;
      const pts = (this.features[fi] as TerrainFeature).points;
      const a = pts[s] as FeatureVertex;
      const b = (pts.length === 1 ? a : pts[s + 1 === pts.length ? 0 : s + 1]) as FeatureVertex;
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const len2 = ex * ex + ez * ez;
      let t = len2 > 0 ? ((x - a.x) * ex + (z - a.z) * ez) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = a.x + ex * t - x;
      const pz = a.z + ez * t - z;
      const d = Math.sqrt(px * px + pz * pz);
      if (this.stamp[fi] !== this.gen) {
        this.stamp[fi] = this.gen;
        this.bestD[fi] = d;
        this.bestT[fi] = t;
        this.bestSeg[fi] = s;
        touched.push(fi);
      } else if (d < (this.bestD[fi] as number)) {
        this.bestD[fi] = d;
        this.bestT[fi] = t;
        this.bestSeg[fi] = s;
      }
    }
    touched.sort((p, q) => p - q);
    const hit = this.hit;
    for (const fi of touched) {
      const f = this.features[fi] as TerrainFeature;
      const seg = this.bestSeg[fi] as number;
      const t = this.bestT[fi] as number;
      const [a, b] = endpoints(f, seg);
      const halfWidth = a.halfWidth + (b.halfWidth - a.halfWidth) * t;
      const d = this.bestD[fi] as number;
      if (d > halfWidth) continue;
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const el = Math.sqrt(ex * ex + ez * ez);
      hit.feature = f;
      hit.seg = seg;
      hit.t = t;
      hit.d = d;
      hit.dirX = el > 0 ? ex / el : 0;
      hit.dirZ = el > 0 ? ez / el : 0;
      hit.halfWidth = halfWidth;
      hit.core = a.core + (b.core - a.core) * t;
      hit.magnitude = a.magnitude + (b.magnitude - a.magnitude) * t;
      hit.level = a.level + (b.level - a.level) * t;
      fn(hit);
    }
  }
}
