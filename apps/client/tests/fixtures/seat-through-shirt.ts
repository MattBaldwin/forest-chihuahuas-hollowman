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
  const share = (i: number, is: RegExp) => {
    let sum = 0;
    for (let k = 0; k < 4; k++)
      if (is.test(names[joint!.getComponent(i, k)]!)) sum += weight!.getComponent(i, k);
    return sum;
  };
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
  const { full } = geometry.userData as { full: number };
  for (let t = 0; t < full; t += 3) {
    const own = [index[t]!, index[t + 1]!, index[t + 2]!];
    const y = own.map((i) => position!.getY(i));
    if (Math.max(...y) > 1.08 || Math.min(...y) < 0.6) continue;
    const cloth = own.every((i) => share(i, /^(Tail|Hem)/) > 0.3);
    if (!cloth && !own.every((i) => share(i, /^(UpperLeg|Hips)/) > 0.8)) continue;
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
        if (q[2]! < 0) continue;
        const cell = Math.floor(q[0]! * 100 + 100) * 1000 + Math.floor(q[1]! * 100 + 200);
        into.set(cell, Math.max(into.get(cell) ?? -1, q[2]!));
      }
  }
  let through = 0;
  for (const [cell, depth] of seat) if (depth > (shirt.get(cell) ?? 9) + 0.002) through++;
  return through;
}
