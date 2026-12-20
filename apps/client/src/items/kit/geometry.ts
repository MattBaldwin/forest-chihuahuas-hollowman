import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/*
 * Geometry builders for procedural item models (#194). Every item that has no photoscan is built
 * from these, so each model is a few lines of shape data rather than its own mesh code.
 */

export interface SweepOptions {
  /** Centre line, for t in [0, 1]. */
  path: (t: number) => Vector3;
  /**
   * Distance of the surface from the centre line at t, around angle `a` (radians). Return 0 at
   * t = 0 and t = 1 to close the ends.
   */
  radius: (t: number, a: number) => number;
  /** Rings along the path. */
  lengthSegments: number;
  /** Vertices around each ring. */
  radialSegments: number;
  /** Texture repeats around the ring (u). */
  uRepeat?: number;
  /** Metres of path per texture repeat (v). */
  vScale?: number;
  /** Twist of the ring's start angle along the path, in radians over the whole path. */
  twist?: number;
}

/**
 * A tube of varying radius along a path: shafts, handles, bones, cells, nuts, cords. The rings
 * follow the path by parallel transport, so a bent path does not twist the surface.
 */
export function sweep(options: SweepOptions): BufferGeometry {
  const { path, radius, lengthSegments: n, radialSegments: m } = options;
  const uRepeat = options.uRepeat ?? 1;
  const vScale = options.vScale ?? 1;
  const twist = options.twist ?? 0;
  const centres: Vector3[] = [];
  for (let i = 0; i <= n; i++) centres.push(path(i / n));
  const tangents = centres.map((_, i) => {
    const a = centres[Math.max(0, i - 1)] as Vector3;
    const b = centres[Math.min(n, i + 1)] as Vector3;
    return b.clone().sub(a).normalize();
  });
  // Parallel transport: start with any normal perpendicular to the first tangent.
  const t0 = tangents[0] as Vector3;
  const seedAxis = Math.abs(t0.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  let normal = new Vector3().crossVectors(t0, seedAxis).normalize();
  const normals: Vector3[] = [];
  const binormals: Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = tangents[i] as Vector3;
    normal = normal
      .clone()
      .sub(t.clone().multiplyScalar(normal.dot(t)))
      .normalize();
    normals.push(normal);
    binormals.push(new Vector3().crossVectors(t, normal).normalize());
  }

  const positions = new Float32Array((n + 1) * (m + 1) * 3);
  const uvs = new Float32Array((n + 1) * (m + 1) * 2);
  let length = 0;
  for (let i = 0; i <= n; i++) {
    if (i > 0) length += (centres[i] as Vector3).distanceTo(centres[i - 1] as Vector3);
    const t = i / n;
    for (let j = 0; j <= m; j++) {
      const a = (j / m) * Math.PI * 2 + twist * t;
      const r = radius(t, a);
      const k = i * (m + 1) + j;
      const c = centres[i] as Vector3;
      const nn = normals[i] as Vector3;
      const bb = binormals[i] as Vector3;
      positions[k * 3] = c.x + (nn.x * Math.cos(a) + bb.x * Math.sin(a)) * r;
      positions[k * 3 + 1] = c.y + (nn.y * Math.cos(a) + bb.y * Math.sin(a)) * r;
      positions[k * 3 + 2] = c.z + (nn.z * Math.cos(a) + bb.z * Math.sin(a)) * r;
      uvs[k * 2] = (j / m) * uRepeat;
      uvs[k * 2 + 1] = length / vScale;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * (m + 1) + j;
      const b = a + m + 1;
      // Counter-clockwise seen from outside: around the ring, then along the path.
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  smoothNormals(geometry);
  return geometry;
}

/**
 * Vertex normals averaged across vertices that share a position, so a tube's seam and closed
 * ends shade smoothly. Faces are weighted by area.
 */
export function smoothNormals(geometry: BufferGeometry, precision = 1e-6): void {
  geometry.computeVertexNormals();
  const pos = geometry.getAttribute('position');
  const nor = geometry.getAttribute('normal');
  const groups = new Map<string, number[]>();
  const q = (v: number) => Math.round(v / precision);
  for (let i = 0; i < pos.count; i++) {
    const key = `${q(pos.getX(i))},${q(pos.getY(i))},${q(pos.getZ(i))}`;
    const list = groups.get(key);
    if (list) list.push(i);
    else groups.set(key, [i]);
  }
  const sum = new Vector3();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    sum.set(0, 0, 0);
    for (const i of list) sum.add(new Vector3(nor.getX(i), nor.getY(i), nor.getZ(i)));
    if (sum.lengthSq() === 0) continue;
    sum.normalize();
    for (const i of list) nor.setXYZ(i, sum.x, sum.y, sum.z);
  }
  nor.needsUpdate = true;
}

/** Move every vertex along its normal by `offset(position, normal)` metres, then re-shade. */
export function displace(
  geometry: BufferGeometry,
  offset: (p: Vector3, n: Vector3) => number,
): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const nor = geometry.getAttribute('normal');
  const p = new Vector3();
  const n = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    n.set(nor.getX(i), nor.getY(i), nor.getZ(i));
    const d = offset(p, n);
    pos.setXYZ(i, p.x + n.x * d, p.y + n.y * d, p.z + n.z * d);
  }
  pos.needsUpdate = true;
  smoothNormals(geometry);
  return geometry;
}

/** Move every vertex to `map(position)`, then re-shade. */
export function deform(geometry: BufferGeometry, map: (p: Vector3) => Vector3): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const p = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    const q = map(p.set(pos.getX(i), pos.getY(i), pos.getZ(i)));
    pos.setXYZ(i, q.x, q.y, q.z);
  }
  pos.needsUpdate = true;
  smoothNormals(geometry);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** A per-vertex colour from `color(position)` (linear RGB, multiplied with the material). */
export function paint(
  geometry: BufferGeometry,
  color: (p: Vector3) => readonly [number, number, number],
): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const p = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    const c = color(p.set(pos.getX(i), pos.getY(i), pos.getZ(i)));
    colors.set(c, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/**
 * A rounded profile for closed sweeps: radius `r` along the middle, easing to 0 over `cap` of
 * the length at each end on a quarter circle (a capsule's ends, or a flatter end for cap < r).
 */
export function roundedProfile(t: number, length: number, r: number, cap: number): number {
  const d = Math.min(t, 1 - t) * length;
  if (d >= cap) return r;
  const x = 1 - d / cap;
  return r * Math.sqrt(Math.max(0, 1 - x * x));
}

/** A straight path from `a` to `b`. */
export function line(a: Vector3, b: Vector3): (t: number) => Vector3 {
  return (t) => a.clone().lerp(b, t);
}

/**
 * Laplacian smoothing: each vertex moves `amount` of the way toward the mean of its neighbours,
 * `iterations` times. Vertices that share a position (UV seams) move together, so seams stay
 * closed. Wears a scanned rock down into a river stone.
 */
export function relax(
  geometry: BufferGeometry,
  iterations: number,
  amount: number,
): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!index) throw new Error('relax needs an indexed geometry');
  const key = (i: number) =>
    `${Math.round(pos.getX(i) * 1e6)},${Math.round(pos.getY(i) * 1e6)},${Math.round(pos.getZ(i) * 1e6)}`;
  const ids = new Map<string, number>();
  const welded = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    let id = ids.get(k);
    if (id === undefined) {
      id = ids.size;
      ids.set(k, id);
    }
    welded[i] = id;
  }
  const n = ids.size;
  const neighbours: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let f = 0; f < index.count; f += 3) {
    const a = welded[index.getX(f)] as number;
    const b = welded[index.getX(f + 1)] as number;
    const c = welded[index.getX(f + 2)] as number;
    (neighbours[a] as Set<number>).add(b).add(c);
    (neighbours[b] as Set<number>).add(a).add(c);
    (neighbours[c] as Set<number>).add(a).add(b);
  }
  let p = new Float32Array(n * 3);
  for (let i = 0; i < pos.count; i++)
    p.set([pos.getX(i), pos.getY(i), pos.getZ(i)], welded[i]! * 3);
  for (let it = 0; it < iterations; it++) {
    const next = new Float32Array(p);
    for (let v = 0; v < n; v++) {
      const ns = neighbours[v] as Set<number>;
      if (ns.size === 0) continue;
      let x = 0;
      let y = 0;
      let z = 0;
      for (const u of ns) {
        x += p[u * 3] as number;
        y += p[u * 3 + 1] as number;
        z += p[u * 3 + 2] as number;
      }
      const k = 1 / ns.size;
      next[v * 3] = (p[v * 3] as number) + (x * k - (p[v * 3] as number)) * amount;
      next[v * 3 + 1] = (p[v * 3 + 1] as number) + (y * k - (p[v * 3 + 1] as number)) * amount;
      next[v * 3 + 2] = (p[v * 3 + 2] as number) + (z * k - (p[v * 3 + 2] as number)) * amount;
    }
    p = next;
  }
  for (let i = 0; i < pos.count; i++) {
    const w = welded[i]! * 3;
    pos.setXYZ(i, p[w] as number, p[w + 1] as number, p[w + 2] as number);
  }
  pos.needsUpdate = true;
  smoothNormals(geometry);
  return geometry;
}

export interface PrismFace {
  /** Material index (geometry group) for this side of the contour. */
  material: number;
  /** Corner points of this side in the cross-section plane (x, y), in order. */
  points: readonly (readonly [number, number])[];
}

/**
 * A solid extruded along z from a closed cross-section made of sides (the bark arc and the split
 * faces of a piece of firewood), `rings` + 1 rows deep. Each side is its own geometry group with
 * its own UVs (u along the side, v along the length, both in metres / `uvScale`) and hard edges
 * where sides meet. The two ends are group `endMaterial`, UV-mapped in the cross-section plane
 * (centred, over `endSize` metres). `shape(x, y, z, side)` offsets each vertex for a rough,
 * natural surface.
 */
export function prism(options: {
  sides: readonly PrismFace[];
  length: number;
  rings: number;
  endMaterial: number;
  endSize: number;
  uvScale: number;
  shape?: (x: number, y: number, z: number, side: number) => readonly [number, number, number];
}): BufferGeometry {
  const { sides, length, rings, uvScale } = options;
  const shape = options.shape ?? ((x, y, z) => [x, y, z] as const);
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const geometry = new BufferGeometry();
  let start = 0;
  // Sides.
  for (const [s, side] of sides.entries()) {
    const base = positions.length / 3;
    let along = 0;
    const pts = side.points;
    for (let k = 0; k < pts.length; k++) {
      if (k > 0) {
        const a = pts[k - 1] as readonly [number, number];
        const b = pts[k] as readonly [number, number];
        along += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      const [x, y] = pts[k] as readonly [number, number];
      for (let i = 0; i <= rings; i++) {
        const z = (i / rings - 0.5) * length;
        positions.push(...shape(x, y, z, s));
        uvs.push(along / uvScale, (z + length / 2) / uvScale);
      }
    }
    const cols = rings + 1;
    for (let k = 0; k < pts.length - 1; k++) {
      for (let i = 0; i < rings; i++) {
        const a = base + k * cols + i;
        const b = a + cols;
        // The contour runs counter-clockwise: along it, then along z, faces outward.
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const count = (pts.length - 1) * rings * 6;
    geometry.addGroup(start, count, side.material);
    start += count;
  }
  // Ends: a fan from the centroid of the cross-section, at each end.
  const outline = sides.flatMap((side, s) =>
    side.points.slice(0, -1).map((p) => [p[0], p[1], s] as const),
  );
  const cx = outline.reduce((t, p) => t + p[0], 0) / outline.length;
  const cy = outline.reduce((t, p) => t + p[1], 0) / outline.length;
  for (const end of [-1, 1]) {
    const z = (end * length) / 2;
    const base = positions.length / 3;
    positions.push(...shape(cx, cy, z, -1));
    uvs.push(0.5 + cx / options.endSize, 0.5 + cy / options.endSize);
    for (const [x, y, s] of outline) {
      positions.push(...shape(x, y, z, s));
      uvs.push(0.5 + x / options.endSize, 0.5 + y / options.endSize);
    }
    const m = outline.length;
    for (let k = 0; k < m; k++) {
      const a = base + 1 + k;
      const b = base + 1 + ((k + 1) % m);
      if (end > 0) index.push(base, a, b);
      else index.push(base, b, a);
    }
    geometry.addGroup(start, m * 3, options.endMaterial);
    start += m * 3;
  }
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
