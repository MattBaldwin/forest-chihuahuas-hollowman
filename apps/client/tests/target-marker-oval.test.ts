import type { Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { createTargetMarker, RING_OUT } from '../src/scenes/gathering/target-marker';

/**
 * #397 rule 2: round a downed teammate the Use ring surrounds the drawn body, an oval along it,
 * not a circle at the chest.
 */
describe('the Use ring as an oval', () => {
  it("lays its band's middle on the oval, along the body's axis", () => {
    const marker = createTargetMarker(() => 0);
    const t = 0.6;
    const oval = { dx: Math.cos(t), dz: Math.sin(t), along: 1.1, across: 0.5 };
    marker.update({ x: 2, z: -1, radius: 1.1, oval }, 0);
    const p = (marker.mesh as Mesh).geometry.getAttribute('position');
    // The band's middle lies between loops 2 and 3 of the 6 across it.
    let farAlong = 0;
    let farAcross = 0;
    for (let v = 0; v + 3 < p.count; v += 6) {
      const x = (p.getX(v + 2) + p.getX(v + 3)) / 2 - 2;
      const z = (p.getZ(v + 2) + p.getZ(v + 3)) / 2 + 1;
      const u = x * oval.dx + z * oval.dz;
      const w = -x * oval.dz + z * oval.dx;
      const e = (u / (oval.along + RING_OUT)) ** 2 + (w / (oval.across + RING_OUT)) ** 2;
      expect(e).toBeCloseTo(1, 3);
      farAlong = Math.max(farAlong, Math.abs(u));
      farAcross = Math.max(farAcross, Math.abs(w));
    }
    expect(farAlong).toBeCloseTo(oval.along + RING_OUT, 1);
    expect(farAcross).toBeCloseTo(oval.across + RING_OUT, 1);
  });

  it('without an oval, a circle round its radius as before', () => {
    const marker = createTargetMarker(() => 0);
    marker.update({ x: 0, z: 0, radius: 0.4 }, 0);
    const p = (marker.mesh as Mesh).geometry.getAttribute('position');
    for (let v = 0; v + 3 < p.count; v += 6) {
      const r = Math.hypot(
        (p.getX(v + 2) + p.getX(v + 3)) / 2,
        (p.getZ(v + 2) + p.getZ(v + 3)) / 2,
      );
      expect(r).toBeCloseTo(0.4 + RING_OUT, 3);
    }
  });
});
