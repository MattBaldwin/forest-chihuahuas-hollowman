/** A small solid modeller (#315): shapes as distance functions, meshed with surface nets. */
export type P = [number, number, number];
export type Sdf = (x: number, y: number, z: number) => number;

export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const ellipsoid =
  ([cx, cy, cz]: P, [a, b, c]: P): Sdf =>
  (x, y, z) => {
    const [u, v, w] = [(x - cx) / a, (y - cy) / b, (z - cz) / c];
    const k0 = Math.hypot(u, v, w);
    if (k0 < 1e-4) return -Math.min(a, b, c);
    return (k0 * (k0 - 1)) / Math.hypot(u / a, v / b, w / c);
  };
/** A capsule whose radius runs from `ra` to `rb`. */
export const limb = (a: P, b: P, ra: number, rb = ra): Sdf => {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = dx * dx + dy * dy + dz * dz;
  return (x, y, z) => {
    const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / l2);
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - mix(ra, rb, t);
  };
};
export const box =
  ([cx, cy, cz]: P, [a, b, c]: P, r: number): Sdf =>
  (x, y, z) => {
    const [u, v, w] = [
      Math.abs(x - cx) - a + r,
      Math.abs(y - cy) - b + r,
      Math.abs(z - cz) - c + r,
    ];
    return (
      Math.hypot(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) +
      Math.min(Math.max(u, v, w), 0) -
      r
    );
  };
export const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);
export const union =
  (k: number, ...s: Sdf[]): Sdf =>
  (x, y, z) => {
    let d = s[0]!(x, y, z);
    for (let i = 1; i < s.length; i++)
      d = k > 0 ? smin(d, s[i]!(x, y, z), k) : Math.min(d, s[i]!(x, y, z));
    return d;
  };
/** Both sides of the body from the left one (+X). */
export const mirror =
  (s: Sdf): Sdf =>
  (x, y, z) =>
    s(Math.abs(x), y, z);

export interface Solid {
  position: number[];
  normal: number[];
  index: number[];
}

/** Surface nets over the box `lo`..`hi` at `h` metres a cell, skipping empty blocks. */
export function mesh(s: Sdf, lo: P, hi: P, h: number): Solid {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i]! - lo[i]!) / h) + 2) as P;
  const [nx, ny, nz] = n;
  const v = new Float32Array(nx * ny * nz).fill(1);
  const B = 6;
  const reach = B * h * 0.95;
  for (let k = 0; k < nz; k += B)
    for (let j = 0; j < ny; j += B)
      for (let i = 0; i < nx; i += B) {
        const c = s(lo[0] + (i + B / 2) * h, lo[1] + (j + B / 2) * h, lo[2] + (k + B / 2) * h);
        const skip = Math.abs(c) > reach * 1.35;
        for (let c2 = k; c2 < Math.min(nz, k + B); c2++)
          for (let b = j; b < Math.min(ny, j + B); b++)
            for (let a = i; a < Math.min(nx, i + B); a++)
              v[(c2 * ny + b) * nx + a] = skip
                ? c
                : s(lo[0] + a * h, lo[1] + b * h, lo[2] + c2 * h);
      }
  const out: Solid = { position: [], normal: [], index: [] };
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const e = h * 0.35;
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let cuts = 0;
        for (let q = 0; q < 8; q++) {
          const a = [q & 1, (q >> 1) & 1, (q >> 2) & 1] as P;
          const va = v[at(i + a[0], j + a[1], k + a[2])]!;
          for (let x = 0; x < 3; x++) {
            if (a[x]) continue;
            const b = [...a] as P;
            b[x] = 1;
            const vb = v[at(i + b[0], j + b[1], k + b[2])]!;
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            sx += a[0] + (b[0] - a[0]) * t;
            sy += a[1] + (b[1] - a[1]) * t;
            sz += a[2] + (b[2] - a[2]) * t;
            cuts++;
          }
        }
        if (!cuts) continue;
        let x = lo[0] + (i + sx / cuts) * h;
        let y = lo[1] + (j + sy / cuts) * h;
        let z = lo[2] + (k + sz / cuts) * h;
        let g: P = [0, 1, 0];
        // Two steps onto the true surface, which rounds the net's small steps away.
        for (let r = 0; r < 2; r++) {
          g = [
            s(x + e, y, z) - s(x - e, y, z),
            s(x, y + e, z) - s(x, y - e, z),
            s(x, y, z + e) - s(x, y, z - e),
          ];
          const l = Math.hypot(...g);
          if (l < 1e-6) {
            g = [0, 0, -1]; // a flat spot in the field has no direction of its own
            break;
          }
          g = [g[0] / l, g[1] / l, g[2] / l];
          const d = clamp(s(x, y, z), -h * 0.5, h * 0.5);
          x -= g[0] * d;
          y -= g[1] * d;
          z -= g[2] * d;
        }
        id[at(i, j, k)] = out.position.length / 3;
        out.position.push(x, y, z);
        out.normal.push(...g);
      }
  const face = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) out.index.push(a, c, b, a, d, c);
    else out.index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const c = v[at(i, j, k)]! < 0;
        if (c !== v[at(i + 1, j, k)]! < 0)
          face(
            id[at(i, j - 1, k - 1)]!,
            id[at(i, j, k - 1)]!,
            id[at(i, j, k)]!,
            id[at(i, j - 1, k)]!,
            !c,
          );
        if (c !== v[at(i, j + 1, k)]! < 0)
          face(
            id[at(i - 1, j, k - 1)]!,
            id[at(i - 1, j, k)]!,
            id[at(i, j, k)]!,
            id[at(i, j, k - 1)]!,
            !c,
          );
        if (c !== v[at(i, j, k + 1)]! < 0)
          face(
            id[at(i - 1, j - 1, k)]!,
            id[at(i, j - 1, k)]!,
            id[at(i, j, k)]!,
            id[at(i - 1, j, k)]!,
            !c,
          );
      }
  return out;
}
