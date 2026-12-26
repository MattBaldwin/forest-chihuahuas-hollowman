import { readFileSync } from 'node:fs';
import { Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { readBody } from '../src/scenes/look-trial/body';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { Stride } from '../src/scenes/look-trial/stride';

const DT = 1 / 30;
const ease = (t: number, a: number, b: number) => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Walks a figure over the trial's ground; says how far each planted foot is under it at worst (metres). */
function worstFoot(
  kind: 'standing' | 'guardian',
  size: number,
  from: { x: number; z: number; yaw: number },
  speed: number,
  length: number,
): { deepest: number; highest: number; planted: number } {
  const file = readFileSync(
    new URL(
      `../src/scenes/look-trial/${kind === 'guardian' ? 'guardian' : 'hollowed-standing'}.bin`,
      import.meta.url,
    ),
  );
  const { geometry, joints } = readBody(new Uint8Array(file).buffer);
  const body = new Mesh(geometry);
  const stride = new Stride(kind, body, geometry);
  const feet = kind === 'guardian' ? ['paw.l', 'paw.r', 'foot.l', 'foot.r'] : ['foot.l', 'foot.r'];
  const index = geometry.getAttribute('skinIndex');
  const weight = geometry.getAttribute('skinWeight');
  // The sole: skin that is wholly the foot's and lies on the ground as the figure was modelled.
  const soles = feet.map((name) => {
    const joint = joints.indexOf(name);
    const own: number[] = [];
    for (let i = 0; i < index.count; i++)
      if (
        index.getX(i) === joint &&
        weight.getX(i) > 0.9 &&
        geometry.getAttribute('position').getY(i) < 0.012
      )
        own.push(i);
    expect(own.length).toBeGreaterThan(3);
    return own;
  });
  let { x, z, yaw } = from;
  let strides = 0;
  let planted = 0;
  let deepest = 0;
  let highest = 0;
  for (let t = 0; t < 5; t += DT) {
    const v = speed * ease(t, 0.4, 0.8) * (1 - ease(t, 3.4, 3.9));
    yaw += 1.75 * ease(t, 1.8, 2.05) * (1 - ease(t, 2.6, 2.85)) * DT;
    x += Math.sin(yaw) * v * DT;
    z += Math.cos(yaw) * v * DT;
    if (v > 0.01 || (t > 3.8 && t < 4.4)) strides += Math.max(v / length, 2.1) * DT;
    const [s, c, own] = [Math.sin(yaw) * size, Math.cos(yaw) * size, drawnHeight(x, z)];
    const ground = (a: number, b: number) =>
      (drawnHeight(x + a * c + b * s, z - a * s + b * c) - own) / size;
    if (kind === 'guardian')
      stride.follow(strides, { x, z, yaw, size }, ground, {}, { passed: DT, watcher: 0.4 });
    else stride.pose(strides, ground);
    const at = body.geometry.getAttribute('position');
    stride.feet().forEach((foot, k) => {
      if (foot.y > 1e-4) return;
      planted++;
      const gaps = soles[k]!.map((i) => (at.getY(i) - ground(at.getX(i), at.getZ(i))) * size).sort(
        (a, b) => a - b,
      );
      deepest = Math.min(deepest, gaps[0]!);
      highest = Math.max(highest, gaps[0]!);
    });
  }
  return { deepest, highest, planted };
}

describe('look trial figures (#326)', () => {
  it.each([
    [1.5, -6.8, -0.55],
    [-1.5, -12, 0.4],
    [2.6, -9, -2.2],
    [0.3, -17, 1.2],
  ])('keeps a guardian’s planted paws on the drawn ground from (%d, %d)', (x, z, yaw) => {
    const { deepest, highest, planted } = worstFoot('guardian', 1.4, { x, z, yaw }, 1.15, 0.434);
    expect(planted).toBeGreaterThan(100);
    expect(deepest).toBeGreaterThan(-0.005);
    expect(highest).toBeLessThan(0.02);
  });

  it('keeps the Hollowed’s planted feet on it too', () => {
    const { deepest, planted } = worstFoot('standing', 1.1, { x: 0.6, z: -13, yaw: 0 }, 0.62, 1.0);
    expect(planted).toBeGreaterThan(20);
    expect(deepest).toBeGreaterThan(-0.02);
  });
});
