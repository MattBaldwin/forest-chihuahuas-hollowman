/**
 * Quadric edge-collapse simplification (Garland and Heckbert) for generated meshes (#137):
 * brings a dense surface-nets mesh down to an asset budget while keeping its shape. Collapses
 * that would flip a triangle or make the surface non-manifold are refused, so a closed surface
 * stays closed and in one piece. Pure and deterministic (ties break on vertex index).
 */
import type { SurfaceMesh } from './surface-nets';

class Heap {
  private cost: number[] = [];
  private data: number[][] = [];
  get size(): number {
    return this.cost.length;
  }
  push(c: number, item: number[]): void {
    this.cost.push(c);
    this.data.push(item);
    let i = this.cost.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.less(p, i)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): [number, number[]] {
    const c = this.cost[0]!;
    const d = this.data[0]!;
    const lc = this.cost.pop()!;
    const ld = this.data.pop()!;
    if (this.cost.length) {
      this.cost[0] = lc;
      this.data[0] = ld;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.cost.length && this.less(l, m)) m = l;
        if (r < this.cost.length && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return [c, d];
  }
  private less(a: number, b: number): boolean {
    const ca = this.cost[a]!;
    const cb = this.cost[b]!;
    if (ca !== cb) return ca < cb;
    const da = this.data[a]!;
    const db = this.data[b]!;
    return da[0]! !== db[0]! ? da[0]! < db[0]! : da[1]! < db[1]!;
  }
  private swap(a: number, b: number): void {
    [this.cost[a], this.cost[b]] = [this.cost[b]!, this.cost[a]!];
    [this.data[a], this.data[b]] = [this.data[b]!, this.data[a]!];
  }
}

/** Simplify `mesh` to at most `targetTriangles` triangles. */
export function simplify(mesh: SurfaceMesh, targetTriangles: number): SurfaceMesh {
  const n = mesh.positions.length / 3;
  const P = Float64Array.from(mesh.positions);
  const F = Int32Array.from(mesh.indices);
  const m = F.length / 3;
  const faceAlive = new Uint8Array(m).fill(1);
  const vertAlive = new Uint8Array(n).fill(1);
  const version = new Uint32Array(n);
  const vf: number[][] = Array.from({ length: n }, () => []);
  for (let f = 0; f < m; f++) for (let k = 0; k < 3; k++) vf[F[f * 3 + k]!]!.push(f);

  const Q = new Float64Array(n * 10);
  const normal = (f: number, sub = -1, p?: Float64Array | number[]): [number, number, number] => {
    const v = (k: number) => {
      const i = F[f * 3 + k]!;
      return i === sub && p ? [p[0]!, p[1]!, p[2]!] : [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];
    };
    const a = v(0);
    const b = v(1);
    const c = v(2);
    const ux = b[0]! - a[0]!;
    const uy = b[1]! - a[1]!;
    const uz = b[2]! - a[2]!;
    const wx = c[0]! - a[0]!;
    const wy = c[1]! - a[1]!;
    const wz = c[2]! - a[2]!;
    return [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
  };
  for (let f = 0; f < m; f++) {
    const [x, y, z] = normal(f);
    const l = Math.hypot(x, y, z);
    if (l === 0) continue;
    const a = x / l;
    const b = y / l;
    const c = z / l;
    const i0 = F[f * 3]!;
    const d = -(a * P[i0 * 3]! + b * P[i0 * 3 + 1]! + c * P[i0 * 3 + 2]!);
    const w = l * 0.5; // area-weighted
    const q = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
    for (let k = 0; k < 3; k++) {
      const v = F[f * 3 + k]!;
      for (let j = 0; j < 10; j++) Q[v * 10 + j]! += q[j]! * w;
    }
  }
  const qerr = (u: number, v: number, x: number, y: number, z: number) => {
    const q = (j: number) => Q[u * 10 + j]! + Q[v * 10 + j]!;
    return (
      q(0) * x * x +
      2 * q(1) * x * y +
      2 * q(2) * x * z +
      2 * q(3) * x +
      q(4) * y * y +
      2 * q(5) * y * z +
      2 * q(6) * y +
      q(7) * z * z +
      2 * q(8) * z +
      q(9)
    );
  };
  const best = (u: number, v: number): [number, number[]] => {
    const cands = [
      [P[u * 3]!, P[u * 3 + 1]!, P[u * 3 + 2]!],
      [P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!],
      [
        (P[u * 3]! + P[v * 3]!) / 2,
        (P[u * 3 + 1]! + P[v * 3 + 1]!) / 2,
        (P[u * 3 + 2]! + P[v * 3 + 2]!) / 2,
      ],
    ];
    let bc = Infinity;
    let bp = cands[0]!;
    for (const c of cands) {
      const e = qerr(u, v, c[0]!, c[1]!, c[2]!);
      if (e < bc) {
        bc = e;
        bp = c;
      }
    }
    return [Math.max(0, bc), bp];
  };
  const heap = new Heap();
  const pushEdge = (u: number, v: number) => {
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    heap.push(best(a, b)[0], [a, b, version[a]!, version[b]!]);
  };
  const neighbours = (u: number): Set<number> => {
    const s = new Set<number>();
    for (const f of vf[u]!) {
      if (!faceAlive[f]) continue;
      for (let k = 0; k < 3; k++) s.add(F[f * 3 + k]!);
    }
    s.delete(u);
    return s;
  };
  for (let f = 0; f < m; f++)
    for (let k = 0; k < 3; k++) {
      const a = F[f * 3 + k]!;
      const b = F[f * 3 + ((k + 1) % 3)]!;
      if (a < b) pushEdge(a, b);
    }

  let faces = m;
  const flips = (u: number, other: number, p: number[]): boolean => {
    for (const f of vf[u]!) {
      if (!faceAlive[f]) continue;
      let shared = false;
      for (let k = 0; k < 3; k++) if (F[f * 3 + k] === other) shared = true;
      if (shared) continue;
      const a = normal(f);
      const b = normal(f, u, p);
      const la = Math.hypot(...a);
      const lb = Math.hypot(...b);
      if (lb === 0) return true;
      if ((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb) < 0.3) return true;
    }
    return false;
  };
  while (faces > targetTriangles && heap.size) {
    const [, [u, v, vu, vv]] = heap.pop();
    if (!vertAlive[u!] || !vertAlive[v!] || version[u!] !== vu || version[v!] !== vv) continue;
    const a = u!;
    const b = v!;
    const na = neighbours(a);
    if (!na.has(b)) continue;
    const nb = neighbours(b);
    let common = 0;
    for (const x of na) if (nb.has(x)) common++;
    if (common !== 2) continue; // keep the surface manifold
    const [, p] = best(a, b);
    if (flips(a, b, p) || flips(b, a, p)) continue;
    // Collapse a into b.
    P[b * 3] = p[0]!;
    P[b * 3 + 1] = p[1]!;
    P[b * 3 + 2] = p[2]!;
    for (let j = 0; j < 10; j++) Q[b * 10 + j]! += Q[a * 10 + j]!;
    for (const f of vf[a]!) {
      if (!faceAlive[f]) continue;
      let hasB = false;
      for (let k = 0; k < 3; k++) if (F[f * 3 + k] === b) hasB = true;
      if (hasB) {
        faceAlive[f] = 0;
        faces--;
      } else {
        for (let k = 0; k < 3; k++) if (F[f * 3 + k] === a) F[f * 3 + k] = b;
        vf[b]!.push(f);
      }
    }
    vf[b] = vf[b]!.filter((f) => faceAlive[f]);
    vertAlive[a] = 0;
    vf[a] = [];
    version[b]!++;
    for (const x of neighbours(b)) {
      version[x]!++;
      for (const y of neighbours(x)) pushEdge(x, y);
    }
  }

  const remap = new Int32Array(n).fill(-1);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let f = 0; f < m; f++) {
    if (!faceAlive[f]) continue;
    for (let k = 0; k < 3; k++) {
      const v = F[f * 3 + k]!;
      if (remap[v] === -1) {
        remap[v] = pos.length / 3;
        pos.push(P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!);
      }
      idx.push(remap[v]!);
    }
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}
