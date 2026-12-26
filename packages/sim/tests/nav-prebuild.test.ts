import { MarkRulesType, loadGameContent, worldContent } from '@fch/content';
import { generateWorld, type WorldData } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_AI } from '../src/ai/config';
import { NavGrid } from '../src/ai/nav/grid';
import { FootprintIndex } from '../src/ai/nav/obstacles';
import { createSim } from '../src/sim';

/*
 * The AI's grid around camp is built while loading (#377), so the first enemies' tick builds
 * none. Prebuilt chunks are exactly the lazily built ones.
 */

const content = loadGameContent();
const REACH = content.all(MarkRulesType)[0]!.waves.maxFromCamp + DEFAULT_AI.navPrebuildMargin;
let world: WorldData;
beforeAll(() => {
  world = generateWorld({ seed: 'nav-prebuild', ...worldContent(content) });
});

const night = (o: { spawns?: boolean } = {}) =>
  createSim({
    seed: 'nav-prebuild',
    mode: 'SINGLE_PLAYER',
    world,
    content,
    enemySpawns: o.spawns ?? true,
    nightWavesOn: o.spawns ?? true,
    // A wild chihuahua comes at once; the AI drives it, so it is the first to need the grid.
    chihuahuaEncounters: o.spawns ?? true,
    start: { phase: 'NIGHT' },
  });

const drain = (g: Generator<void, number, undefined>) => {
  let steps = 0;
  for (;;) {
    const r = g.next();
    if (r.done) return { built: r.value, steps };
    steps++;
  }
};

describe('the grid around camp, built while loading (#377)', () => {
  it('covers camp out to the wave’s farthest spawn, one chunk a step, before the first tick', () => {
    const sim = night();
    expect(sim.tick).toBe(0);
    const { built, steps } = drain(sim.prebuildNav());
    expect(built).toBeGreaterThan(20);
    expect(steps).toBe(built);
    expect(sim.aiCost().navChunks).toBe(built);
    // A second run builds nothing more.
    expect(drain(sim.prebuildNav()).built).toBe(0);
  });

  it('every chunk reaching the wave’s farthest spawn is built; the grid stays lazy beyond', () => {
    const grid = new NavGrid({
      obstacles: new FootprintIndex([]),
      ground: null,
      cell: DEFAULT_AI.navCell,
      chunkCells: DEFAULT_AI.navChunkCells,
      clearance: DEFAULT_AI.navClearance,
      maxSlope: DEFAULT_AI.navMaxSlope,
    });
    drain(grid.buildAround(0, 0, REACH));
    for (let a = 0; a < 360; a += 15) {
      const r = (a * Math.PI) / 180;
      expect(grid.builtAt(Math.cos(r) * REACH, Math.sin(r) * REACH)).toBe(true);
      expect(grid.builtAt(Math.cos(r) * (REACH - 40), Math.sin(r) * (REACH - 40))).toBe(true);
    }
    const size = DEFAULT_AI.navCell * DEFAULT_AI.navChunkCells;
    expect(grid.builtAt(REACH + size * 1.5, 0)).toBe(false);
    expect(grid.builtAt(REACH, REACH)).toBe(false); // the disc's corner
  });

  it('builds exactly the chunks the lazy grid builds', () => {
    const o = {
      obstacles: new FootprintIndex(
        [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({
          shape: { type: 'CYLINDER' as const, halfHeight: 4, radius: 0.4 + i * 0.1 },
          position: { x: -40 + i * 11.3, y: 4, z: 30 - i * 7.7 },
        })),
      ),
      ground: {
        waterDepthAt: (x: number, z: number) => Math.max(0, Math.sin(x * 0.1) * Math.cos(z * 0.13)),
        slopeAt: (x: number, z: number) => Math.abs(Math.sin((x + z) * 0.05)) * 1.3,
        isInBounds: (x: number, z: number) => Math.hypot(x, z) < 90,
      },
      cell: DEFAULT_AI.navCell,
      chunkCells: DEFAULT_AI.navChunkCells,
      clearance: DEFAULT_AI.navClearance,
      maxSlope: DEFAULT_AI.navMaxSlope,
    };
    const pre = new NavGrid(o);
    const lazy = new NavGrid(o);
    drain(pre.buildAround(3, -2, 70));
    const built = pre.builtChunks;
    for (let cz = -140; cz < 140; cz++) {
      for (let cx = -140; cx < 140; cx++) {
        if (!pre.builtAt((cx + 0.5) * o.cell, (cz + 0.5) * o.cell)) continue;
        expect(pre.value(cx, cz)).toBe(lazy.value(cx, cz));
      }
    }
    expect(pre.builtChunks).toBe(built); // comparing built nothing new
    expect(lazy.builtChunks).toBe(built);
  });

  it('the first enemies’ tick builds no grid, and the game plays the same as without it', () => {
    const play = (prebuild: boolean) => {
      const sim = night();
      sim.addPlayer('p', { displayName: 'P' });
      if (prebuild) drain(sim.prebuildNav());
      const before = sim.aiCost().navChunks;
      let firstEnemies = -1;
      let builtThen = -1;
      for (let i = 0; i < 400; i++) {
        const chunks = sim.aiCost().navChunks;
        sim.tickOnce();
        sim.events.drain();
        if (firstEnemies < 0 && sim.aiCost().enemies > 0) {
          firstEnemies = sim.tick;
          builtThen = sim.aiCost().navChunks - chunks;
        }
      }
      return { before, firstEnemies, builtThen, state: JSON.stringify(sim.snapshot()) };
    };
    const pre = play(true);
    const lazy = play(false);
    expect(pre.firstEnemies).toBeGreaterThan(0);
    expect(pre.builtThen).toBe(0);
    expect(lazy.builtThen).toBeGreaterThan(0); // what loading saves that tick
    expect(pre.state).toBe(lazy.state);
  });

  it('builds nothing in a game where no enemy can spawn', () => {
    const sim = night({ spawns: false });
    expect(drain(sim.prebuildNav()).built).toBe(0);
  });
});
