import { EnemyType, SessionPresetType, loadGameContent } from '@fch/content';
import { SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import type { PlayerStartState } from '../src/start/start-state';

/*
 * The warning (#465, slice 3): a crew member growls toward a threat it perceives that its owner
 * cannot see: the way to it and how near it is to them, to its owner only, now and then. Real
 * content (the Hollowed made to stand still, so what is hidden stays hidden), flat ground, by day,
 * away from the camp fire. Owner `a` looks along -Z.
 */

const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);
type Growl = Extract<SimEvent, { type: 'CREW_GROWLED' }>;

/** The game's content with the Hollowed rooted to the spot, and the growl's reach if given. */
function stillHollowed(reach?: number) {
  const content = loadGameContent();
  if (reach !== undefined)
    for (const p of content.all(SessionPresetType))
      (p.chihuahuaEncounters.crew.inWorld.growl as { reach: number }).reach = reach;
  const h = content.require(EnemyType, 'enemy.hollowed') as { walkSpeed: number; runSpeed: number };
  h.walkSpeed = 0.001;
  h.runSpeed = 0.001;
  return content;
}

/** Players by id with the crew given, 40 m apart along x, 60 m from the camp fire. */
function room(crews: Record<string, readonly string[]>, reach?: number) {
  const players: Record<string, PlayerStartState> = {};
  for (const [id, crew] of Object.entries(crews)) players[id] = { crew };
  const sim = createSim({
    seed: 'crew-growl',
    mode: 'MULTIPLAYER',
    content: stillHollowed(reach),
    staticWorld: FLAT_GROUND,
    start: { players },
    crewInWorld: true,
  });
  const ids = Object.keys(crews);
  ids.forEach((id, i) => {
    sim.addPlayer(id, { displayName: id.toUpperCase() });
    const m = sim.getPlayerMotion(id)!;
    sim.setPlayerMotion(id, { ...m, x: 60 + i * 40, z: 10, vx: 0, vy: 0, vz: 0 });
  });
  const events: SimEvent[] = [...sim.events.drain()];
  const seq: Record<string, number> = {};
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      for (const id of ids) {
        seq[id] = (seq[id] ?? 0) + 1;
        sim.applyInput(id, {
          seq: seq[id],
          tick: sim.tick + 1,
          moveX: 0,
          moveY: 0,
          yaw: 0,
          pitch: 0,
          buttons: 0,
        });
      }
      sim.tickOnce();
      events.push(...sim.events.drain());
    }
  };
  const growls = () => events.filter((e): e is Growl => e.type === 'CREW_GROWLED');
  const at = (eid: number) => sim.snapshot().entities[eid]!.transform;
  return { sim, run, events, growls, at };
}

describe('a crew member growls toward what its owner cannot see (#465)', () => {
  it('beside and behind its owner, out of their view: toward it, by its strength, to its owner only, now and then, on its own ticks', () => {
    const r = room({ a: ['chihuahua.hush', 'chihuahua.burr'], b: [] });
    r.run(2);
    const crew = r.sim.crewBodies();
    expect(crew).toHaveLength(2);
    // 11 m to the side and 3 m behind: 77° off their look from the cone's tip (60° shows).
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: 71, z: 13 }, 0);
    r.run(ticks(7));
    const growls = r.growls();
    expect(growls.length).toBeGreaterThan(0);
    const gap = Math.hypot(11, 3);
    for (const g of growls) {
      expect(g.audience).toBe('a');
      const member = crew.find((m) => m.eid === g.entityId)!;
      expect(member.instanceId).toBe(g.instanceId);
      expect(g.threat).toBe(h);
      // The way from the member, where it stood then, to the threat: about +X (it barely moves).
      expect(Math.hypot(g.dx, g.dz)).toBeCloseTo(1, 6);
      expect(g.dx).toBeGreaterThan(0.85);
      expect(g.strength).toBeCloseTo(1 - gap / 30, 1);
      // Members look on staggered ticks.
      expect((g.tick + g.entityId) % 5).toBe(0);
    }
    // At most once in three seconds each: in 7 s, at most three each.
    for (const m of crew) {
      const own = growls.filter((g) => g.entityId === m.eid).map((g) => g.tick);
      expect(own.length).toBeLessThanOrEqual(3);
      for (let i = 1; i < own.length; i++)
        expect(own[i]! - own[i - 1]!).toBeGreaterThanOrEqual(ticks(3));
    }
    // The scout sees 30 m: it growls, and again while the threat stays hidden.
    const hush = crew.find((m) => m.chihuahuaId === 'chihuahua.hush')!;
    expect(growls.filter((g) => g.entityId === hush.eid).length).toBeGreaterThanOrEqual(2);
    expect(r.sim.getAi(hush.eid)?.awareness[h] ?? 0).toBeGreaterThan(0);
  });

  it('never at a threat its owner can see', () => {
    const r = room({ a: ['chihuahua.hush'] });
    r.run(2);
    const [hush] = r.sim.crewBodies();
    // 14 m straight ahead of them, by day.
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: -4 }, Math.PI);
    let alert = 0;
    for (let i = 0; i < ticks(6); i++) {
      r.run(1);
      if ((r.sim.getAi(hush!.eid)?.awareness[h] ?? 0) >= 0.8) alert++;
    }
    // It knows the threat is there, and says nothing: its owner sees it too.
    expect(alert).toBeGreaterThan(ticks(3));
    expect(r.growls()).toHaveLength(0);
  });

  it('nothing with no threat, and nothing beyond its reach from the owner', () => {
    const near = (reach: number) => {
      const r = room({ a: ['chihuahua.hush'] }, reach);
      r.run(ticks(3));
      expect(r.growls()).toHaveLength(0);
      // 18 m to the side and 3 m behind, out of their view; the scout sees 30 m.
      const h = r.sim.spawnEnemy('enemy.hollowed', { x: 78, z: 13 }, 0);
      r.run(ticks(4));
      const [hush] = r.sim.crewBodies();
      expect(r.sim.getAi(hush!.eid)?.awareness[h] ?? 0).toBeGreaterThan(0.8);
      return r.growls().length;
    };
    expect(near(30)).toBeGreaterThan(0);
    expect(near(15)).toBe(0);
  });
});
