import { loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { startStateForScenario } from '../src/start/start-state';

/*
 * The crew supports, its owner leads (#465, the supervisor's balance limits): against one
 * Hollowed by day, the midway and endgame starts' own crews (kit, passives and all) do 30 to 50 %
 * of the damage with an owner who plays like a person, and land the first blow in at most 5
 * fights of 10 (3 with one who never misses). Flat ground, away from the camp fire. The owners:
 * - `human`: walks up, swings 0.6 s after the foe is within 1.6 m, then 0.4 s after each attack is
 *   over; every fourth swing goes 90 degrees wide (a miss); no dodging. The share is tuned on it.
 * - `perfect`: swings every 0.3 s once within 1.6 m and never misses. It does far more than a
 *   person, so its crew's share is lower; its floor is 20 %, which only says the crew still counts.
 * - `still`: stands still and never swings.
 */

const CONTENT = loadGameContent();
const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);

/** One fight, seed `n`: who did what share of the damage, and who struck first. */
type Owner = 'human' | 'perfect' | 'still';

function fight(scenario: string, n: number, owner: Owner = 'human') {
  const still = owner === 'still';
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
  // The whole crew let go: the foe's health then, and what did it (the first of the owner's blow, a
  // blow on the owner, or else the time the foe spent close and going for the owner).
  let released: { health: number; by: 'blow' | 'struck' | 'close' } | null = null;
  let hit: 'blow' | 'struck' | null = null;
  // Members that hurt the foe before the crew was let go: only one it went for may.
  const early = new Set<number>();
  // The human owner: the tick it came within reach, and the tick it may swing again.
  let reachSince = -1;
  let nextAt = -1;
  let swings = 0;
  for (let t = 0; t < ticks(60) && (sim.getCombatant(h)?.health ?? 0) > 0; t++) {
    const snap = sim.snapshot().entities;
    const p = snap[me]?.transform;
    const e = snap[h]?.transform;
    let moveY = 0;
    let yaw = 0;
    let buttons = 0;
    if (p && e && !still) {
      yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z));
      if (Math.hypot(e.x - p.x, e.z - p.z) > 1.6) {
        moveY = 1;
        reachSince = -1;
      } else if (owner === 'perfect') {
        if (t % 6 === 0) buttons = INPUT_BUTTON.ATTACK_LIGHT;
      } else {
        if (reachSince < 0) reachSince = t;
        if (t - reachSince >= ticks(0.6) && t >= nextAt) {
          buttons = INPUT_BUTTON.ATTACK_LIGHT;
          if (++swings % 4 === 0) yaw += Math.PI / 2;
          // Until its attack starts; then until 0.4 s after it is over.
          nextAt = t + ticks(1);
        }
      }
    }
    const health = sim.getCombatant(h)?.health ?? 0;
    for (const ev of step(moveY, yaw, buttons)) {
      if (ev.type === 'ATTACK_STARTED' && ev.entityId === me)
        nextAt = t + ticks((ev.windupMs + ev.activeMs + ev.recoveryMs) / 1000 + 0.4);
      if (ev.type === 'ENTITY_DAMAGED' && ev.entityId === me && ev.sourceId === h) hit ??= 'struck';
      if (ev.type !== 'ENTITY_DAMAGED' || ev.entityId !== h || ev.amount <= 0) continue;
      if (ev.sourceId === me) hit ??= 'blow';
      const who =
        ev.sourceId === me
          ? 'owner'
          : ev.sourceId !== null && crew.has(ev.sourceId)
            ? 'crew'
            : null;
      if (!who) continue;
      done[who] += ev.amount;
      first ??= who;
      if (who === 'crew' && !released) early.add(ev.sourceId as number);
    }
    // Released: at the owner's blow or a blow on them (every member then), or once more than the
    // one member a foe struck is in on it (the time close at the owner ran out).
    const inOnIt = [...crew].filter((m) => {
      const ai = sim.getAi(m);
      return !!ai && (ai.state === 'CHASE' || ai.state === 'ATTACK') && ai.target === h;
    }).length;
    if (!released && (hit !== null || inOnIt >= 2)) released = { health, by: hit ?? 'close' };
  }
  if (!still) expect(sim.getCombatant(h)?.health ?? 0).toBe(0);
  const max = sim.getCombatant(h)?.healthMax ?? 1;
  return {
    share: done.crew / (done.crew + done.owner),
    first,
    released,
    max,
    early: early.size,
    end: sim.getCombatant(h)?.health ?? 0,
    secs: sim.tick,
  };
}

describe('the crew supports, its owner leads (#465)', () => {
  for (const scenario of ['start-scenario.midway', 'start-scenario.endgame']) {
    it(`${scenario}: a human owner: 30 to 50 % of the damage, first in at most 5 fights of 10`, () => {
      const fights = Array.from({ length: 10 }, (_, n) => fight(scenario, n));
      const share = fights.reduce((s, f) => s + f.share, 0) / fights.length;
      expect(share).toBeGreaterThanOrEqual(0.3);
      expect(share).toBeLessThanOrEqual(0.5);
      expect(fights.filter((f) => f.first === 'crew').length).toBeLessThanOrEqual(5);
      // Released by its owner's blow: the foe still has at least half its health.
      for (const f of fights) expect(f.released!.health).toBeGreaterThanOrEqual(f.max / 2);
    });

    it(`${scenario}: an owner who never misses: 20 to 45 % of the damage, first in at most 3 fights of 10`, () => {
      const fights = Array.from({ length: 10 }, (_, n) => fight(scenario, n, 'perfect'));
      const share = fights.reduce((s, f) => s + f.share, 0) / fights.length;
      expect(share).toBeGreaterThanOrEqual(0.2);
      expect(share).toBeLessThanOrEqual(0.45);
      expect(fights.filter((f) => f.first === 'crew').length).toBeLessThanOrEqual(3);
      // Released by its owner's blow: the foe still has at least half its health.
      for (const f of fights) expect(f.released!.health).toBeGreaterThanOrEqual(f.max / 2);
    });

    // One fight per case (ten in all), so a slow machine runs each in time.
    it.each(Array.from({ length: 10 }, (_, n) => n))(
      `${scenario}: its owner stands still: one member at most fights the foe until the crew is let go (a blow on its owner, or close at them too long), and then the foe has half its health or more (fight %i)`,
      (n) => {
        const f = fight(scenario, n, 'still');
        expect(f.early).toBeLessThanOrEqual(1);
        if (f.released) expect(f.released.by).not.toBe('blow');
        if (f.released) expect(f.released.health).toBeGreaterThanOrEqual(f.max / 2);
      },
    );
  }
});
