import type { InputCommand } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { DEFAULT_OBSERVATION } from '../src/observation/observation';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * Who is looking at what (#45): each tick, the players observing each observable entity, from
 * every connected player's look direction and the sim's stated field of view, through static
 * scenery, within the entity's range, and (beyond the dark view range) only where it is lit.
 */

/** Yaw facing from `from` towards `to` (sim convention: 0 faces -Z). */
const facing = (from: { x: number; z: number }, to: { x: number; z: number }) =>
  Math.atan2(-(to.x - from.x), -(to.z - from.z));

function room(o: { world?: StaticWorldData; night?: boolean; players?: string[] } = {}) {
  const sim = createSim({
    seed: 'observation',
    mode: 'MULTIPLAYER',
    staticWorld: o.world ?? FLAT_GROUND,
    config: o.night ? { light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } } } : undefined,
  });
  const ids = o.players ?? ['a'];
  for (const id of ids) {
    sim.addPlayer(id, { displayName: id });
    // These scenes are written for players in the dark: switch the flashlight (on from the start, #375) off.
    sim.handleIntent(id, { type: 'TOGGLE_FLASHLIGHT', on: false });
  }
  const look = new Map<string, { yaw: number; pitch: number }>(
    ids.map((id) => [id, { yaw: 0, pitch: 0 }]),
  );
  let seq = 0;
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      seq++;
      for (const [id, l] of look) {
        const cmd: InputCommand = {
          seq,
          tick: sim.tick + 1,
          moveX: 0,
          moveY: 0,
          yaw: l.yaw,
          pitch: l.pitch,
          buttons: 0,
        };
        sim.applyInput(id, cmd);
      }
      sim.tickOnce();
      sim.events.drain();
    }
  };
  step(5);
  const place = (id: string, x: number, z: number) =>
    sim.setPlayerMotion(id, { ...sim.getPlayerMotion(id)!, x, y: 0, z, vx: 0, vy: 0, vz: 0 });
  /** An observable stand-in: a training target with its centre 1 m up. */
  const thing = (x: number, z: number, range?: number) => {
    const eid = sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x, y: 0, z },
      healthMax: 50,
    });
    sim.observe(eid, { height: 1, ...(range !== undefined ? { range } : {}) });
    return eid;
  };
  const turn = (id: string, yaw: number, pitch = 0) => look.set(id, { yaw, pitch });
  return { sim, step, place, thing, turn };
}

describe('observed by any player (#45)', () => {
  it('follows who looks at it, player by player', () => {
    const r = room({ players: ['a', 'b'] });
    r.place('a', 0, 0);
    r.place('b', 10, 0);
    const it = r.thing(0, -20);
    // A faces it; B faces away.
    r.turn('a', 0);
    r.turn('b', Math.PI);
    r.step(2);
    expect(r.sim.observedBy(it)).toEqual(['a']);
    // A turns away: nobody.
    r.turn('a', Math.PI);
    r.step();
    expect(r.sim.observedBy(it)).toEqual([]);
    // B turns to it: B.
    r.turn('b', facing({ x: 10, z: 0 }, { x: 0, z: -20 }));
    r.step();
    expect(r.sim.observedBy(it)).toEqual(['b']);
    // Both.
    r.turn('a', 0);
    r.step();
    expect(r.sim.observedBy(it)).toEqual(['a', 'b']);
    // A player who leaves stops observing.
    r.sim.removePlayer('b');
    r.step();
    expect(r.sim.observedBy(it)).toEqual(['a']);
  });

  it('updates the same tick a player turns, before the AI reads it', () => {
    const r = room();
    r.place('a', 0, 0);
    const it = r.thing(0, -20);
    r.turn('a', Math.PI);
    r.step(2);
    expect(r.sim.observedBy(it)).toEqual([]);
    r.turn('a', 0);
    r.step(1);
    expect(r.sim.observedBy(it)).toEqual(['a']);
  });

  it('is not seen through a wall, a rock or a trunk', () => {
    const r = room({
      world: {
        ...FLAT_GROUND,
        primitives: [
          {
            shape: { type: 'BOX', halfExtents: { x: 3, y: 3, z: 0.2 } },
            position: { x: 0, y: 3, z: -10 },
          },
        ],
      },
    });
    r.place('a', 0, 0);
    const hidden = r.thing(0, -20);
    const inOpen = r.thing(8, -20);
    r.turn('a', 0);
    r.step(2);
    expect(r.sim.observedBy(hidden)).toEqual([]);
    expect(r.sim.observedBy(inOpen)).toEqual(['a']);
  });

  it('is seen only within its own range', () => {
    const r = room();
    r.place('a', 0, 0);
    const far = r.thing(0, -20, 10);
    const near = r.thing(3, -8, 10);
    const beyondEveryone = r.thing(-3, -(DEFAULT_OBSERVATION.maxRange + 5));
    r.turn('a', 0);
    r.step(2);
    expect(r.sim.observedBy(far)).toEqual([]);
    expect(r.sim.observedBy(near)).toEqual(['a']);
    expect(r.sim.observedBy(beyondEveryone)).toEqual([]);
  });

  it('follows where a player looks up and down, not only round', () => {
    const r = room();
    r.place('a', 0, 0);
    const ahead = r.thing(0, -40);
    r.turn('a', 0, -1.4); // looking at their feet
    r.step(2);
    expect(r.sim.observedBy(ahead)).toEqual([]);
    r.turn('a', 0, 0);
    r.step();
    expect(r.sim.observedBy(ahead)).toEqual(['a']);
  });

  it('sees what the camera behind the player shows: just behind them, not far behind', () => {
    const r = room();
    r.place('a', 0, 0);
    const justBehind = r.thing(0, 3);
    const farBehind = r.thing(0, 15);
    r.turn('a', 0);
    r.step(2);
    expect(r.sim.observedBy(justBehind)).toEqual(['a']);
    expect(r.sim.observedBy(farBehind)).toEqual([]);
  });

  it('in the dark: near is seen, far only in light (a flashlight on it)', () => {
    const r = room({ night: true });
    r.place('a', 0, 0);
    const near = r.thing(2, -8);
    const far = r.thing(0, -15);
    r.turn('a', 0);
    r.step(2);
    expect(r.sim.observedBy(near)).toEqual(['a']);
    expect(r.sim.observedBy(far)).toEqual([]);
    // The flashlight on it: seen.
    expect(r.sim.handleIntent('a', { type: 'TOGGLE_FLASHLIGHT', on: true })).toEqual({ ok: true });
    r.step(2);
    expect(r.sim.observedBy(far)).toEqual(['a']);
    // The same distance by day: seen.
    const day = room();
    day.place('a', 0, 0);
    const dayFar = day.thing(0, -15);
    day.step(2);
    expect(day.sim.observedBy(dayFar)).toEqual(['a']);
  });

  it('stays cheap for 10 players and dozens of observables: far ones are never tested', () => {
    const players = Array.from({ length: 10 }, (_, i) => `p${i}`);
    const r = room({ players });
    players.forEach((id, i) => r.place(id, (i % 5) * 3, Math.floor(i / 5) * 3));
    const near: number[] = [];
    for (let i = 0; i < 30; i++)
      near.push(r.thing(-20 + (i % 10) * 4, -10 - Math.floor(i / 10) * 8));
    // 30 more, far out of everyone's range (each in its own region of the world).
    for (let i = 0; i < 30; i++) r.thing(400 + (i % 6) * 40, 400 + Math.floor(i / 6) * 40);
    r.step(2);
    const { pairs } = r.sim.observationCost();
    expect(pairs).toBeGreaterThan(0);
    // Only the 30 near ones are within any player's cells.
    expect(pairs).toBeLessThanOrEqual(players.length * near.length);
    expect(near.some((eid) => r.sim.observedBy(eid).length > 0)).toBe(true);
  });
});
