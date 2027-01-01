import { detCos, detSin } from '../det-math';
import type { WorldData } from '../types';
import { POI_VARIETY } from './config';
import { ROUTE_BINS, binBearing } from './sites';

export { POI_VARIETY };

/**
 * The kinds of point of interest a route out of camp meets along each bearing: in each ring
 * (innermost first) the site nearest that bearing. One list per bearing bin.
 */
export function poiRoutes(world: WorldData): string[][] {
  const byRing = new Map<number, { poi: string; ux: number; uz: number }[]>();
  for (const p of world.pois) {
    if (p.trailside) continue; // finds beside a trail are no ring's sites (#442)
    const list = byRing.get(p.ring) ?? [];
    const len = Math.sqrt(p.x * p.x + p.z * p.z);
    list.push({ poi: p.poi, ux: p.x / len, uz: p.z / len });
    byRing.set(p.ring, list);
  }
  const rings = [...byRing.keys()].sort((a, b) => a - b);
  const routes: string[][] = [];
  for (let b = 0; b < ROUTE_BINS; b++) {
    const th = binBearing(b);
    const bx = detCos(th);
    const bz = detSin(th);
    const seq: string[] = [];
    for (const ring of rings) {
      // Nearest by angle = largest cosine with the bearing.
      let best = '';
      let bestDot = -2;
      for (const s of byRing.get(ring) ?? []) {
        const dot = s.ux * bx + s.uz * bz;
        if (dot > bestDot) {
          bestDot = dot;
          best = s.poi;
        }
      }
      seq.push(best);
    }
    routes.push(seq);
  }
  return routes;
}

export interface PoiVariety {
  /** Sites of each kind, per ring. */
  perRing: Map<number, Map<string, number>>;
  /** Per ring: the largest share one kind has. */
  topShare: Map<number, number>;
  /** Bearings along which a route met the same kind in two rings in a row. */
  repeatedRoutes: number;
}

/** How varied a world's points of interest are (see `POI_VARIETY`). */
export function poiVariety(world: WorldData): PoiVariety {
  const perRing = new Map<number, Map<string, number>>();
  for (const p of world.pois) {
    if (p.trailside) continue; // finds beside a trail are no ring's sites (#442)
    const m = perRing.get(p.ring) ?? new Map<string, number>();
    m.set(p.poi, (m.get(p.poi) ?? 0) + 1);
    perRing.set(p.ring, m);
  }
  const topShare = new Map<number, number>();
  for (const [ring, m] of perRing) {
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    topShare.set(ring, Math.max(...m.values()) / total);
  }
  let repeatedRoutes = 0;
  for (const seq of poiRoutes(world)) {
    if (seq.some((k, i) => i > 0 && seq[i - 1] === k)) repeatedRoutes++;
  }
  return { perRing, topShare, repeatedRoutes };
}

function fnv(h: number, word: number): number {
  for (let s = 0; s < 32; s += 8) {
    h ^= (word >>> s) & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return h;
}

/**
 * A fingerprint of everything placed on the terrain: trails, landmarks, points of interest
 * (with their parts and hooks), trees, ground cover and blockers. With `worldFingerprint`, two
 * worlds that match both are the same world.
 */
export function sceneryFingerprint(world: WorldData): string {
  let h = 0x811c9dc5;
  const f64 = new Float64Array(1);
  const u32 = new Uint32Array(f64.buffer);
  const num = (v: number) => {
    f64[0] = v;
    h = fnv(h, u32[0] as number);
    h = fnv(h, u32[1] as number);
  };
  const str = (s: string) => {
    for (let i = 0; i < s.length; i++) h = fnv(h, s.charCodeAt(i));
    h = fnv(h, 0);
  };
  const arr = (a: ArrayLike<number>) => {
    num(a.length);
    for (let i = 0; i < a.length; i++) num(a[i] as number);
  };
  for (const t of world.trails) {
    num(t.halfWidth);
    for (const p of t.points) {
      num(p.x);
      num(p.z);
    }
  }
  for (const l of world.landmarks) {
    str(l.landmark);
    for (const v of [l.ring, l.x, l.y, l.z, l.yaw, l.radius]) num(v);
  }
  for (const p of world.pois) {
    str(p.poi);
    str(p.variant);
    for (const v of [p.ring, p.x, p.y, p.z, p.yaw, p.radius]) num(v);
    for (const part of p.parts) {
      str(part.part);
      for (const v of [part.x, part.y, part.z, part.yaw, part.loot]) num(v);
    }
    for (const k of p.hooks) {
      str(k.tag);
      for (const v of [k.x, k.y, k.z]) num(v);
    }
  }
  const t = world.trees;
  t.species.forEach(str);
  for (const a of [t.speciesIndex, t.x, t.y, t.z, t.yaw, t.height, t.radius]) arr(a);
  const c = world.cover;
  c.kinds.forEach(str);
  for (const a of [c.kind, c.x, c.y, c.z, c.yaw, c.size]) arr(a);
  for (const b of world.blockers) for (const v of [b.x, b.y, b.z, b.radius, b.height]) num(v);
  return (h >>> 0).toString(16).padStart(8, '0');
}
