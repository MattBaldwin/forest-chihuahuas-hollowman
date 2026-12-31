import { loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { startStateForScenario } from '../src/start/start-state';

/*
 * The crew supports, its owner leads (#465, the supervisor's balance limits): against one
 * Hollowed by day, the midway and endgame starts' own crews (kit, passives and all) do 35 to 45 %
 * of the damage, and land the first blow in at most 3 fights of 10. The owner walks up and swings
 * a light attack every 0.3 s once within 1.6 m. Flat ground, away from the camp fire.
 */

const CONTENT = loadGameContent();
const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);

/** One fight, seed `n`: who did what share of the damage, and who struck first. */
function fight(scenario: string, n: number) {
  const sim = createSim({
    seed: `crew-supports-${n}`,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start: startStateForScenario(CONTENT, scenario, 'a', { crew: true })!,
    crewInWorld: true,
  });
  sim.addPlayer('a', { displayName: 'A' });
  const m0 = sim.getPlayerMotion('a')!;
  sim.setPlayerMotion('a', { ...m0, x: 60, z: 10, yaw: 0, vx: 0, vy: 0, vz: 0 });
  let seq = 0;
  const step = (moveY: number, yaw: number, buttons: number) => {
    sim.applyInput('a', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY,
      yaw,
      pitch: 0,
      buttons,
    });
    sim.tickOnce();
    return sim.events.drain() as SimEvent[];
  };
  // The crew comes out and takes its places.
  for (let i = 0; i < ticks(3); i++) step(0, 0, 0);
  const crew = new Set(sim.crewBodies().map((b) => b.eid));
  const me = sim.playerEntity('a')!;
  // 5 to 9 m ahead, round a circle by the seed.
  const a = (n * 2 * Math.PI) / 10;
  const h = sim.spawnEnemy(
    'enemy.hollowed',
    { x: 60 + Math.sin(a) * 2, z: 3 - Math.cos(a) * 2 },
    0,
  );
  const done = { owner: 0, crew: 0 };
  let first: 'owner' | 'crew' | null = null;
  for (let t = 0; t < ticks(60) && (sim.getCombatant(h)?.health ?? 0) > 0; t++) {
    const snap = sim.snapshot().entities;
    const p = snap[me]?.transform;
    const e = snap[h]?.transform;
    let moveY = 0;
    let yaw = 0;
    let buttons = 0;
    if (p && e) {
      yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z));
      if (Math.hypot(e.x - p.x, e.z - p.z) > 1.6) moveY = 1;
      else if (t % 6 === 0) buttons = INPUT_BUTTON.ATTACK_LIGHT;
    }
    for (const ev of step(moveY, yaw, buttons)) {
      if (ev.type !== 'ENTITY_DAMAGED' || ev.entityId !== h || ev.amount <= 0) continue;
      const who =
        ev.sourceId === me
          ? 'owner'
          : ev.sourceId !== null && crew.has(ev.sourceId)
            ? 'crew'
            : null;
      if (!who) continue;
      done[who] += ev.amount;
      first ??= who;
    }
  }
  expect(sim.getCombatant(h)?.health ?? 0).toBe(0);
  return { share: done.crew / (done.crew + done.owner), first };
}

describe('the crew supports, its owner leads (#465)', () => {
  for (const scenario of ['start-scenario.midway', 'start-scenario.endgame']) {
    it(`${scenario}: 35 to 45 % of the damage, first in at most 3 fights of 10`, () => {
      const fights = Array.from({ length: 10 }, (_, n) => fight(scenario, n));
      const share = fights.reduce((s, f) => s + f.share, 0) / fights.length;
      expect(share).toBeGreaterThanOrEqual(0.35);
      expect(share).toBeLessThanOrEqual(0.45);
      expect(fights.filter((f) => f.first === 'crew').length).toBeLessThanOrEqual(3);
    });
  }
});
