import type { Rng } from '@fch/shared';
import type { BaseTerrain } from './base-terrain';
import { DET_TAU, clamp01, detCos, detSin, len2, mix } from './det-math';
import { BOUNDARY_WOBBLE, CAMP_CLEARING_RADIUS } from './layout';
import { createNoise } from './noise';
import {
  FEATURE_TYPES,
  type FeatureType,
  type FeatureVertex,
  type TerrainFeature,
  type WaterSection,
  type ZoneSpec,
} from './types';

/** Spacing between centre-line vertices, in metres. */
export const VERTEX_SPACING = 8;
/** Every feature covers at least this half-width, so no route can slip between raster cells. */
export const MIN_HALF_WIDTH = 5;
/** Water surface sits this far below the surrounding ground. */
const FREEBOARD = 0.6;
/** A watercourse wider than this (channel half-width) is a river. */
export const RIVER_HALF_WIDTH = 4;
/** Water deeper than this cannot be waded (content keeps shallow depths below it). */
export const DEEP_WATER_DEPTH = 0.9;
/** A gully deeper than this is a ravine. */
export const RAVINE_DEPTH = 4;
/** For ring 1, "reaching the ring" means reaching this fraction of its outer radius. */
export const RING1_ROUTE_FRACTION = 0.6;
/** Flow speeds in m/s (agent's choice): shallow riffles run faster than deep pools. */
const SHALLOW_FLOW = 1.3;
const DEEP_FLOW = 0.5;
/** Scattered features of one type keep at least this far apart (anti-repetition). */
const SAME_TYPE_SPACING = 70;
const ANY_SPACING = 25;

/** Where a ring's two belts run. */
export interface BeltPlan {
  ring: number;
  waterRadius: number;
  roughRadius: number;
  /** How far the belts meander from their mean radius. */
  amplitude: number;
  /** Belt features never spread wider than this, so they stay inside their span. */
  maxHalfWidth: number;
}

/**
 * Plan both belts of every ring. Each ring gets a closed watercourse loop and a closed loop of
 * rough ground (gullies, ridges, outcrops, bogs, deadfall) around the camp, so every route
 * outwards crosses water and at least one other feature type: natural chokepoints where
 * players choose where to cross. Ring 1's belts lie inside the part of the ring a route must
 * reach (see `RING1_ROUTE_FRACTION`).
 */
export function planBelts(zones: readonly ZoneSpec[], rng: Rng): BeltPlan[] {
  return zones.map((zone) => {
    const a = Math.max(zone.innerRadius, CAMP_CLEARING_RADIUS + 24) + 6;
    const b =
      (zone.ring === 1
        ? zone.outerRadius * RING1_ROUTE_FRACTION
        : zone.outerRadius - BOUNDARY_WOBBLE) - 6;
    const span = b - a;
    if (span < 40) throw new RangeError(`Zone ${zone.id} is too narrow for its terrain belts`);
    const waterFirst = zone.ring === 1 || rng.next() < 0.5;
    const p1 = a + span * 0.22;
    const p2 = a + span * 0.7;
    return {
      ring: zone.ring,
      waterRadius: waterFirst ? p1 : p2,
      roughRadius: waterFirst ? p2 : p1,
      amplitude: Math.min(14, span * 0.06),
      maxHalfWidth: span * 0.14,
    };
  });
}

interface Ctx {
  seed: string;
  base: BaseTerrain;
  radius: number;
  features: TerrainFeature[];
}

function vertex(x: number, z: number, halfWidth: number, core: number): FeatureVertex {
  const hw = halfWidth < MIN_HALF_WIDTH ? MIN_HALF_WIDTH : halfWidth;
  return { x, z, halfWidth: hw, core: core > hw - 0.5 ? hw - 0.5 : core, magnitude: 0, level: 0 };
}

/** A meandering closed loop of (x, z) around the camp at mean radius `r`. */
function loop(seed: string, key: string, r: number, amp: number): { x: number; z: number }[] {
  const noise = createNoise(`${seed}/${key}`);
  const n = Math.max(24, Math.ceil((DET_TAU * r) / VERTEX_SPACING));
  const k = r / 110;
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const th = (i * DET_TAU) / n;
    const c = detCos(th);
    const s = detSin(th);
    const rr = r + amp * noise.fbm(c * k + 3.7, s * k - 1.3, 3);
    out.push({ x: rr * c, z: rr * s });
  }
  return out;
}

/** 0..1 noise along a polyline, for smooth variation of widths and heights. */
function along(seed: string, key: string): (x: number, z: number) => number {
  const noise = createNoise(`${seed}/${key}`);
  return (x, z) => clamp01(0.5 + 0.5 * noise.fbm(x / 60, z / 60, 2));
}

function range(rng: Rng, [min, max]: readonly [number, number]): number {
  return rng.float(min, max === min ? min + 1e-9 : max);
}

/**
 * Split vertices `0..n-1` into deep and shallow sections. There are always at least two
 * shallow (fordable) sections, and at least one deep section when `deepFraction > 0`.
 */
export function planSections(
  rng: Rng,
  n: number,
  deepFraction: number,
  closed: boolean,
): WaterSection[] {
  const sections: WaterSection[] = [];
  let i = 0;
  while (i < n) {
    const len = rng.int(3, 9);
    const to = Math.min(n - 1, i + len - 1);
    sections.push({ from: i, to, deep: rng.next() < deepFraction });
    i = to + 1;
  }
  // A closed loop's last section runs into its first: merge them if they match.
  if (closed && sections.length > 2) {
    const first = sections[0] as WaterSection;
    const last = sections[sections.length - 1] as WaterSection;
    if (first.deep === last.deep) {
      first.from = last.from;
      sections.pop();
    }
  }
  // Fords need deep water between them to be choices: with any deep water, guarantee at least
  // two separate shallow stretches and one deep one; otherwise alternate.
  if (deepFraction > 0 && sections.length >= 4) {
    const n = sections.length;
    const runs = (deep: boolean) =>
      sections.filter((s, k) => {
        if (s.deep !== deep) return false;
        if (k === 0) return !closed || sections[n - 1]?.deep !== deep;
        return sections[k - 1]?.deep !== deep;
      }).length || (closed && sections.every((s) => s.deep === deep) ? 1 : 0);
    if (runs(false) < 2 || runs(true) < 1) {
      sections.forEach((s, k) => (s.deep = k % 2 === 1));
      if (closed && n % 2 === 1) (sections[n - 1] as WaterSection).deep = true;
    }
  }
  return sections;
}

function sectionVertices(s: WaterSection, n: number): number[] {
  const out: number[] = [];
  for (let i = s.from; ; i = (i + 1) % n) {
    out.push(i);
    if (i === s.to) break;
  }
  return out;
}

/** A watercourse's shallow and deep stretches, from its vertex depths. */
export function waterSections(
  feature: TerrainFeature,
  deepThreshold = DEEP_WATER_DEPTH,
): WaterSection[] {
  const pts = feature.points;
  const out: WaterSection[] = [];
  pts.forEach((p, i) => {
    const deep = p.magnitude > deepThreshold;
    const last = out[out.length - 1];
    if (last && last.deep === deep) last.to = i;
    else out.push({ from: i, to: i, deep });
  });
  if (feature.closed && out.length > 1) {
    const first = out[0] as WaterSection;
    const last = out[out.length - 1] as WaterSection;
    if (first.deep === last.deep) {
      first.from = last.from;
      out.pop();
    }
  }
  return out;
}

/** Depths, channel widths and flow speeds for a watercourse's vertices. */
function shapeWater(
  ctx: Ctx,
  rng: Rng,
  zone: ZoneSpec,
  points: FeatureVertex[],
  closed: boolean,
  widthScale: number,
  maxHalfWidth: number,
): boolean[] {
  const w = zone.terrain.water;
  const vary = along(ctx.seed, `water-width/${ctx.features.length}`);
  for (const p of points) {
    const core = mix(w.channelHalfWidth[0], w.channelHalfWidth[1], vary(p.x, p.z)) * widthScale;
    const hw = Math.min(maxHalfWidth, Math.max(MIN_HALF_WIDTH, core + 3));
    p.halfWidth = hw;
    p.core = Math.min(core, hw - 0.5);
  }
  const deepAt = new Array<boolean>(points.length).fill(false);
  for (const s of planSections(rng, points.length, w.deepFraction, closed)) {
    const depth = s.deep ? range(rng, w.deepDepth) : range(rng, w.shallowDepth);
    for (const i of sectionVertices(s, points.length)) {
      (points[i] as FeatureVertex).magnitude = depth;
      deepAt[i] = s.deep;
    }
  }
  return deepAt;
}

function waterBelt(ctx: Ctx, rng: Rng, zone: ZoneSpec, plan: BeltPlan): void {
  const pts = loop(ctx.seed, `belt/water/${zone.ring}`, plan.waterRadius, plan.amplitude).map((p) =>
    vertex(p.x, p.z, MIN_HALF_WIDTH, 1),
  );
  const n = pts.length;
  const deepAt = shapeWater(ctx, rng, zone, pts, true, 1, plan.maxHalfWidth);
  // Water runs downhill from the highest point of the loop both ways round to a sink.
  const ground = pts.map((p) => ctx.base.height(p.x, p.z) - FREEBOARD);
  let source = 0;
  ground.forEach((g, i) => {
    if (g > (ground[source] as number)) source = i;
  });
  let sink = (source + Math.floor(n / 2)) % n;
  for (let k = Math.ceil(n / 4); k <= n - Math.ceil(n / 4); k++) {
    const i = (source + k) % n;
    if ((ground[i] as number) < (ground[sink] as number)) sink = i;
  }
  const fwdLen = (sink - source + n) % n;
  const level = ground.slice();
  const flow = new Array<number>(n).fill(0);
  const DROP = 0.02;
  // Forward: source → sink with increasing index. Segment i (i → i+1) flows positive.
  for (let k = 1; k <= fwdLen; k++) {
    const i = (source + k) % n;
    const prev = (source + k - 1) % n;
    level[i] = Math.min(level[i] as number, (level[prev] as number) - DROP);
    flow[prev] = deepAt[prev] ? DEEP_FLOW : SHALLOW_FLOW;
  }
  const sinkForward = level[sink] as number;
  level[sink] = ground[sink] as number;
  // Backward: source → sink with decreasing index. Segment i (i → i+1) flows negative.
  for (let k = 1; k <= n - fwdLen; k++) {
    const i = (source - k + n) % n;
    const next = (source - k + 1 + n) % n;
    level[i] = Math.min(level[i] as number, (level[next] as number) - DROP);
    flow[i] = -(deepAt[i] ? DEEP_FLOW : SHALLOW_FLOW);
  }
  level[sink] = Math.min(level[sink] as number, sinkForward);
  pts.forEach((p, i) => (p.level = level[i] as number));
  const widest = Math.max(...pts.map((p) => p.core));
  ctx.features.push({
    id: ctx.features.length,
    type: 'STREAM',
    kind: widest > RIVER_HALF_WIDTH ? 'RIVER' : 'STREAM',
    role: 'BELT',
    ring: zone.ring,
    closed: true,
    points: pts,
    flow,
  });
  // The loop drains into a bog at its sink.
  const s = pts[sink] as FeatureVertex;
  const hw = Math.min(plan.maxHalfWidth, 10 + s.core * 2);
  const bog = vertex(s.x, s.z, hw, hw * 0.7);
  bog.magnitude = 0.4;
  bog.level = s.level;
  ctx.features.push({
    id: ctx.features.length,
    type: 'BOG',
    kind: 'BOG',
    role: 'SINK',
    ring: zone.ring,
    closed: false,
    points: [bog],
  });
}

/** Weighted pick of a feature type from a zone's mix, avoiding `avoid` when possible. */
function pickType(
  rng: Rng,
  zone: ZoneSpec,
  exclude: readonly FeatureType[],
  avoid: readonly FeatureType[],
): FeatureType {
  const entries = FEATURE_TYPES.filter((t) => !exclude.includes(t)).map((t) => ({
    value: t,
    weight: zone.terrain.featureMix[t],
  }));
  const preferred = entries.filter((e) => !avoid.includes(e.value) && e.weight > 0);
  return rng.weighted(preferred.length ? preferred : entries);
}

/** Set a rough feature's per-vertex shape. Returns its kind. */
function shapeRough(
  ctx: Ctx,
  rng: Rng,
  zone: ZoneSpec,
  type: Exclude<FeatureType, 'STREAM'>,
  pts: FeatureVertex[],
  maxHalfWidth: number,
): TerrainFeature['kind'] {
  const t = zone.terrain;
  const vary = along(ctx.seed, `rough/${ctx.features.length}`);
  const cap = (hw: number) => Math.max(MIN_HALF_WIDTH, Math.min(maxHalfWidth, hw));
  let deepest = 0;
  const base = type === 'GULLY' ? range(rng, t.gullyDepth) : 0;
  const ridge = type === 'RIDGE' ? range(rng, t.ridgeHeight) : 0;
  const rock = type === 'OUTCROP' ? range(rng, t.outcropHeight) : 0;
  for (const p of pts) {
    const n = vary(p.x, p.z);
    switch (type) {
      case 'GULLY': {
        const depth = base * (0.7 + 0.3 * n);
        deepest = Math.max(deepest, depth);
        p.halfWidth = cap(1.5 + depth * 0.3 + depth * 1.3 + 1);
        p.core = Math.min(1.5 + depth * 0.3, p.halfWidth - 0.5);
        p.magnitude = Math.min(depth, p.halfWidth * 0.6);
        break;
      }
      case 'RIDGE': {
        // Low saddles along the crest are the passes.
        const h = ridge * (0.3 + 0.7 * n);
        p.halfWidth = cap(h * 2.2 + 4);
        p.core = 1.5;
        p.magnitude = Math.min(h, (p.halfWidth - 1.5) * 0.9);
        break;
      }
      case 'OUTCROP': {
        const h = rock * (0.5 + 0.5 * n);
        p.halfWidth = cap(6 + h * 0.8);
        p.core = p.halfWidth * 0.55;
        p.magnitude = h;
        break;
      }
      case 'BOG': {
        p.halfWidth = cap(9 + 5 * n);
        p.core = p.halfWidth * 0.75;
        p.magnitude = 0.25 + 0.25 * n;
        p.level = ctx.base.height(p.x, p.z) - 0.35;
        break;
      }
      case 'DEADFALL': {
        p.halfWidth = cap(6 + 3 * n);
        p.core = p.halfWidth - 0.5;
        break;
      }
    }
  }
  if (type === 'GULLY') return deepest > RAVINE_DEPTH ? 'RAVINE' : 'GULLY';
  return type;
}

function roughBelt(ctx: Ctx, rng: Rng, zone: ZoneSpec, plan: BeltPlan): void {
  const ring = loop(ctx.seed, `belt/rough/${zone.ring}`, plan.roughRadius, plan.amplitude);
  const n = ring.length;
  const count = Math.max(4, Math.round((n * VERTEX_SPACING) / 110));
  // Segment boundaries, jittered; each segment is at least 3 vertices.
  const starts: number[] = [];
  for (let s = 0; s < count; s++) {
    const nominal = Math.floor((s * n) / count);
    const jitter = s === 0 ? 0 : rng.int(-Math.floor(n / count / 4), Math.floor(n / count / 4));
    starts.push(nominal + jitter);
  }
  let first: FeatureType | null = null;
  let prev: FeatureType | null = null;
  for (let s = 0; s < count; s++) {
    const start = starts[s] as number;
    const end = s + 1 < count ? (starts[s + 1] as number) : n;
    const avoid = [prev, s === count - 1 ? first : null].filter(Boolean) as FeatureType[];
    const type = pickType(rng, zone, ['STREAM'], avoid) as Exclude<FeatureType, 'STREAM'>;
    first ??= type;
    prev = type;
    // Overlap one vertex either side so neighbouring segments join without gaps.
    const pts: FeatureVertex[] = [];
    for (let i = start - 1; i <= end; i++) {
      const p = ring[(i + n) % n] as { x: number; z: number };
      pts.push(vertex(p.x, p.z, MIN_HALF_WIDTH, 1));
    }
    const kind = shapeRough(ctx, rng, zone, type, pts, plan.maxHalfWidth);
    ctx.features.push({
      id: ctx.features.length,
      type,
      kind,
      role: 'BELT',
      ring: zone.ring,
      closed: false,
      points: pts,
    });
  }
}

/** A wandering polyline from (x, z). `downhill` > 0 steers it down the base terrain. */
function walk(
  ctx: Ctx,
  rng: Rng,
  x: number,
  z: number,
  steps: number,
  step: number,
  downhill: number,
): { x: number; z: number }[] {
  const th = rng.float(0, DET_TAU);
  let dx = detCos(th);
  let dz = detSin(th);
  const pts = [{ x, z }];
  for (let i = 0; i < steps; i++) {
    let nx = dx;
    let nz = dz;
    if (downhill > 0) {
      const gx = ctx.base.height(x + 4, z) - ctx.base.height(x - 4, z);
      const gz = ctx.base.height(x, z + 4) - ctx.base.height(x, z - 4);
      const gl = len2(gx, gz);
      if (gl > 0.01) {
        nx -= (gx / gl) * downhill;
        nz -= (gz / gl) * downhill;
      }
    }
    // Meander: nudge sideways.
    const side = rng.float(-0.35, 0.35);
    nx += -dz * side;
    nz += dx * side;
    const l = len2(nx, nz) || 1;
    dx = nx / l;
    dz = nz / l;
    x += dx * step;
    z += dz * step;
    const r = len2(x, z);
    if (r < CAMP_CLEARING_RADIUS + 15 || r > ctx.radius - 8) break;
    pts.push({ x, z });
  }
  return pts;
}

function scatterStream(ctx: Ctx, rng: Rng, zone: ZoneSpec, x: number, z: number): void {
  const path = walk(ctx, rng, x, z, rng.int(12, 28), VERTEX_SPACING, 0.6);
  if (path.length < 2) path.push({ x: x + VERTEX_SPACING, z });
  const pts = path.map((p) => vertex(p.x, p.z, MIN_HALF_WIDTH, 1));
  const deepAt = shapeWater(ctx, rng, zone, pts, false, 0.65, 40);
  let level = Infinity;
  const flow: number[] = [];
  pts.forEach((p, i) => {
    level = Math.min(level - 0.02, ctx.base.height(p.x, p.z) - FREEBOARD);
    p.level = level;
    if (i < pts.length - 1) flow.push(deepAt[i] ? DEEP_FLOW : SHALLOW_FLOW);
  });
  const widest = Math.max(...pts.map((p) => p.core));
  ctx.features.push({
    id: ctx.features.length,
    type: 'STREAM',
    kind: widest > RIVER_HALF_WIDTH ? 'RIVER' : 'STREAM',
    role: 'SCATTER',
    ring: zone.ring,
    closed: false,
    points: pts,
    flow,
  });
}

function scatterRough(
  ctx: Ctx,
  rng: Rng,
  zone: ZoneSpec,
  type: Exclude<FeatureType, 'STREAM'>,
  x: number,
  z: number,
): void {
  let path: { x: number; z: number }[];
  switch (type) {
    case 'GULLY':
      path = walk(ctx, rng, x, z, rng.int(8, 22), VERTEX_SPACING, 0.3);
      break;
    case 'RIDGE':
      path = walk(ctx, rng, x, z, rng.int(10, 25), VERTEX_SPACING, 0);
      break;
    case 'DEADFALL':
      path = walk(ctx, rng, x, z, rng.int(3, 7), VERTEX_SPACING, 0);
      break;
    case 'OUTCROP':
      path = walk(ctx, rng, x, z, rng.int(0, 2), 6, 0);
      break;
    case 'BOG':
      path = walk(ctx, rng, x, z, rng.int(0, 2), VERTEX_SPACING, 0);
      break;
  }
  const pts = path.map((p) => vertex(p.x, p.z, MIN_HALF_WIDTH, 1));
  const kind = shapeRough(ctx, rng, zone, type, pts, 40);
  if (type === 'BOG') {
    // A bog pools at one level: its lowest ground.
    const level = Math.min(...pts.map((p) => p.level));
    for (const p of pts) p.level = level;
  }
  ctx.features.push({
    id: ctx.features.length,
    type,
    kind,
    role: 'SCATTER',
    ring: zone.ring,
    closed: false,
    points: pts,
  });
}

function scatter(ctx: Ctx, rng: Rng, zone: ZoneSpec): void {
  const inner = Math.max(zone.innerRadius, CAMP_CLEARING_RADIUS + 20);
  const outer = zone.outerRadius - 10;
  const areaKm2 = (Math.PI * (outer * outer - inner * inner)) / 1e6;
  const count = Math.max(FEATURE_TYPES.length, Math.round(zone.terrain.featureDensity * areaKm2));
  // One of every type first (every ring has every feature), then the zone's mix.
  const types: FeatureType[] = rng.shuffle(FEATURE_TYPES);
  while (types.length < count) types.push(pickType(rng, zone, [], []));
  const placed: { type: FeatureType; x: number; z: number }[] = [];
  for (const type of types) {
    let x = 0;
    let z = 0;
    for (let attempt = 0; attempt < 40; attempt++) {
      const r = Math.sqrt(rng.float(inner * inner, outer * outer));
      const th = rng.float(0, DET_TAU);
      x = r * detCos(th);
      z = r * detSin(th);
      const ok = placed.every((p) => {
        const d = len2(p.x - x, p.z - z);
        return d >= ANY_SPACING && (p.type !== type || d >= SAME_TYPE_SPACING);
      });
      if (ok) break;
    }
    placed.push({ type, x, z });
    if (type === 'STREAM') scatterStream(ctx, rng, zone, x, z);
    else scatterRough(ctx, rng, zone, type, x, z);
  }
}

/** Every terrain feature of the world: both belts of each ring, then its scattered features. */
export function generateFeatures(
  seed: string,
  zones: readonly ZoneSpec[],
  plans: readonly BeltPlan[],
  base: BaseTerrain,
  rng: Rng,
): TerrainFeature[] {
  const ctx: Ctx = { seed, base, radius: base.radius, features: [] };
  zones.forEach((zone, i) => {
    const plan = plans[i] as BeltPlan;
    const r = rng.fork(`ring-${zone.ring}`);
    waterBelt(ctx, r.fork('water'), zone, plan);
    roughBelt(ctx, r.fork('rough'), zone, plan);
    scatter(ctx, r.fork('scatter'), zone);
  });
  return ctx.features;
}
