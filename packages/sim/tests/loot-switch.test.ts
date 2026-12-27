import { SessionPresetType, loadGameContent, worldContent } from '@fch/content';
import { generateWorld } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { containerSites } from '../src/loot/loot';
import { createSim } from '../src/sim';

/**
 * #37: lootable containers are off in every session preset until their art passes review. Off,
 * the game places, offers and syncs none; test-kit, dev and test builds turn them on, and then
 * their ids are the world's container sites in order, as the client draws them.
 */
const content = loadGameContent();
const world = generateWorld({ seed: 'loot-switch', ...worldContent(content), vegetation: false });
const sites = containerSites(world.pois, content);

describe('the container switch', () => {
  it('is off in every session preset', () => {
    for (const preset of content.all(SessionPresetType)) {
      expect(preset.containers, preset.id).toBe(false);
    }
  });

  for (const mode of ['SINGLE_PLAYER', 'MULTIPLAYER'] as const) {
    it(`leaves a ${mode} game without containers by default`, () => {
      expect(sites.length).toBeGreaterThan(0); // the world has places for them
      const sim = createSim({ seed: 'loot-switch', mode, content, world });
      expect(sim.containersOn).toBe(false);
      expect(sim.getContainer(0)).toBeUndefined();
      expect(sim.containerSync()).toMatchObject({ type: 'CONTAINERS_CHANGED', count: 0 });
      sim.addPlayer('p1', { displayName: 'P1' });
      // Nothing offers a container to search.
      const result = sim.handleIntent('p1', {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'CONTAINER', id: 0 },
      });
      expect(result?.ok).toBe(false);
      for (let i = 0; i < 20; i++) sim.tickOnce();
      expect(sim.events.drain().filter((e) => e.type === 'CONTAINER_SEARCHED')).toEqual([]);
    });
  }

  it('turned on, has every site of the world, with stable ids', () => {
    const sim = createSim({
      seed: 'loot-switch',
      mode: 'SINGLE_PLAYER',
      content,
      world,
      containersOn: true,
    });
    expect(sim.containersOn).toBe(true);
    expect(sim.containerSync()).toMatchObject({ count: sites.length });
    sites.forEach((s, id) => {
      expect(sim.getContainer(id), `container ${id}`).toMatchObject({ container: s.container });
    });
    expect(sim.getContainer(sites.length)).toBeUndefined();
  });
});
