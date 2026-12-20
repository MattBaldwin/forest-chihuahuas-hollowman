import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/physics/physics-world';
import { FLAT_GROUND } from '../src/physics/static-world';
import { Predictor } from '../src/prediction';

function world() {
  const physics = new PhysicsWorld(1 / 20);
  physics.addStaticWorld(FLAT_GROUND);
  // A log lying along X, 5 m in front of the origin (towards -Z), centre 0.4 m up.
  physics.addPrimitive({
    shape: { type: 'CAPSULE', halfHeight: 2, radius: 0.4 },
    position: { x: 0, y: 0.4, z: -5 },
    rotation: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 },
  });
  physics.step();
  return physics;
}

describe('static queries (camera collision)', () => {
  it('sweeps a sphere to the first static contact', () => {
    const p = world();
    // Centre at the log's height, moving towards it: touches at 5 - 0.4 - 0.25.
    const toi = p.sweepStaticSphere(0, 0.4, 0, 0, 0, -1, 10, 0.25);
    expect(toi).toBeCloseTo(4.35, 3);
    expect(p.sweepStaticSphere(0, 0.4, 0, 0, 0, 1, 10, 0.25)).toBeNull();
    // Too short to reach it.
    expect(p.sweepStaticSphere(0, 0.4, 0, 0, 0, -1, 4, 0.25)).toBeNull();
    p.dispose();
  });

  it('reports the ground under a sphere and a ray, and 0 when starting in contact', () => {
    const p = world();
    expect(p.sweepStaticSphere(3, 2, 3, 0, -1, 0, 10, 0.25)).toBeCloseTo(1.75, 3);
    expect(p.castStaticRay(3, 2, 3, 0, -1, 0, 10)).toBeCloseTo(2, 3);
    expect(p.sweepStaticSphere(3, 0.1, 3, 1, 0, 0, 1, 0.25)).toBe(0);
    // Radius changes reuse the same query shape.
    expect(p.sweepStaticSphere(3, 2, 3, 0, -1, 0, 10, 0.5)).toBeCloseTo(1.5, 3);
    p.dispose();
  });

  it('ignores character capsules', () => {
    const p = world();
    p.addCharacter(1, { x: 0, y: 0, z: -2 });
    p.step();
    expect(p.sweepStaticSphere(0, 1, 0, 0, 0, -1, 3, 0.25)).toBeNull();
    expect(p.castStaticRay(0, 3, -2, 0, -1, 0, 10)).toBeCloseTo(3, 3);
    p.dispose();
  });

  it("is available on the predictor's world, without its own player in the way", () => {
    const predictor = new Predictor(
      { staticWorld: FLAT_GROUND },
      { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, grounded: true, stamina: 1 },
    );
    expect(predictor.physics.sweepStaticSphere(0, 1.6, 0, 0, -1, 0, 5, 0.25)).toBeCloseTo(1.35, 3);
    predictor.dispose();
  });
});
