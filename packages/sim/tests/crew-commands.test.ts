import { loadGameContent } from '@fch/content';
import { SERVER_TICK_HZ, type CrewState, type Intent, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { COMMANDED_LEASH, PACED_WITHIN } from '../src/ai/brain';
import { CAMP_PLACE, HOLD_RADIUS } from '../src/chihuahua/companions';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type SimOptions } from '../src/sim';
import type { PlayerStartState } from '../src/start/start-state';

/*
 * Commanding the crew (#465): `CREW_COMMAND` for the whole party or one member. HOLD keeps it where
 * it stood, FOLLOW brings it back, ATTACK_TARGET sends it at a foe its owner sees, RETURN_TO_CAMP
 * walks it to the fire where it guards (GUARD_CAMP). A refused command changes nothing, and only its
 * sender hears of it. Real content, flat ground.
 */

const CONTENT = loadGameContent();
const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);
const FOUR = ['chihuahua.standard', 'chihuahua.mohawk', 'chihuahua.puddle', 'chihuahua.moss'];

function room(crews: Record<string, readonly string[]>, extra: Partial<SimOptions> = {}) {
  const players: Record<string, PlayerStartState> = {};
  for (const [id, crew] of Object.entries(crews)) players[id] = { crew };
  const sim = createSim({
    seed: 'crew-commands',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start: { players },
    crewInWorld: true,
    ...extra,
  });
  const ids = Object.keys(crews);
  ids.forEach((id, i) => {
    sim.addPlayer(id, { displayName: id.toUpperCase() });
    const m = sim.getPlayerMotion(id)!;
    sim.setPlayerMotion(id, { ...m, x: 60 + i * 40, z: 10, yaw: 0, vx: 0, vy: 0, vz: 0 });
  });
  const events: SimEvent[] = [...sim.events.drain()];
  /** What each player does with their stick: forward (−z at yaw 0) or still. */
  const moves: Record<string, { moveY: number; yaw: number }> = {};
  const seq: Record<string, number> = {};
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      for (const id of ids) {
        seq[id] = (seq[id] ?? 0) + 1;
        const mv = moves[id] ?? { moveY: 0, yaw: 0 };
        sim.applyInput(id, {
          seq: seq[id],
          tick: sim.tick + 1,
          moveX: 0,
          moveY: mv.moveY,
          yaw: mv.yaw,
          pitch: 0,
          buttons: 0,
        });
      }
      sim.tickOnce();
      events.push(...sim.events.drain());
    }
  };
  const command = (id: string, state: CrewState, more: Partial<Intent> = {}) =>
    sim.handleIntent(id, { type: 'CREW_COMMAND', state, ...more } as Intent);
  const where = (eid: number) => {
    const t = sim.snapshot().entities[eid]?.transform;
    return t ? { x: t.x, z: t.z } : null;
  };
  const gap = (a: { x: number; z: number }, b: { x: number; z: number }) =>
    Math.hypot(a.x - b.x, a.z - b.z);
  const owner = (id: string) => where(sim.playerEntity(id)!)!;
  const bodies = (id: string) => sim.crewBodies().filter((b) => b.owner === id);
  return { sim, run, events, moves, command, where, gap, owner, bodies };
}

describe('commanding the crew (#465)', () => {
  it('HOLD, the whole party: each stays where it stood while its owner walks off, not placed back; FOLLOW brings them back', () => {
    const r = room({ a: FOUR });
    r.run(ticks(2));
    const stood = new Map(r.bodies('a').map((b) => [b.eid, r.where(b.eid)!]));
    expect(r.command('a', 'HOLD')).toEqual({ ok: true });
    expect(r.bodies('a').every((b) => b.state === 'HOLD')).toBe(true);
    // Everyone is told what it does now, in the next tick.
    r.run(1);
    const told = r.events.filter((e) => e.type === 'CREW_MEMBERS').at(-1);
    expect(told?.type === 'CREW_MEMBERS' && told.members.every((m) => m.state === 'HOLD')).toBe(
      true,
    );
    // The owner walks 30 m off: well past where a follower is placed back.
    r.moves.a = { moveY: 1, yaw: 0 };
    r.run(ticks(8));
    r.moves.a = { moveY: 0, yaw: 0 };
    r.run(ticks(2));
    expect(r.gap(r.owner('a'), { x: 60, z: 10 })).toBeGreaterThan(25);
    for (const b of r.bodies('a')) {
      expect(r.gap(r.where(b.eid)!, stood.get(b.eid)!)).toBeLessThan(1.5);
    }
    expect(r.command('a', 'FOLLOW')).toEqual({ ok: true });
    r.run(ticks(8));
    for (const b of r.bodies('a')) {
      expect(b.state).toBe('FOLLOW');
      expect(r.gap(r.where(b.eid)!, r.owner('a'))).toBeLessThan(6);
    }
  });

  it('HOLD, one member: it stays, the others go with their owner', () => {
    const r = room({ a: FOUR });
    r.run(ticks(2));
    const [held, ...rest] = r.bodies('a');
    const stood = r.where(held!.eid)!;
    expect(r.command('a', 'HOLD', { instanceId: held!.instanceId })).toEqual({ ok: true });
    r.moves.a = { moveY: 1, yaw: 0 };
    r.run(ticks(8));
    r.moves.a = { moveY: 0, yaw: 0 };
    r.run(ticks(3));
    expect(r.gap(r.where(held!.eid)!, stood)).toBeLessThan(1.5);
    expect(r.bodies('a').find((b) => b.eid === held!.eid)?.state).toBe('HOLD');
    for (const b of rest) {
      expect(r.bodies('a').find((x) => x.eid === b.eid)?.state).toBe('FOLLOW');
      expect(r.gap(r.where(b.eid)!, r.owner('a'))).toBeLessThan(6);
    }
  });

  it('HOLD: it takes on a foe that comes near where it holds, and not one farther off', () => {
    const r = room({ a: ['chihuahua.standard'] });
    r.run(ticks(2));
    const [m] = r.bodies('a');
    const at = r.where(m!.eid)!;
    r.command('a', 'HOLD');
    // The owner walks away, so the foe is not near them.
    r.moves.a = { moveY: 1, yaw: 0 };
    r.run(ticks(6));
    r.moves.a = { moveY: 0, yaw: 0 };
    // A foe well beyond its ground: it stays.
    const far = r.sim.spawnEnemy('enemy.hollowed', { x: at.x + HOLD_RADIUS + 12, z: at.z }, 0);
    r.run(ticks(3));
    expect(r.gap(r.where(m!.eid)!, at)).toBeLessThan(1.5);
    expect(r.sim.getAi(m!.eid)?.target ?? null).not.toBe(far);
    // One on its ground: it goes for it and wounds it, not waiting on its owner.
    const near = r.sim.spawnEnemy('enemy.hollowed', { x: at.x + 2.5, z: at.z }, 0);
    r.run(ticks(6));
    expect(
      r.events.some(
        (e) =>
          e.type === 'ENTITY_DAMAGED' &&
          e.entityId === near &&
          e.sourceId === m!.eid &&
          e.amount > 0,
      ),
    ).toBe(true);
  });

  it('ATTACK_TARGET, one member: it goes for the foe its owner sees and wounds it; the others stay by their owner; the foe beaten, it follows again', () => {
    const r = room({ a: FOUR });
    r.run(ticks(2));
    const [sent, ...rest] = r.bodies('a');
    // In front of the owner (yaw 0 looks along −z), 14 m off: seen, not on anyone yet, and farther
    // than PACED_WITHIN, so the member bites as it can (the near case is the next test).
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: -4 }, 0);
    r.run(1);
    expect(r.command('a', 'ATTACK_TARGET', { instanceId: sent!.instanceId, target: h })).toEqual({
      ok: true,
    });
    expect(r.bodies('a').find((b) => b.eid === sent!.eid)?.state).toBe('ATTACK_TARGET');
    r.run(ticks(4));
    expect(r.sim.getAi(sent!.eid)?.target).toBe(h);
    expect(
      r.events.some(
        (e) =>
          e.type === 'ENTITY_DAMAGED' &&
          e.entityId === h &&
          e.sourceId === sent!.eid &&
          e.amount > 0,
      ),
    ).toBe(true);
    for (const b of rest) expect(r.bodies('a').find((x) => x.eid === b.eid)?.state).toBe('FOLLOW');
    // Beaten (or gone): the command has run its course.
    r.sim.despawnCombatant(h);
    r.run(2);
    expect(r.bodies('a').find((b) => b.eid === sent!.eid)?.state).toBe('FOLLOW');
  });

  it('ATTACK_TARGET with its owner near the foe: it keeps his pace, no bite before an opening; with him farther off it bites as it can', () => {
    const bitten = (near: boolean) => {
      const r = room({ a: ['chihuahua.standard'] });
      r.run(ticks(2));
      const [sent] = r.bodies('a');
      // Ahead of the owner: within PACED_WITHIN of him, or well beyond it.
      const gap = near ? PACED_WITHIN - 3 : PACED_WITHIN + 4;
      const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 10 - gap }, 0);
      r.run(1);
      expect(r.command('a', 'ATTACK_TARGET', { target: h })).toEqual({ ok: true });
      const from = r.events.length;
      // He never swings, and the self-opening comes only 6 s into the fight: 5 s is before it.
      r.run(ticks(5));
      return r.events
        .slice(from)
        .some(
          (e) =>
            e.type === 'ENTITY_DAMAGED' &&
            e.entityId === h &&
            e.sourceId === sent!.eid &&
            e.amount > 0,
        );
    };
    expect(bitten(true)).toBe(false);
    expect(bitten(false)).toBe(true);
  });

  it('ATTACK_TARGET at a foe past COMMANDED_LEASH from its owner: it gives it up and comes back', () => {
    const r = room({ a: ['chihuahua.standard'] });
    r.run(ticks(2));
    const [sent] = r.bodies('a');
    // Straight ahead, in view, but past the leash.
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 10 - (COMMANDED_LEASH + 6) }, 0);
    r.run(1);
    expect(r.command('a', 'ATTACK_TARGET', { target: h })).toEqual({ ok: true });
    r.run(ticks(1));
    expect(r.bodies('a')[0]!.state).toBe('FOLLOW');
    r.run(ticks(4));
    expect(r.gap(r.where(sent!.eid)!, r.owner('a'))).toBeLessThan(6);
  });

  it('ATTACK_TARGET, the whole party: every member goes for it', () => {
    const r = room({ a: FOUR });
    r.run(ticks(2));
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 1 }, 0);
    r.run(1);
    expect(r.command('a', 'ATTACK_TARGET', { target: h })).toEqual({ ok: true });
    r.run(ticks(2));
    for (const b of r.bodies('a')) {
      expect(b.state).toBe('ATTACK_TARGET');
      expect(r.sim.getAi(b.eid)?.target).toBe(h);
    }
  });

  it('refuses a target its owner cannot see, or that is no threat, and then nothing changes and nobody else hears of it', () => {
    const r = room({ a: FOUR, b: ['chihuahua.standard'] });
    r.run(ticks(2));
    const before = r.bodies('a').map((b) => b.state);
    const heard = r.events.length;
    // Far past what anyone sees.
    const unseen = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: -150 }, 0);
    // A wild chihuahua in plain view: no foe of theirs. Another player's crew member: no foe either.
    const wild = r.sim.spawnEnemy('enemy.wild-chihuahua', { x: 60, z: 4 }, 0);
    const theirs = r.bodies('b')[0]!.eid;
    r.run(1);
    const since = r.events.length;
    expect(r.command('a', 'ATTACK_TARGET', { target: unseen })).toEqual({
      ok: false,
      reason: 'NOT_SEEN',
    });
    expect(r.command('a', 'ATTACK_TARGET', { target: wild })).toEqual({
      ok: false,
      reason: 'NOT_A_THREAT',
    });
    expect(r.command('a', 'ATTACK_TARGET', { target: theirs })).toEqual({
      ok: false,
      reason: 'NOT_A_THREAT',
    });
    expect(r.command('a', 'ATTACK_TARGET')).toEqual({ ok: false, reason: 'INVALID_INTENT' });
    expect(r.command('a', 'SIT' as CrewState)).toEqual({ ok: false, reason: 'INVALID_INTENT' });
    expect(r.command('a', 'HOLD', { instanceId: 'nobody' })).toEqual({
      ok: false,
      reason: 'NO_SUCH_MEMBER',
    });
    // Without a lit fire there is no camp to go back to.
    expect(r.command('a', 'RETURN_TO_CAMP')).toEqual({ ok: false, reason: 'NO_CAMP' });
    r.run(1);
    expect(r.bodies('a').map((b) => b.state)).toEqual(before);
    // The refusal is the answer to its sender alone: no event goes out for it.
    expect(r.events.slice(since).some((e) => e.type === 'CREW_MEMBERS')).toBe(false);
    expect(heard).toBeLessThanOrEqual(since);
    // A player commands their own crew only: B's command touches B's member, never A's.
    expect(r.command('b', 'HOLD')).toEqual({ ok: true });
    expect(r.bodies('a').map((b) => b.state)).toEqual(before);
    expect(r.bodies('b')[0]!.state).toBe('HOLD');
  });

  it('RETURN_TO_CAMP: they walk to their places round the fire and guard it there (GUARD_CAMP), taking on a foe on its ground', () => {
    const r = room({ a: FOUR }, { campfireOn: true });
    const fire = r.sim.campfire!.state();
    // The owner stands 30 m from the fire.
    const m = r.sim.getPlayerMotion('a')!;
    r.sim.setPlayerMotion('a', { ...m, x: fire.x + 30, z: fire.z, vx: 0, vy: 0, vz: 0 });
    r.run(ticks(3));
    expect(r.command('a', 'RETURN_TO_CAMP')).toEqual({ ok: true });
    expect(r.bodies('a').every((b) => b.state === 'RETURN_TO_CAMP')).toBe(true);
    r.run(ticks(12));
    for (const b of r.bodies('a')) {
      expect(b.state).toBe('GUARD_CAMP');
      const d = r.gap(r.where(b.eid)!, fire);
      expect(d).toBeGreaterThan(CAMP_PLACE - 1.5);
      expect(d).toBeLessThan(CAMP_PLACE + 1.5);
    }
    // A foe walks onto the fire's ground: the guards take it on.
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: fire.x - 7, z: fire.z }, 0);
    r.run(ticks(8));
    const guards = new Set(r.bodies('a').map((b) => b.eid));
    expect(
      r.events.some(
        (e) =>
          e.type === 'ENTITY_DAMAGED' &&
          e.entityId === h &&
          guards.has(e.sourceId ?? -1) &&
          e.amount > 0,
      ),
    ).toBe(true);
  });

  it('GUARD_CAMP for one member: it goes to the fire; the rest stay with their owner', () => {
    const r = room({ a: FOUR }, { campfireOn: true });
    const fire = r.sim.campfire!.state();
    const m = r.sim.getPlayerMotion('a')!;
    r.sim.setPlayerMotion('a', { ...m, x: fire.x + 30, z: fire.z, vx: 0, vy: 0, vz: 0 });
    r.run(ticks(3));
    const [guard, ...rest] = r.bodies('a');
    expect(r.command('a', 'GUARD_CAMP', { instanceId: guard!.instanceId })).toEqual({ ok: true });
    r.run(ticks(12));
    expect(r.gap(r.where(guard!.eid)!, fire)).toBeLessThan(CAMP_PLACE + 1.5);
    expect(r.bodies('a').find((b) => b.eid === guard!.eid)?.state).toBe('GUARD_CAMP');
    for (const b of rest) expect(r.gap(r.where(b.eid)!, r.owner('a'))).toBeLessThan(6);
  });
});
