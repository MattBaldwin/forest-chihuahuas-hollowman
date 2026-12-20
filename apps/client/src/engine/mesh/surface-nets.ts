/**
 * Surface nets: turn a signed distance field into one closed, continuous triangle mesh (#137).
 * The grid is rectilinear (each axis has its own sample positions), so detail can be spent where
 * the camera looks closest (the face, the chest) without raising the triangle count everywhere.
 * Each vertex is placed at the mean of its cell's edge crossings and then pulled onto the surface
 * along the field's gradient. Pure and deterministic.
 */

export interface SurfaceMesh {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

export interface NetsField {
  at(x: number, y: number, z: number): number;
  normal(x: number, y: number, z: number): readonly [number, number, number];
}

/**
 * Sample positions from `min` to `max` with spacing `base`, refined to `fine` inside each of
 * `zones` (`[from, to]` ranges).
 */
export function axisSamples(
  min: number,
  max: number,
  base: number,
  fine: number,
  zones: readonly (readonly [number, number])[] = [],
): number[] {
  const out = [min];
  let v = min;
  while (v < max) {
    const inZone = zones.some(([a, b]) => v + fine > a && v < b);
    v += inZone ? fine : base;
    out.push(v);
  }
  return out;
}

export function surfaceNets(
  field: NetsField,
  xs: readonly number[],
  ys: readonly number[],
  zs: readonly number[],
): SurfaceMesh {
  const nx = xs.length;
  const ny = ys.length;
  const nz = zs.length;
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  const values = new Float32Array(nx * ny * nz);
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) values[idx(x, y, z)] = field.at(xs[x]!, ys[y]!, zs[z]!);

  // One vertex per cell that the surface crosses.
  const cellVertex = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cidx = (x: number, y: number, z: number) => x + (nx - 1) * (y + (ny - 1) * z);
  const pos: number[] = [];
  const corner = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 1],
  ] as const;
  const edges = [
    [0, 1],
    [2, 3],
    [4, 5],
    [6, 7],
    [0, 2],
    [1, 3],
    [4, 6],
    [5, 7],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ] as const;
  const v = new Float64Array(8);
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = corner[c]!;
          v[c] = values[idx(x + dx, y + dy, z + dz)]!;
          if (v[c]! < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (const [a, b] of edges) {
          const va = v[a]!;
          const vb = v[b]!;
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          const [ax, ay, az] = corner[a]!;
          const [bx, by, bz] = corner[b]!;
          const px = (x0: number, x1: number) => x0 + (x1 - x0) * t;
          sx += px(xs[x + ax]!, xs[x + bx]!);
          sy += px(ys[y + ay]!, ys[y + by]!);
          sz += px(zs[z + az]!, zs[z + bz]!);
          n++;
        }
        let px = sx / n;
        let py = sy / n;
        let pz = sz / n;
        // Pull the vertex onto the surface, but never out of its cell.
        for (let i = 0; i < 2; i++) {
          const d = field.at(px, py, pz);
          const [gx, gy, gz] = field.normal(px, py, pz);
          px = clamp(px - gx * d, xs[x]!, xs[x + 1]!);
          py = clamp(py - gy * d, ys[y]!, ys[y + 1]!);
          pz = clamp(pz - gz * d, zs[z]!, zs[z + 1]!);
        }
        cellVertex[cidx(x, y, z)] = pos.length / 3;
        pos.push(px, py, pz);
      }

  // One quad per grid edge with a sign change, joining the four cells around it.
  const tris: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // Split along the shorter diagonal.
    const dist = (i: number, j: number) =>
      (pos[i * 3]! - pos[j * 3]!) ** 2 +
      (pos[i * 3 + 1]! - pos[j * 3 + 1]!) ** 2 +
      (pos[i * 3 + 2]! - pos[j * 3 + 2]!) ** 2;
    const t = dist(a, c) < dist(b, d) ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
    if (flip) tris.push(t[0]!, t[2]!, t[1]!, t[3]!, t[5]!, t[4]!);
    else tris.push(...t);
  };
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        const a = values[idx(x, y, z)]! < 0;
        if (a === values[idx(x + 1, y, z)]! < 0) continue;
        quad(
          cellVertex[cidx(x, y - 1, z - 1)]!,
          cellVertex[cidx(x, y, z - 1)]!,
          cellVertex[cidx(x, y, z)]!,
          cellVertex[cidx(x, y - 1, z)]!,
          !a,
        );
      }
  for (let z = 1; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const a = values[idx(x, y, z)]! < 0;
        if (a === values[idx(x, y + 1, z)]! < 0) continue;
        quad(
          cellVertex[cidx(x - 1, y, z - 1)]!,
          cellVertex[cidx(x - 1, y, z)]!,
          cellVertex[cidx(x, y, z)]!,
          cellVertex[cidx(x, y, z - 1)]!,
          !a,
        );
      }
  for (let z = 0; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const a = values[idx(x, y, z)]! < 0;
        if (a === values[idx(x, y, z + 1)]! < 0) continue;
        quad(
          cellVertex[cidx(x - 1, y - 1, z)]!,
          cellVertex[cidx(x, y - 1, z)]!,
          cellVertex[cidx(x, y, z)]!,
          cellVertex[cidx(x - 1, y, z)]!,
          !a,
        );
      }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(tris) };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function pieceRoots(indices: ArrayLike<number>, vertexCount: number) {
  const parent = Int32Array.from({ length: vertexCount }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const used = new Uint8Array(vertexCount);
  for (let t = 0; t < indices.length; t += 3) {
    const a = find(indices[t]!);
    used[indices[t]!] = used[indices[t + 1]!] = used[indices[t + 2]!] = 1;
    parent[find(indices[t + 1]!)] = a;
    parent[find(indices[t + 2]!)] = a;
  }
  return { find, used };
}

/** Number of connected pieces in a triangle mesh (shared vertex indices). */
export function connectedPieces(indices: ArrayLike<number>, vertexCount: number): number {
  const { find, used } = pieceRoots(indices, vertexCount);
  const roots = new Set<number>();
  for (let i = 0; i < vertexCount; i++) if (used[i]) roots.add(find(i));
  return roots.size;
}

/**
 * Keep only the piece with the most triangles. Drops the odd sliver that thin features (a
 * splinter's tip) leave behind after simplification. Unreferenced vertices are compacted away.
 */
export function keepLargestPiece(mesh: SurfaceMesh): SurfaceMesh {
  const n = mesh.positions.length / 3;
  const { find } = pieceRoots(mesh.indices, n);
  const count = new Map<number, number>();
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const r = find(mesh.indices[t]!);
    count.set(r, (count.get(r) ?? 0) + 1);
  }
  let best = -1;
  let most = -1;
  for (const [r, c] of count) if (c > most || (c === most && r < best)) [best, most] = [r, c];
  const remap = new Int32Array(n).fill(-1);
  const positions: number[] = [];
  const indices: number[] = [];
  for (let t = 0; t < mesh.indices.length; t += 3) {
    if (find(mesh.indices[t]!) !== best) continue;
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[t + k]!;
      if (remap[v] === -1) {
        remap[v] = positions.length / 3;
        positions.push(
          mesh.positions[v * 3]!,
          mesh.positions[v * 3 + 1]!,
          mesh.positions[v * 3 + 2]!,
        );
      }
      indices.push(remap[v]!);
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}
