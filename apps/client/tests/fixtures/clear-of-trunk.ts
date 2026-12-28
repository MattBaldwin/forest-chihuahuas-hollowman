import { type Object3D, Triangle, Vector3 } from 'three';
import { FLASHLIGHT_LENGTH } from '../../src/engine/lighting/flashlight-model';
import type { BodyMesh } from '../../src/scenes/look-trial/player';

/**
 * How far the lamp is clear of the trunk as it is drawn, at the worst of its length (m; less than 0:
 * inside). Inside is where the trunk's skin goes round a point more than half: that holds for an open
 * shirt too, whose edges have no inside of their own.
 */
export function clearOfTrunk(mesh: BodyMesh, lamp: Object3D): number {
  const { geometry, skeleton } = mesh;
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const { full, far } = geometry.userData as { full: number; far: number };
  skeleton.update();
  const e = skeleton.boneMatrices!;
  const skin = new Map<number, Vector3 | null>();
  const drawn = (i: number) => {
    let trunk = 0;
    const p = [0, 0, 0] as [number, number, number];
    const from = [position!.getX(i), position!.getY(i), position!.getZ(i), 1];
    for (let k = 0; k < 4; k++) {
      const w = skinWeight!.getComponent(i, k);
      const j = skinIndex!.getComponent(i, k);
      if (/^(Hips|Abdomen|Torso|Chest)/.test(skeleton.bones[j]!.name)) trunk += w;
      for (const c of [0, 1, 2])
        for (const o of [0, 1, 2, 3]) p[c]! += w * e[j * 16 + o * 4 + c]! * from[o]!;
    }
    return trunk < 0.5 ? null : new Vector3(...p);
  };
  const sides: [Vector3, Vector3, Vector3][] = [];
  const all = geometry.index!.array;
  for (let t = full; t < full + far; t += 3) {
    const side = [0, 1, 2].map((k) => {
      const i = all[t + k]!;
      if (!skin.has(i)) skin.set(i, drawn(i));
      return skin.get(i)!;
    });
    if (side.every((p) => p)) sides.push(side as [Vector3, Vector3, Vector3]);
  }
  const face = new Triangle();
  const [a, b, c, q] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  let least = 1;
  for (const k of [0.02, 0.2, 0.4, 0.6, 0.8, 1]) {
    const at = lamp.localToWorld(new Vector3(0, FLASHLIGHT_LENGTH * k, 0));
    let [round, near] = [0, 1];
    for (const side of sides) {
      near = Math.min(
        near,
        face
          .set(...side)
          .closestPointToPoint(at, q)
          .distanceTo(at),
      );
      a.subVectors(side[0], at);
      b.subVectors(side[1], at);
      c.subVectors(side[2], at);
      const [x, y, z] = [a.length(), b.length(), c.length()];
      const solid = x * y * z + a.dot(b) * z + b.dot(c) * x + c.dot(a) * y;
      round += (2 * Math.atan2(a.dot(q.crossVectors(b, c)), solid)) / (4 * Math.PI);
    }
    least = Math.min(least, (round > 0.5 ? -near : near) - (k > 0.7 ? 0.018 : 0.012));
  }
  return least;
}
