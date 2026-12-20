import { loadGameContent, worldContent } from '@fch/content';
import { TRUNK_COLLIDER_HEIGHT, generateWorld, type WorldData } from '@fch/worldgen';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/sim';

describe('sim with trees, rocks and sites', () => {
  let world: WorldData;
  let sim: Sim;

  beforeAll(() => {
    world = generateWorld({ seed: 'sim-scenery', ...worldContent(loadGameContent()) });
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
