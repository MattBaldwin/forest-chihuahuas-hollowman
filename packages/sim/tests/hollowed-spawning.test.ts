import { SessionPresetType, loadGameContent, worldContent } from '@fch/content';
import type { Phase } from '@fch/protocol';
import { generateWorld, type WorldData } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSim } from '../src/sim';
import type { StartPlaceSpec } from '../src/start/start-state';

/*
 * The Hollowed in a generated world, with the spawner switched on as test builds do (#46): the
 * real content tables, the real preset rules (a clear camp by day, a quiet start), one game. The
 * shipped presets keep it off until the models land (content test: hollowed-spawns.test.ts).
 */

/** A fresh copy of the game content, with a short quiet start so a test need not wait 2 minutes. */
function content(graceSeconds: number) {
  const c = loadGameContent();
  for (const p of c.all(SessionPresetType)) {
    (p.enemySpawns as { graceSeconds: number }).graceSeconds = graceSeconds;
  }
  return c;
}

describe('Hollowed spawning, switched on (#46)', () => {
  let world: WorldData;
  beforeAll(() => {
    world = generateWorld({ seed: 'hollowed-spawning', ...worldContent(loadGameContent()) });
  });

  function game(o: {
    phase: Phase;
    day?: number;
    place?: StartPlaceSpec;
    enemySpawns?: boolean;
    graceSeconds?: number;
  }) {
    const c = content(o.graceSeconds ?? 2);
    const sim = createSim({
      seed: 'hollowed-spawning',
      mode: 'SINGLE_PLAYER',
      world,
      content: c,
      start: {
        phase: o.phase,
        ...(o.day ? { day: o.day } : {}),
        players: { p: { place: o.place ?? { type: 'CAMP' } } },
      },
      ...(o.enemySpawns !== undefined ? { enemySpawns: o.enemySpawns } : {}),
    });
    sim.addPlayer('p', { displayName: 'P' });
    const hollowed = () =>
      sim.aiCost().enemies === 0
        ? []
        : Object.entries(sim.snapshot().entities)
            .filter(([, e]) => e.kind === 'ENEMY')
            .map(([id]) => sim.getAi(Number(id))!)
            .filter((v) => v !== undefined);
    return { sim, hollowed };
  }
  const out = { type: 'ZONE', zone: 'zone.whispering-pines' } as const;

  it('fills the dark around a player out in the forest with Hollowed, after a quiet start', () => {
    const g = game({ phase: 'NIGHT', place: out, enemySpawns: true, graceSeconds: 3 });
    // The quiet start: nothing for its first seconds.
    for (let i = 0; i < 50; i++) g.sim.tickOnce();
    expect(g.sim.aiCost().enemies).toBe(0);
    for (let i = 0; i < 150; i++) g.sim.tickOnce();
    const seen = g.hollowed();
    expect(seen.length).toBeGreaterThanOrEqual(2);
    // Ring 2's table: mostly Hollowed, since #48 a few Bark Skins, since #49 Rattlers at night.
    expect(
      seen.every((v) => ['enemy.hollowed', 'enemy.bark-skin', 'enemy.rattler'].includes(v.enemyId)),
    ).toBe(true);
    expect(seen.some((v) => v.enemyId === 'enemy.hollowed')).toBe(true);
    g.sim.dispose();
  });

  it('gives only a new game its quiet start: a game started on a later day is under way', () => {
    const g = game({ phase: 'DAY', day: 8, place: out, enemySpawns: true, graceSeconds: 600 });
    for (let i = 0; i < 100; i++) g.sim.tickOnce();
    expect(g.sim.aiCost().enemies).toBeGreaterThan(0);
    g.sim.dispose();
  });

  it('spawns nothing with the switch as the shipped presets have it', () => {
    const g = game({ phase: 'NIGHT', place: out });
    for (let i = 0; i < 200; i++) g.sim.tickOnce();
    expect(g.sim.aiCost().enemies).toBe(0);
    g.sim.dispose();
  });

  it('keeps the camp clear by day, but not at night', () => {
    const day = game({ phase: 'DAY', enemySpawns: true });
    for (let i = 0; i < 200; i++) day.sim.tickOnce();
    expect(day.sim.aiCost().enemies).toBe(0);
    day.sim.dispose();
    const night = game({ phase: 'NIGHT', enemySpawns: true });
    for (let i = 0; i < 200; i++) night.sim.tickOnce();
    expect(night.sim.aiCost().enemies).toBeGreaterThan(0);
    night.sim.dispose();
  });
});
