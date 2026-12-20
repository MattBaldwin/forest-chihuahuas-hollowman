import { ZoneType, loadGameContent } from '@fch/content';
import { generateWorld, sampleHeightmap, type WorldData } from '@fch/worldgen';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/sim';

describe('sim on generated terrain', () => {
  let world: WorldData;
  let sim: Sim;

  beforeAll(() => {
    world = generateWorld({ seed: 'sim-terrain', zones: loadGameContent().all(ZoneType) });
    sim = createSim({ seed: 'sim-terrain', mode: 'MULTIPLAYER', world });
  });
  afterAll(() => sim.dispose());

  it('builds the physics heightfield collider from the heightmap', () => {
    const hm = world.heightmap;
    const w = hm.cols + 1;
    // At grid points the collider and the heightmap agree.
    for (const [row, col] of [
      [hm.rows / 2, hm.cols / 2],
      [100, 200],
      [400, 77],
      [250, 500],
      [10, 10],
    ] as const) {
      const x = (col - hm.cols / 2) * hm.cellSize;
      const z = (row - hm.rows / 2) * hm.cellSize;
      expect(sim.physics.groundHeightAt(x, z)).toBeCloseTo(hm.heights[row * w + col]!, 1);
    }
    // Between grid points they differ only by triangle vs bilinear interpolation.
    for (let i = 0; i < 200; i++) {
      const x = ((i * 37.3) % 2000) - 1000;
      const z = ((i * 91.7) % 2000) - 1000;
      const hit = sim.physics.groundHeightAt(x, z);
      expect(hit).not.toBeNull();
      expect(Math.abs(hit! - sampleHeightmap(hm, x, z))).toBeLessThan(1.5);
    }
  });

  it('answers zoneAt and terrain queries', () => {
    expect(sim.zoneAt({ x: 0, z: 0 })?.id).toBe('zone.campground-edge');
    expect(sim.zoneAt({ x: 1100, z: 0 })?.id).toBe('zone.hollowheart');
    expect(sim.terrain?.ringAt(-600, 0)).toBe(3);
    expect(sim.terrain?.waterDepthAt(0, 0)).toBe(0);
  });

  it('spawns players on the camp clearing, standing in ring 1', () => {
    sim.addPlayer('p1', { displayName: 'One' });
    for (let i = 0; i < 20; i++) sim.tickOnce();
    const m = sim.getPlayerMotion('p1')!;
    expect(m.grounded).toBe(true);
    expect(Math.abs(m.y - sim.terrain!.heightAt(m.x, m.z))).toBeLessThan(0.1);
    expect(sim.zoneAt(m)?.ring).toBe(1);
  });

  it('collides with deadfall logs', () => {
    const log = world.logs[0]!;
    const top = sim.physics.groundHeightAt(log.x, log.z)!;
    expect(top).toBeGreaterThan(sim.terrain!.heightAt(log.x, log.z));
  });

  it('has no terrain without a generated world', () => {
    const flat = createSim({ seed: 'flat', mode: 'SINGLE_PLAYER' });
    expect(flat.terrain).toBeNull();
    expect(flat.zoneAt({ x: 0, z: 0 })).toBeNull();
    flat.dispose();
  });
});
