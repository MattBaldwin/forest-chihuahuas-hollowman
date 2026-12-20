import { loadGameContent, worldContent } from '@fch/content';
import { generateWorld, worldColliders, type WorldData } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/physics/physics-world';
import { buildStaticPhysics, createSim, type StaticPhysics } from '../src/sim';

/** Static colliders as data: kind, position and shape, in creation order. */
function colliderList(physics: PhysicsWorld) {
  const out: unknown[] = [];
  physics.world.colliders.forEach((c) => {
    const t = c.translation();
    out.push([c.handle, c.shape.type, t.x, t.y, t.z]);
  });
  return out;
}

describe('static colliders built a slice at a time (#149)', () => {
  let world: WorldData;

  beforeAll(() => {
    // Cheap (#186): a coarse grid and no vegetation, but still a heightfield, logs and sites.
    world = generateWorld({
      seed: 'static-physics',
      ...worldContent(loadGameContent()),
      cellSize: 16,
      vegetation: false,
    });
  });

  it('adds the same colliders, in the same order, one step at a time', () => {
    const data = worldColliders(world);
    const whole = new PhysicsWorld(1 / 20);
    whole.addStaticWorld(data);
    const stepped = new PhysicsWorld(1 / 20);
    let steps = 0;
    for (const _ of stepped.addStaticWorldSteps(data)) steps++;
    expect(steps).toBe(stepped.world.colliders.len());
    expect(steps).toBeGreaterThan(10);
    expect(colliderList(stepped)).toEqual(colliderList(whole));
  });

  /** Drive the build to the end, counting its steps. */
  function build(w: WorldData): { staticPhysics: StaticPhysics; steps: number } {
    const steps = buildStaticPhysics(w);
    let n = 0;
    for (let r = steps.next(); ; r = steps.next(), n++) {
      if (r.done) return { staticPhysics: r.value, steps: n };
    }
  }

  it('builds, a step at a time, the sim createSim would', () => {
    const { staticPhysics, steps } = build(world);
    // The terrain queries, then one step per collider.
    expect(steps).toBe(1 + staticPhysics.physics.world.colliders.len());
    const built = createSim({ seed: 'static-physics', mode: 'MULTIPLAYER', world, staticPhysics });
    const own = createSim({ seed: 'static-physics', mode: 'MULTIPLAYER', world });
    try {
      expect(built.physics).toBe(staticPhysics.physics);
      expect(built.terrain).toBe(staticPhysics.terrain);
      expect(colliderList(built.physics)).toEqual(colliderList(own.physics));
      for (const [x, z] of [
        [0, 0],
        [120, -40],
        [-300, 260],
      ] as const) {
        expect(built.physics.groundHeightAt(x, z)).toBe(own.physics.groundHeightAt(x, z));
      }
      for (const sim of [built, own]) sim.addPlayer('p1', { displayName: 'P' });
      built.step(1);
      own.step(1);
      expect(built.snapshot()).toEqual(own.snapshot());
    } finally {
      built.dispose();
      own.dispose();
    }
  });

  it('refuses colliders built from another world', () => {
    const { staticPhysics } = build(world);
    const other = { ...world };
    expect(() =>
      createSim({ seed: 's', mode: 'MULTIPLAYER', world: other, staticPhysics }),
    ).toThrow(/another world/);
  });
});
