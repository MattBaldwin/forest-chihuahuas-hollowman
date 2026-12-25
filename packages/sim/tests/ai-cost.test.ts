import { EnemyType, loadGameContent, worldContent } from '@fch/content';
import { INPUT_BUTTON } from '@fch/protocol';
import { generateWorld, type WorldData } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_AI } from '../src/ai/config';
import { createSim } from '../src/sim';

/*
 * What enemy AI costs a tick (#44), in work rather than wall time (which a shared CI runner makes
 * noisy): perception is staggered over ticks, rays are bounded by what each enemy could see, and
 * path searches stay inside their budget. Measured locally, 40 enemies chasing 10 players in a
 * generated world cost the AI systems about 0.3 ms a tick and the whole tick about 2.6 ms (ADR 0068).
 */

const content = loadGameContent().register([
  EnemyType.define({
    id: 'enemy.test-hunter',
    name: 'H',
    healthMax: 60,
    model: 'models/test',
    xpTier: 1,
  }),
]);

describe('enemy AI cost (#44)', () => {
  let world: WorldData;
  beforeAll(() => {
    world = generateWorld({ seed: 'ai-cost', ...worldContent(content) });
  });

  it('keeps 40 enemies and 10 players inside the per-tick work budget', () => {
    const ENEMIES = 40;
    const PLAYERS = 10;
    const sim = createSim({ seed: 'ai-cost', mode: 'MULTIPLAYER', world, content });
    const ids = Array.from({ length: PLAYERS }, (_, i) => `p${i}`);
    for (const id of ids) sim.addPlayer(id, { displayName: id });
    const p0 = sim.getPlayerMotion('p0')!;
    for (let i = 0; i < ENEMIES; i++) {
      const a = (i / ENEMIES) * Math.PI * 2;
      const r = 15 + (i % 4) * 8;
      sim.spawnEnemy('enemy.test-hunter', {
        x: p0.x + Math.cos(a) * r,
        z: p0.z + Math.sin(a) * r,
      });
    }
    let seq = 0;
    const most = { perceptions: 0, rays: 0, pathSearches: 0, pathNodes: 0 };
    let perceptions = 0;
    const TICKS = 200;
    for (let t = 0; t < TICKS; t++) {
      for (const [k, id] of ids.entries()) {
        sim.applyInput(id, {
          seq: ++seq,
          tick: sim.tick + 1,
          moveX: 0,
          moveY: t % 80 < 40 ? 1 : 0,
          yaw: (k / PLAYERS) * 2 * Math.PI + t * 0.01,
          pitch: 0,
          buttons: t % 50 < 10 ? INPUT_BUTTON.SPRINT : 0,
        });
      }
      sim.tickOnce();
      const cost = sim.aiCost();
      for (const key of Object.keys(most) as (keyof typeof most)[]) {
        most[key] = Math.max(most[key], cost[key]);
      }
      perceptions += cost.perceptions;
    }
    const every = DEFAULT_AI.perceptionEveryTicks;
    // Each enemy perceives once every `every` ticks: a quarter of them a tick.
    expect(most.perceptions).toBeLessThanOrEqual(Math.ceil(ENEMIES / every) + 1);
    expect(perceptions).toBeLessThanOrEqual((TICKS / every + 1) * ENEMIES);
    // At most a sight ray per player in range per perceiving enemy, plus the stalker checks.
    expect(most.rays).toBeLessThanOrEqual(Math.ceil(ENEMIES / every + 1) * PLAYERS * 2);
    expect(most.pathSearches).toBeLessThanOrEqual(DEFAULT_AI.maxPathSearchesPerTick);
    expect(most.pathNodes).toBeLessThanOrEqual(
      DEFAULT_AI.maxPathSearchesPerTick * DEFAULT_AI.maxPathNodes,
    );
    // They did their job: most of them reached the players.
    let engaged = 0;
    for (let eid = 0; eid < 400; eid++) {
      const ai = sim.getAi(eid);
      if (ai && (ai.state === 'CHASE' || ai.state === 'ATTACK')) engaged++;
    }
    expect(engaged).toBeGreaterThan(ENEMIES / 2);
    sim.dispose();
  });
});
