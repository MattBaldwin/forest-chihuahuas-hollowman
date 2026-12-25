import { GroundCoverType } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { buildCoverGeometry } from '../src/scenes/flora/prop-geometry';

/** #259: the drift was a smooth disc in one colour, because its vertices had no texture coordinates. */
describe('leaf drifts', () => {
  const drifts = gameContent()
    .all(GroundCoverType)
    .filter((d) => d.form === 'LEAF_PILE');

  it('there is one, and it wears its texture all over', () => {
    expect(drifts.length).toBeGreaterThan(0);
    for (const def of drifts) {
      const g = buildCoverGeometry(def);
      const index = g.index!;
      const [uv, p] = [g.attributes.uv!, g.attributes.position!];
      const mound = g.groups[0]!;
      for (let i = mound.start; i < mound.start + mound.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k)) as [number, number, number];
        const area = (u: (k: number) => number, v: (k: number) => number) =>
          Math.abs((u(b) - u(a)) * (v(c) - v(a)) - (u(c) - u(a)) * (v(b) - v(a)));
        const world = area(
          (k) => p.getX(k),
          (k) => p.getZ(k),
        );
        expect(
          area(
            (k) => uv.getX(k),
            (k) => uv.getY(k),
          ),
        ).toBeGreaterThan(world * 0.1);
      }
      g.dispose();
    }
  });

  it('lies low and runs out into the ground at its rim', () => {
    for (const def of drifts) {
      const g = buildCoverGeometry(def);
      const [index, p] = [g.index!, g.attributes.position!];
      const mound = g.groups[0]!;
      let top = 0;
      const rim = new Map<number, number>();
      for (let i = mound.start; i < mound.start + mound.count; i++) {
        const v = index.getX(i);
        top = Math.max(top, p.getY(v));
        const side = Math.floor(((Math.atan2(p.getZ(v), p.getX(v)) / Math.PI + 1) / 2) * 8) % 8;
        const far = rim.get(side);
        const out = (k: number) => Math.hypot(p.getX(k), p.getZ(k));
        if (far === undefined || out(v) > out(far)) rim.set(side, v);
      }
      expect(top).toBeLessThan(0.1);
      for (const v of rim.values()) expect(p.getY(v)).toBeLessThan(0.012);
      g.dispose();
    }
  });
});
