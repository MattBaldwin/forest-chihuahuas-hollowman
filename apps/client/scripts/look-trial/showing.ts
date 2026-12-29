import type { BufferGeometry, Object3D, SkinnedMesh } from 'three';
import { Vector3 } from 'three';

/** The drawn body as it stands now: its corners in the world, and the triangles it is drawn with. */
export function posed(root: Object3D): { at: ArrayLike<number>; index: ArrayLike<number> } {
  let mesh: SkinnedMesh | undefined;
  root.traverse((o) => {
    const m = o as SkinnedMesh;
    const { userData } = (m.geometry ?? {}) as BufferGeometry;
    if (m.isSkinnedMesh && m.visible && userData?.parts) mesh = m;
  });
  if (!mesh) throw new Error('No sculpted body is drawn');
  root.updateMatrixWorld(true);
  mesh.skeleton.update();
  const count = mesh.geometry.attributes.position!.count;
  const at = new Float32Array(count * 3);
  const v = new Vector3();
  for (let i = 0; i < count; i++)
    mesh
      .getVertexPosition(i, v)
      .applyMatrix4(mesh.matrixWorld)
      .toArray(at, i * 3);
  return { at, index: mesh.geometry.index!.array };
}

/**
 * How many points of a picture each triangle fills, seen from `yaw` round the body and `pitch` above
 * it (radians), with nothing but the body in the way. Triangles turned away are not drawn.
 */
export function showing(
  { at, index }: ReturnType<typeof posed>,
  from: number,
  count: number,
  yaw: number,
  pitch: number,
  /** Metres to a side of the picture's points. */
  point = 0.004,
): Map<number, number> {
  const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  const n = at.length / 3;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const z = new Float32Array(n);
  let [left, low, right, top] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const [px, py, pz] = [at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!];
    const ahead = px * sy + pz * cy;
    x[i] = (px * cy - pz * sy) / point;
    y[i] = (py * cp - ahead * sp) / point;
    z[i] = ahead * cp + py * sp;
    left = Math.min(left, x[i]!);
    right = Math.max(right, x[i]!);
    low = Math.min(low, y[i]!);
    top = Math.max(top, y[i]!);
  }
  const wide = Math.ceil(right - left) + 2;
  const high = Math.ceil(top - low) + 2;
  const depth = new Float32Array(wide * high).fill(-Infinity);
  const drawn = new Int32Array(wide * high).fill(-1);
  for (let t = from / 3; t < (from + count) / 3; t++) {
    const [a, b, c] = [index[t * 3]!, index[t * 3 + 1]!, index[t * 3 + 2]!];
    const [ax, ay] = [x[a]! - left, y[a]! - low];
    const [bx, by] = [x[b]! - left, y[b]! - low];
    const [cx, cy] = [x[c]! - left, y[c]! - low];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (area <= 0) continue;
    for (let v = Math.floor(Math.min(ay, by, cy)); v <= Math.max(ay, by, cy); v++)
      for (let u = Math.floor(Math.min(ax, bx, cx)); u <= Math.max(ax, bx, cx); u++) {
        const wb = ((u - ax) * (cy - ay) - (cx - ax) * (v - ay)) / area;
        const wc = ((bx - ax) * (v - ay) - (u - ax) * (by - ay)) / area;
        if (wb < 0 || wc < 0 || wb + wc > 1 || u < 0 || v < 0) continue;
        const d = z[a]! + (z[b]! - z[a]!) * wb + (z[c]! - z[a]!) * wc;
        if (d <= depth[v * wide + u]!) continue;
        depth[v * wide + u] = d;
        drawn[v * wide + u] = t;
      }
  }
  const points = new Map<number, number>();
  for (const t of drawn) if (t >= 0) points.set(t, (points.get(t) ?? 0) + 1);
  return points;
}
