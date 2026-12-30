import { loadGameContent, worldContent } from '@fch/content';
import { TRUNK_COLLIDER_HEIGHT, generateWorld, type WorldData } from '@fch/worldgen';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/sim';
import { STATIC_CHUNK } from '../src/physics/physics-world';

describe('sim with trees, rocks and sites', () => {
  let world: WorldData;
  let sim: Sim;

  beforeAll(() => {
    // The two inner rings (#205): ~4.6k trees, rocks, trails and sites in a sixth of the time
    // of the whole forest (~20k trees, ~0.8 s locally and over 10 s on a loaded CI runner).
    // What is checked here is how the sim builds and queries scenery, not the forest's size;
    // the whole world is covered by worldgen's own tests.
    const content = worldContent(loadGameContent());
    const zones = [...content.zones].sort((a, b) => a.ring - b.ring).slice(0, 2);
    world = generateWorld({ seed: 'sim-scenery', ...content, zones });
    sim = createSim({ seed: 'sim-scenery', mode: 'MULTIPLAYER', world });
  });
  afterAll(() => sim.dispose());

  it('builds a trunk collider for every tree', () => {
    const t = world.trees;
    expect(t.x.length).toBeGreaterThan(1000);
    for (const i of [0, 1, 500, t.x.length - 1]) {
      // A ray down onto the trunk hits the top of its collider, not the ground.
      const top = sim.physics.groundHeightAt(t.x[i]!, t.z[i]!)!;
      expect(top).toBeCloseTo(t.y[i]! + t.height[i]! * TRUNK_COLLIDER_HEIGHT, 3);
    }
  });

  it('groups static colliders into chunks, so a forest does not slow every physics step', () => {
    // Rapier's step() costs time per collider; ~23k separate trunks made each tick ~10× slower.
    expect(world.trees.x.length).toBeGreaterThan(4000);
    const colliders = sim.physics.world.colliders.len();
    const primitives = world.trees.x.length + world.blockers.length;
    expect(colliders).toBeLessThan(primitives / 20);
  });

  it('collides with a grouped trunk exactly as with a separate one', () => {
    const t = world.trees;
    // A trunk whose neighbour 3.4 m away is in the same STATIC_CHUNK square, so both go in one
    // compound (which tree that is depends on the world; #442 moved tree 777 to a square's edge).
    const chunk = (v: number) => Math.floor(v / STATIC_CHUNK);
    let i = 777;
    while (chunk(t.x[i]!) !== chunk(t.x[i]! + 3.4) || chunk(t.z[i]!) !== chunk(t.z[i]! + 0.4)) i++;
    const prims = [
      {
        shape: { type: 'CYLINDER' as const, halfHeight: 1, radius: 0.4 },
        position: { x: t.x[i]!, y: t.y[i]! + 1, z: t.z[i]! },
      },
      {
        shape: { type: 'BOX' as const, halfExtents: { x: 0.5, y: 0.5, z: 0.5 } },
        position: { x: t.x[i]! + 3, y: t.y[i]! + 0.5, z: t.z[i]! },
      },
    ];
    const grouped = createSim({
      seed: 'g',
      mode: 'MULTIPLAYER',
      staticWorld: { primitives: prims },
    });
    const single = createSim({ seed: 's', mode: 'MULTIPLAYER', staticWorld: {} });
    for (const p of prims) single.physics.addPrimitive(p);
    single.physics.step();
    expect(grouped.physics.world.colliders.len()).toBe(1);
    for (const [dx, dz] of [
      [0, 0],
      [0.3, 0.1],
      [3, 0],
      [3.4, 0.4],
    ]) {
      const x = t.x[i]! + dx!;
      const z = t.z[i]! + dz!;
      expect(grouped.physics.groundHeightAt(x, z)).toBe(single.physics.groundHeightAt(x, z));
    }
    grouped.dispose();
    single.dispose();
  });

  it('builds colliders for big rocks and the solid parts of sites', () => {
    expect(world.blockers.length).toBeGreaterThan(0);
    const b = world.blockers[0]!;
    expect(sim.physics.groundHeightAt(b.x, b.z)!).toBeCloseTo(b.y + b.height, 3);
  });

  it('keeps the camp clearing open', () => {
    expect(sim.physics.groundHeightAt(0, 0)!).toBeCloseTo(sim.terrain!.heightAt(0, 0), 1);
  });

  it('answers perch queries for creatures in the canopy', () => {
    const tree = 1234;
    const x = world.trees.x[tree]!;
    const z = world.trees.z[tree]!;
    const perches = sim.terrain!.perchesNear(x, z, 10, 'crow');
    expect(perches.length).toBeGreaterThan(0);
    expect(perches.some((p) => p.tree === tree)).toBe(true);
    for (const p of perches) expect(p.y).toBeGreaterThan(sim.terrain!.heightAt(p.x, p.z) + 2);
  });

  it('knows where the trails and sites are', () => {
    const trail = world.trails[0]!;
    const p = trail.points[Math.floor(trail.points.length / 2)]!;
    expect(sim.terrain!.onTrail(p.x, p.z)).toBe(true);
    const poi = world.pois[0]!;
    expect(sim.terrain!.siteAt(poi.x, poi.z)).toBe(poi);
  });
});
