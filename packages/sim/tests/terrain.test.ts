import { ZoneType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON } from '@fch/protocol';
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

  it("an attack's step stops at the world's own deep water, its shore a step ahead (#310)", () => {
    const { ATTACK_LIGHT } = INPUT_BUTTON;
    const deep = (x: number, z: number) => sim.terrain!.waterAt(x, z)?.deep === true;
    const ground = (x: number, z: number) => sim.physics.groundHeightAt(x, z)!;
    // Banks with deep water ahead (-Z), and none so steep that the drop alone would stop it.
    const banks: { x: number; z: number }[] = [];
    for (let x = -300; x <= 300 && banks.length < 5; x += 10)
      for (let z = -300; z <= 300 && banks.length < 5; z += 0.25)
        if (deep(x, z - 0.8) && !deep(x, z - 0.6) && ground(x, z) - ground(x, z - 1.2) < 0.4)
          banks.push({ x, z });
    expect(banks.length).toBeGreaterThan(0);
    sim.addPlayer('w', { displayName: 'W' });
    sim.giveItem('w', 'item.stick', 1);
    const stick = sim.getInventory('w')!.slots.find((s) => s?.itemId === 'item.stick')!;
    sim.handleIntent('w', { type: 'EQUIP', itemInstanceId: stick.instanceId, slot: 'MAIN_HAND' });
    let seq = 0;
    for (const { x, z } of banks) {
      const y = ground(x, z) + 0.02;
      const still = { yaw: 0, vx: 0, vy: 0, vz: 0, stamina: 100 };
      sim.setPlayerMotion('w', { ...sim.getPlayerMotion('w')!, ...still, x, y, z });
      let swung = false;
      for (let i = 0; i < 30; i++) {
        const buttons = i === 5 ? ATTACK_LIGHT : 0;
        const cmd = {
          seq: ++seq,
          tick: sim.tick + 1,
          moveX: 0,
          moveY: 0,
          yaw: 0,
          pitch: 0,
          buttons,
        };
        sim.applyInput('w', { ...cmd, step: 0.5 });
        sim.tickOnce();
        const at = sim.getPlayerMotion('w')!;
        swung ||= at.combat.action === 'LIGHT_ATTACK';
        expect(deep(at.x, at.z), `bank ${x}, ${z}`).toBe(false);
      }
      expect(swung).toBe(true);
    }
    sim.removePlayer('w');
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
