import { Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Arm, Trunk } from '../src/characters/arm-stop';
import { StickReach } from '../src/characters/stick-reach';

/** The wrist's own speed (6 rad/s) in a 30th of a second, and a little. */
const MOST_A_PICTURE = 0.21;

/** An arm that holds a stick of a metre out ahead, and somebody at (`x`, `z`) from the shoulder. */
function stage(x: number, z: number) {
  const bone = (parent: Object3D | null, x: number, y: number, z: number) => {
    const o = new Object3D();
    o.position.set(x, y, z);
    parent?.add(o);
    return o;
  };
  const hips = bone(null, 0, 1, 0);
  hips.name = 'Hips';
  const back = bone(hips, 0, 0.15, 0);
  const upper = bone(back, 0.2, 0.3, 0);
  const fore = bone(upper, 0.05, -0.28, -0.05);
  const hand = bone(fore, -0.05, 0.05, -0.26);
  const arm = [upper, fore, hand] as unknown as Arm;
  hips.updateMatrixWorld(true);
  const weapon = (along: number, out: Vector3) => {
    hand.updateWorldMatrix(true, false);
    hand.localToWorld(out.set(0, 0, -along));
    return true;
  };
  const low = bone(null, 0.2 + x, 0.9, z);
  const target = { hips: low, head: bone(low, 0, 0.7, 0) } as unknown as Trunk;
  low.updateMatrixWorld(true);
  return { reach: new StickReach(arm, weapon), weapon, target };
}

describe('a stick brought to whom it is about to hit', () => {
  for (const [x, z] of [
    [-0.5, -1.1],
    [0.5, -1.1],
    [0, -1.75],
  ] as const)
    it(`is turned by the wrist alone, not whirled round with the forearm (${x}, ${z} m)`, () => {
      const { reach, weapon, target } = stage(x, z);
      const from = new Vector3();
      const end = new Vector3();
      const way = () => {
        weapon(0, from);
        weapon(1, end);
        return end.clone().sub(from).normalize();
      };
      let was = way();
      const first = end.clone();
      for (let i = 1; i <= 8; i++) {
        reach.update(1 / 30, target, 0.35 + i * 0.08, null);
        const now = way();
        expect(now.angleTo(was), `picture ${i} (rad)`).toBeLessThan(MOST_A_PICTURE);
        was = now;
      }
      expect(first.distanceTo(end)).toBeGreaterThan(0.1);
    });
});
