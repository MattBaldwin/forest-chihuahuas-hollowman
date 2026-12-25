import { EnemyType, loadGameContent } from '@fch/content';
import { SERVER_TICK_HZ, type InputCommand, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOVEMENT } from '../src/movement';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * The Hollowed (#46; bible → Minions: "shamble, then sprint"), run by the AI framework (#44) from
 * its content alone: a slow shamble while unaware, a sprint the moment it notices someone, a cry
 * that sends the others nearby sprinting too, and a flashlight that stops it for a moment.
 */

const CONTENT = loadGameContent();
const HOLLOWED = CONTENT.require(EnemyType, 'enemy.hollowed');
const ID = HOLLOWED.id;

/** Yaw that faces from `from` toward `to` (sim convention: 0 faces −Z). */
const facing = (from: { x: number; z: number }, to: { x: number; z: number }) =>
  Math.atan2(-(to.x - from.x), -(to.z - from.z));

function arena(o: { night?: boolean } = {}) {
  const sim = createSim({
    seed: 'hollowed',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    config: o.night ? { light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } } } : undefined,
  });
  sim.addPlayer('p', { displayName: 'P' });
  const events: SimEvent[] = [];
  let seq = 0;
  let input: Partial<InputCommand> = {};
  const step = () => {
    sim.applyInput('p', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
      ...input,
    });
    sim.tickOnce();
    events.push(...sim.events.drain());
  };
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) step();
  };
  const place = (x: number, z: number) =>
    sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x, y: 0, z, vx: 0, vy: 0, vz: 0 });
  const pos = (eid: number) => {
    const t = sim.snapshot().entities[eid]!.transform!;
    return { x: t.x, z: t.z, yaw: t.yaw };
  };
  const state = (eid: number) => sim.getAi(eid)!.state;
  /** Ground speed over the next `ticks`, m/s. */
  const speed = (eid: number, ticks: number) => {
    const a = pos(eid);
    run(ticks);
    const b = pos(eid);
    return (Math.hypot(b.x - a.x, b.z - a.z) * SERVER_TICK_HZ) / ticks;
  };
  run(5);
  place(0, 0);
  return {
    sim,
    events,
    step,
    run,
    place,
    pos,
    state,
    speed,
    setInput(i: Partial<InputCommand>) {
      input = i;
    },
  };
}

describe('the Hollowed (#46)', () => {
  it('shambles slower than a person walks, and sprints faster than a walk but not a sprint', () => {
    expect(HOLLOWED.walkSpeed).toBeLessThan(DEFAULT_MOVEMENT.walkSpeed);
    expect(HOLLOWED.runSpeed).toBeGreaterThan(DEFAULT_MOVEMENT.walkSpeed);
    expect(HOLLOWED.runSpeed).toBeLessThan(DEFAULT_MOVEMENT.sprintSpeed);
  });

  it('shambles while unaware, then sprints the moment it sees someone', () => {
    const a = arena();
    // 40 m off, beyond its sight: it does not know the player is there.
    const eid = a.sim.spawnEnemy(ID, { x: 0, z: -40 }, 0);
    let fastest = 0;
    for (let i = 0; i < 8; i++) {
      fastest = Math.max(fastest, a.speed(eid, SERVER_TICK_HZ / 2));
      expect(['IDLE', 'PATROL']).toContain(a.state(eid));
    }
    expect(fastest).toBeGreaterThan(0); // it does wander
    expect(fastest).toBeLessThanOrEqual(HOLLOWED.walkSpeed * 1.1);

    // The player steps into view, 12 m in front of it.
    const h = a.pos(eid);
    a.place(h.x - Math.sin(h.yaw) * 12, h.z - Math.cos(h.yaw) * 12);
    let ticks = 0;
    while (a.state(eid) !== 'CHASE' && ticks < 2 * SERVER_TICK_HZ) {
      a.step();
      ticks++;
    }
    expect(a.state(eid)).toBe('CHASE');
    // Within a second of seeing them: no slow build-up, it is running.
    expect(ticks).toBeLessThanOrEqual(SERVER_TICK_HZ);
    a.run(4); // gets going
    expect(a.speed(eid, 6)).toBeGreaterThan(HOLLOWED.runSpeed * 0.8);
  });

  it('calls the others near it, who sprint for the same player, and the call goes no further', () => {
    const a = arena();
    const p = { x: 0, z: 0 };
    // A sees the player; B and C stand behind A, facing away (they cannot see the player).
    const sees = a.sim.spawnEnemy(ID, { x: 0, z: -10 }, facing({ x: 0, z: -10 }, p));
    const b = a.sim.spawnEnemy(ID, { x: -3, z: -16 }, 0);
    const c = a.sim.spawnEnemy(ID, { x: 3, z: -16 }, 0);
    // Out of A's call (beyond 14 m): D. Within B's reach but not A's: E (no relaying).
    const d = a.sim.spawnEnemy(ID, { x: 8, z: -34 }, 0);
    const e = a.sim.spawnEnemy(ID, { x: -3, z: -28 }, 0);
    let ticks = 0;
    while (a.state(sees) !== 'CHASE' && ticks < 2 * SERVER_TICK_HZ) {
      a.step();
      ticks++;
    }
    expect(a.state(sees)).toBe('CHASE');
    const cries = a.events.filter(
      (ev): ev is Extract<SimEvent, { type: 'ENEMY_ALERTED' }> => ev.type === 'ENEMY_ALERTED',
    );
    expect(cries).toHaveLength(1);
    expect(cries[0]).toMatchObject({ entityId: sees, targetId: expect.any(Number) });
    expect([...cries[0]!.alerted].sort()).toEqual([b, c].sort());
    a.run(2);
    expect(a.state(b)).toBe('CHASE');
    expect(a.state(c)).toBe('CHASE');
    // They turn and sprint toward the player they never saw.
    a.run(6);
    expect(a.speed(b, 6)).toBeGreaterThan(HOLLOWED.runSpeed * 0.7);
    // The ones out of reach of the first cry stay calm: one cry, one pack.
    expect(['IDLE', 'PATROL']).toContain(a.state(d));
    expect(['IDLE', 'PATROL']).toContain(a.state(e));
    expect(a.events.filter((ev) => ev.type === 'ENEMY_ALERTED')).toHaveLength(1);
  });

  it('is stopped for a moment by a flashlight in its face, then comes on again', () => {
    const a = arena({ night: true });
    const at = { x: 0, z: -7 };
    const eid = a.sim.spawnEnemy(ID, at, facing(at, { x: 0, z: 0 }));
    a.run(2);
    expect(a.sim.handleIntent('p', { type: 'TOGGLE_FLASHLIGHT', on: true })).toEqual({ ok: true });
    let ticks = 0;
    while (a.state(eid) !== 'STUNNED' && ticks < SERVER_TICK_HZ) {
      a.step();
      ticks++;
    }
    expect(a.state(eid)).toBe('STUNNED');
    const stunned = a.pos(eid);
    a.run(Math.round((HOLLOWED.light.kind === 'STUNNED_BY' ? 1200 : 0) / (1000 / SERVER_TICK_HZ)));
    expect(a.state(eid)).toBe('STUNNED'); // held still, briefly
    const held = a.pos(eid);
    expect(Math.hypot(held.x - stunned.x, held.z - stunned.z)).toBeLessThan(0.3);
    // Then it shakes it off (immune for a while) and comes for the one holding the light.
    a.run(SERVER_TICK_HZ);
    expect(['CHASE', 'ATTACK']).toContain(a.state(eid));
  });
});
