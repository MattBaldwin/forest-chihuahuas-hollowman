import { Matrix4, type SkinnedMesh, Vector3 } from 'three';

type Spot = [number, number, number];

/**
 * How much of the trousers' seat shows through the shirt that hangs over it, seen from behind (square
 * centimetres): both are drawn on a grid of centimetres square to the hips, nearest to the eye first.
 */
export function seatThroughShirt(mesh: SkinnedMesh): number {
  const { geometry, skeleton } = mesh;
  const names = skeleton.bones.map((b) => b.name.replace('.', ''));
  const get = (n: string) => geometry.getAttribute(n);
  const [position, joint, weight] = [get('position'), get('skinIndex'), get('skinWeight')];
  skeleton.update();
  const hips = skeleton.bones[names.indexOf('Hips')]!;
  const at = (n: string) =>
    new Vector3().setFromMatrixPosition(skeleton.bones[names.indexOf(n)]!.matrixWorld);
  const right = at('UpperLegR').sub(at('UpperLegL')).normalize();
  const up = new Vector3(0, 1, 0);
  const back = right.clone().cross(up).normalize();
  const centre = new Vector3().setFromMatrixPosition(hips.matrixWorld);
  const bone = new Matrix4();
  const v = new Vector3();
  const seen = new Map<number, Spot>();
  const placed = (i: number) => {
    let own = seen.get(i);
    if (own) return own;
    const p = new Vector3();
    for (let k = 0; k < 4; k++) {
      const w = weight!.getComponent(i, k);
      if (!w) continue;
      bone.fromArray(skeleton.boneMatrices as Float32Array, joint!.getComponent(i, k) * 16);
      p.addScaledVector(v.fromBufferAttribute(position!, i).applyMatrix4(bone), w);
    }
    p.sub(centre);
    own = [p.dot(right), p.dot(up), p.dot(back)];
    seen.set(i, own);
    return own;
  };
  const [shirt, seat] = [new Map<number, number>(), new Map<number, number>()];
  const index = geometry.index!.array;
  const { full, parts } = geometry.userData as { full: number; parts: [string, number][] };
  const part = parts.flatMap(([name, count]) => Array<string>(count).fill(name));
  for (let t = 0; t < full; t += 3) {
    const own = [index[t]!, index[t + 1]!, index[t + 2]!];
    const cloth = part[own[0]!] === 'shirt';
    if (!cloth && part[own[0]!] !== 'trousers') continue;
    const y = own.map((i) => position!.getY(i));
    if (Math.max(...y) > 1.12 || Math.min(...y) < 0.6) continue;
    const [a, b, c] = own.map(placed) as [Spot, Spot, Spot];
    const long = Math.max(
      ...[
        [a, b],
        [b, c],
        [c, a],
      ].map(([p, q]) => Math.hypot(p![0]! - q![0]!, p![1]! - q![1]!)),
    );
    const n = Math.max(1, Math.ceil(long / 0.006));
    const into = cloth ? shirt : seat;
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++) {
        const [r, s] = [i / n, j / n];
        const q = [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * r + (c[k]! - a[k]!) * s);
        const cell = Math.floor(q[0]! * 100 + 100) * 1000 + Math.floor(q[1]! * 100 + 200);
        if (q[2]! > (into.get(cell) ?? 0)) into.set(cell, q[2]!);
      }
  }
  let through = 0;
  for (const [cell, depth] of seat) if (depth > (shirt.get(cell) ?? 9) + 0.002) through++;
  return through;
}

/** How far down one looks at it (radians), as the game's camera does, and the size of a dot (m). */
const TILT = 0.12;
const DOT = 0.004;

/**
 * How much of the inside of the trousers one sees from behind (square centimetres): over their
 * waistband. All of the body is drawn, dot by dot, nearest to the eye first.
 */
export function intoTheTrousers(mesh: SkinnedMesh): number {
  const { geometry, skeleton } = mesh;
  skeleton.update();
  const bone = skeleton.bones.find(({ name }) => name === 'Hips')!;
  const centre = new Vector3().setFromMatrixPosition(bone.matrixWorld);
  const count = geometry.getAttribute('position').count;
  const at = new Float32Array(count * 3);
  const v = new Vector3();
  const across = new Vector3(1, 0, 0);
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).sub(centre);
    v.applyAxisAngle(across, TILT).toArray(at, i * 3);
  }
  const { full, parts } = geometry.userData as { full: number; parts: [string, number][] };
  const part = parts.flatMap(([name, much]) => Array<string>(much).fill(name));
  const index = geometry.index!.array;
  const wide = 160;
  const depth = new Float32Array(wide * wide).fill(-9);
  const inside = new Uint8Array(wide * wide);
  for (let t = 0; t < full; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t + k]! * 3) as Spot;
    const [ax, bx, cx] = [a, b, c].map((k) => at[k]! / DOT + wide / 2) as Spot;
    const [ay, by, cy] = [a, b, c].map((k) => at[k + 1]! / DOT + wide / 2) as Spot;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-6) continue;
    const lining = Number(area < 0 && part[index[t]!] === 'trousers');
    const top = Math.min(wide - 1, Math.max(ay, by, cy));
    const right = Math.min(wide - 1, Math.max(ax, bx, cx));
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= top; y++)
      for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= right; x++) {
        const s = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / area;
        const r = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / area;
        if (s < 0 || r < 0 || s + r > 1) continue;
        const z = at[a + 2]! * (1 - s - r) + at[b + 2]! * s + at[c + 2]! * r;
        const dot = y * wide + x;
        if (z <= depth[dot]!) continue;
        depth[dot] = z;
        inside[dot] = lining;
      }
  }
  return inside.reduce((sum, is) => sum + is, 0) * (DOT * 100) ** 2;
}
