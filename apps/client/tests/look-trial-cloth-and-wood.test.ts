import { type BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CANVAS, chair, tent } from '../src/scenes/look-trial/set';

/** Points spread over every triangle of a shape for which all three corners pass. */
function* over(g: BufferGeometry, wanted: (p: Vector3) => boolean): Generator<Vector3> {
  const at = g.getAttribute('position');
  const index = g.index!;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) =>
      new Vector3().fromBufferAttribute(at, index.getX(i + k)),
    ) as [Vector3, Vector3, Vector3];
    if (![a, b, c].every(wanted)) continue;
    for (let u = 0; u <= 6; u++)
      for (let v = 0; v <= 6 - u; v++)
        yield a
          .clone()
          .multiplyScalar(1 - (u + v) / 6)
          .addScaledVector(b, u / 6)
          .addScaledVector(c, v / 6);
  }
}

/**
 * The back of a chair someone sits in came out through its post half way down (#412): both blind
 * reviewers named it first. Cloth ends in the wood it is sewn to.
 */
describe('cloth where it meets wood', () => {
  it.each([false, true])('stays within the posts of a chair, taken: %s', (taken) => {
    // The posts of the back (`chair`): from where to where, and how thick.
    const [foot, head, radius] = [
      new Vector3(0.27, 0.36, -0.22),
      new Vector3(0.28, 0.98, -0.42),
      0.026,
    ];
    const along = head.clone().sub(foot);
    let [seen, out] = [0, 0];
    for (const p of over(chair(CANVAS, taken).cloth!, (q) => q.z < -0.225)) {
      const t = (p.y - foot.y) / along.y;
      const post = foot.clone().addScaledVector(along, Math.min(1, Math.max(0, t)));
      const inner = post.x - radius;
      if (Math.abs(p.x) <= inner) continue;
      seen++;
      const off = Math.hypot(Math.abs(p.x) - post.x, p.z - post.z);
      out = Math.max(out, off - radius);
    }
    expect(seen).toBeGreaterThan(100);
    expect(out).toBeLessThan(0.001);
  });

  it('bulges round under who sits there, so a flashlight behind never just grazes it', () => {
    const g = chair(CANVAS, true).cloth!;
    const [at, index] = [g.getAttribute('position'), g.index!];
    let steepest = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) =>
        new Vector3().fromBufferAttribute(at, index.getX(i + k)),
      ) as [Vector3, Vector3, Vector3];
      // The back, not the seat or the hem's underside.
      if (![a, b, c].every((p) => p.z < -0.225 && p.y > 0.4)) continue;
      const n = b.sub(a).cross(c.sub(a)).normalize();
      steepest = Math.max(steepest, Math.atan2(Math.abs(n.x), Math.abs(n.z)));
    }
    expect((steepest * 180) / Math.PI).toBeLessThan(45);
  });

  it('is tied to the pole of a tent: the flaps end under the rope, with no stub above it', () => {
    const { cloth, wood } = tent();
    const top = (g: BufferGeometry, wanted: (p: Vector3) => boolean) =>
      Math.max(...[...over(g, wanted)].map((p) => p.y));
    const atPole = (p: Vector3) => Math.abs(p.x) < 0.06 && Math.abs(p.z - 2.55) < 0.14;
    // The turns of rope stand further out than the pole.
    const rope = [...over(wood, atPole)].filter(
      (p) => p.y > 1.7 && Math.hypot(p.x, p.z - 2.55) > 0.045,
    );
    const heights = rope.map((p) => p.y);
    const flaps = top(cloth!, (p) => atPole(p) && p.z > 2.55);
    expect(flaps).toBeLessThan(Math.max(...heights));
    expect(flaps).toBeGreaterThan(Math.min(...heights));
  });

  it('keeps both beds in every model of a tent, down to the last', () => {
    for (const plain of [false, true, 'shadow'] as const) {
      const { wood } = tent(undefined, undefined, undefined, plain);
      // Higher than the ground sheet, lower than the lining and off the walls.
      const lying = (side: number) =>
        [...over(wood, (p) => p.y > 0.08 && p.y < 0.34 && Math.abs(p.x) < 0.95)].filter(
          (p) => p.x * side > 0.2 && p.z > 0.4 && p.z < 1.8,
        ).length;
      expect([lying(-1), lying(1)].every((n) => n > 60)).toBe(true);
    }
  });

  it('leaves the lining of a tent well behind its flaps', () => {
    // Along the lining a pixel is a hand's breadth deep: right behind the flaps it came through.
    const { wood } = tent();
    const uv = wood.getAttribute('uv');
    const at = wood.getAttribute('position');
    let front = -Infinity;
    for (let i = 0; i < at.count; i++)
      // Inside a tent: the lining and the floor, and of those what is higher than the floor's lip.
      if (uv.getX(i) < -40 && at.getY(i) > 0.4 && Math.abs(at.getX(i)) > 0.05)
        front = Math.max(front, at.getZ(i));
    expect(front).toBeLessThan(2.5 - 0.1);
    expect(front).toBeGreaterThan(2);
  });
});
