import { EnemyType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';

/**
 * Snot Meat (#50), the real content, through the observation system (#45), the AI and the camp
 * stash (#38). By day on flat ground: no firelight unless a test lights one, and whoever faces
 * him observes him.
 */

const CONTENT = loadGameContent();
const THIEF = CONTENT.require(EnemyType, 'enemy.snot-meat').ai.thief!;
const CONTENT_LINES = THIEF.lines;

/** Yaw that faces from `a` to `b` (sim convention: yaw 0 faces -Z). */
const facing = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.atan2(-(b.x - a.x), -(b.z - a.z));
const AWAY = (y: number) => y + Math.PI;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

interface Field {
  sim: Sim;
  snot: number;
  /** Players' yaws this tick, by id. */
  look: Record<string, number>;
  /** Players' walk input this tick (moveY 1: forward), by id. */
  walk: Record<string, number>;
  run(ticks: number): SimEvent[];
  /** Run until `done` says so (or `max` ticks), calling `each` before every tick; the events. */
  until(done: (events: readonly SimEvent[]) => boolean, max: number, each?: () => void): SimEvent[];
  pos(eid: number): { x: number; z: number };
  exists(eid: number): boolean;
}

const STASH = { x: -2.6, z: 2.4 };

function field(
  players: Record<string, { x: number; z: number }>,
  options: { snotAt?: { x: number; z: number }; stash?: Record<string, number> } = {},
): Field {
  const sim = createSim({
    seed: 'snot',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
  });
  for (const [itemId, count] of Object.entries(
    options.stash ?? { 'item.bone': 2, 'item.marshmallow': 3, 'item.wood': 4 },
  )) {
    expect(sim.stash.put(itemId, count)).toBe(0);
  }
  const snotAt = options.snotAt ?? { x: STASH.x, z: STASH.z - 8 };
  const look: Record<string, number> = {};
  const walk: Record<string, number> = {};
  const seq: Record<string, number> = {};
  for (const [id, at] of Object.entries(players)) {
    sim.addPlayer(id, { displayName: id });
    const m = sim.getPlayerMotion(id)!;
    sim.setPlayerMotion(id, { ...m, x: at.x, z: at.z, vx: 0, vy: 0, vz: 0 });
    look[id] = AWAY(facing(at, snotAt));
    walk[id] = 0;
    seq[id] = 0;
  }
  const snot = sim.spawnEnemy('enemy.snot-meat', snotAt);
  sim.events.drain();
  const pos = (eid: number) => {
    const e = sim.snapshot().entities[eid]!;
    return { x: e.transform!.x, z: e.transform!.z };
  };
  const step = (): SimEvent[] => {
    for (const id of Object.keys(players)) {
      sim.applyInput(id, {
        seq: ++seq[id]!,
        tick: sim.tick + 1,
        moveX: 0,
        moveY: walk[id]!,
        yaw: look[id]!,
        pitch: 0,
        buttons: 0,
      });
    }
    sim.tickOnce();
    return sim.events.drain();
  };
  return {
    sim,
    snot,
    look,
    walk,
    pos,
    exists: (eid) => sim.snapshot().entities[eid] !== undefined,
    run(ticks) {
      const events: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) events.push(...step());
      return events;
    },
    until(done, max, each) {
      const events: SimEvent[] = [];
      for (let i = 0; i < max && !done(events); i++) {
        each?.();
        events.push(...step());
      }
      return events;
    },
  };
}

const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

/** Far from camp, so nobody is near him or the stash. */
const FAR = { a: { x: 40, z: 40 } };

describe('Snot Meat (#50)', () => {
  it('takes one item from the stash while no one looks, fuel first, and is gone into the dark', () => {
    const f = field(FAR);
    const events = f.until((e) => ofType(e, 'ENEMY_ESCAPED').length > 0, 20 * 60);
    const stolen = ofType(events, 'ENEMY_STOLE');
    expect(stolen).toHaveLength(1);
    expect(stolen[0]).toMatchObject({
      entityId: f.snot,
      itemId: 'item.wood',
      cacheId: f.sim.stash.id,
    });
    // One item a visit, and only that one.
    expect(f.sim.stash.count('item.wood')).toBe(3);
    expect(f.sim.stash.count('item.marshmallow')).toBe(3);
    expect(f.sim.stash.count('item.bone')).toBe(2);
    // He says so.
    const steal = ofType(events, 'ENEMY_SPOKE').filter((e) => e.kind === 'STEAL');
    expect(steal).toHaveLength(1);
    expect(CONTENT_LINES.steal).toContain(steal[0]!.text);
    // Gone, with it, well away from the stash.
    const escaped = ofType(events, 'ENEMY_ESCAPED');
    expect(escaped).toHaveLength(1);
    expect(escaped[0]).toMatchObject({ entityId: f.snot, itemId: 'item.wood' });
    expect(dist(escaped[0]!.at, STASH)).toBeGreaterThanOrEqual(THIEF.escapeDistance - 1);
    expect(f.exists(f.snot)).toBe(false);
    expect(f.sim.stash.count('item.wood')).toBe(3);
  });

  it('goes for marshmallows when there is no fuel, then for anything', () => {
    const sweet = field(FAR, { stash: { 'item.bone': 1, 'item.marshmallow': 1 } });
    const a = sweet.until((e) => ofType(e, 'ENEMY_STOLE').length > 0, 20 * 30);
    expect(ofType(a, 'ENEMY_STOLE')[0]?.itemId).toBe('item.marshmallow');
    const bones = field(FAR, { stash: { 'item.bone': 1 } });
    const b = bones.until((e) => ofType(e, 'ENEMY_STOLE').length > 0, 20 * 30);
    expect(ofType(b, 'ENEMY_STOLE')[0]?.itemId).toBe('item.bone');
  });

  it('leaves an empty stash alone', () => {
    const f = field(FAR, { stash: {} });
    const events = f.run(20 * 20);
    expect(ofType(events, 'ENEMY_STOLE')).toEqual([]);
    expect(f.sim.getAi(f.snot)!.state).not.toBe('STEAL');
    expect(f.exists(f.snot)).toBe(true);
  });

  it('freezes, animation and all, while either of two players looks at him (integration)', () => {
    const at = { a: { x: STASH.x - 12, z: STASH.z - 8 }, b: { x: STASH.x + 12, z: STASH.z - 8 } };
    const f = field(at);
    const snotAt = { x: STASH.x, z: STASH.z - 8 };
    f.run(10); // he sets off
    const moving = (ticks: number) => {
      const from = f.pos(f.snot);
      f.run(ticks);
      return dist(from, f.pos(f.snot));
    };
    const frozenFor = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        const from = f.pos(f.snot);
        f.run(1);
        expect(dist(from, f.pos(f.snot))).toBeLessThan(1e-6);
        // Nothing moves him or shows him moving: a held body has no velocity for the client
        // to animate (the walk cycle is driven by it).
        const v = f.sim.snapshot().entities[f.snot]!.velocity!;
        expect(Math.hypot(v.x, v.z)).toBeLessThan(1e-6);
        expect(f.sim.getAi(f.snot)!.watched).toBe(true);
      }
    };
    // Player a looks: he holds still.
    f.look.a = facing(at.a, snotAt);
    f.run(2);
    frozenFor(40);
    // a looks away: he moves on.
    f.look.a = AWAY(facing(at.a, snotAt));
    f.run(2);
    expect(moving(20)).toBeGreaterThan(0.5);
    // Player b looks (a still away): frozen again, wherever he got to.
    f.look.b = facing(at.b, f.pos(f.snot));
    f.run(2);
    frozenFor(40);
    // Both look: frozen.
    f.look.a = facing(at.a, f.pos(f.snot));
    frozenFor(20);
    // Neither: he moves.
    f.look.a = AWAY(f.look.a);
    f.look.b = AWAY(f.look.b);
    f.run(2);
    expect(moving(20)).toBeGreaterThan(0.5);
  });

  it('slithers on with a line once no one is looking', () => {
    const at = { a: { x: STASH.x - 12, z: STASH.z - 8 } };
    const f = field(at);
    const snotAt = { x: STASH.x, z: STASH.z - 8 };
    f.run(5);
    f.look.a = facing(at.a, snotAt);
    f.run(20);
    f.look.a = AWAY(f.look.a);
    const events = f.run(5);
    const sneak = ofType(events, 'ENEMY_SPOKE').filter((e) => e.kind === 'SNEAK');
    expect(sneak).toHaveLength(1);
    expect(CONTENT_LINES.sneak).toContain(sneak[0]!.text);
    // Not every time he is let go: at most one line per `sneakLineSeconds`.
    f.look.a = AWAY(f.look.a);
    f.run(10);
    f.look.a = AWAY(f.look.a);
    const again = f.run(5);
    expect(ofType(again, 'ENEMY_SPOKE').filter((e) => e.kind === 'SNEAK')).toEqual([]);
  });

  it('drops what he carries and flees when a player walks into him', () => {
    // A player beyond the stash, facing away (so he still moves), waits for the theft. Their view
    // cone's tip is 5.5 m behind them: 8 m off, the stash and he are out of it.
    const at = { a: { x: STASH.x, z: STASH.z + 8 } };
    const f = field(at, { snotAt: { x: STASH.x, z: STASH.z - 5 } });
    f.look.a = facing(at.a, { x: STASH.x, z: STASH.z + 20 });
    const before = f.until((e) => ofType(e, 'ENEMY_STOLE').length > 0, 20 * 30);
    expect(ofType(before, 'ENEMY_STOLE')).toHaveLength(1);
    expect(f.sim.getAi(f.snot)!.carrying).toBe('item.wood');
    // Turn on him and walk into him: looking holds him still, so the player catches him.
    const events = f.until(
      (e) => ofType(e, 'ENEMY_DROPPED_LOOT').length > 0,
      20 * 10,
      () => {
        f.look.a = facing(f.sim.getPlayerMotion('a')!, f.pos(f.snot));
        f.walk.a = 1;
      },
    );
    const dropped = ofType(events, 'ENEMY_DROPPED_LOOT');
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toMatchObject({
      entityId: f.snot,
      itemId: 'item.wood',
      by: f.sim.playerEntity('a'),
    });
    // The wood lies at his feet, for anyone to pick up; the stash is still one short.
    const item = f.sim.snapshot().entities[dropped[0]!.itemEntityId]!;
    expect(item.kind).toBe('ITEM');
    expect(item.item?.itemId).toBe('item.wood');
    expect(dist(item.transform!, dropped[0]!.at)).toBeLessThan(0.01);
    expect(f.sim.stash.count('item.wood')).toBe(3);
    expect(ofType(events, 'ENEMY_SPOKE').some((e) => e.kind === 'CAUGHT')).toBe(true);
    // He flees, empty-handed, and does not get away with anything.
    expect(f.sim.getAi(f.snot)!.carrying).toBeNull();
    expect(f.sim.getAi(f.snot)!.state).toBe('FLEE');
    f.walk.a = 0;
    f.look.a = AWAY(f.look.a);
    const after = f.run(20 * 10);
    expect(ofType(after, 'ENEMY_ESCAPED')).toEqual([]);
    expect(ofType(after, 'ENEMY_STOLE')).toEqual([]); // waits out his cooldown
  });

  it('drops it when hit, too', () => {
    const at = { a: { x: STASH.x + 10, z: STASH.z } };
    const f = field(at);
    f.until((e) => ofType(e, 'ENEMY_STOLE').length > 0, 20 * 30);
    // a turns on him: he freezes, and a blow from outside his contact reach lands.
    f.look.a = facing(at.a, f.pos(f.snot));
    f.run(2);
    const p = f.pos(f.snot);
    const foe = f.sim.spawnCombatant({
      faction: 'PLAYERS',
      position: { x: p.x, y: 0, z: p.z + 1.2 },
      yaw: 0, // faces -Z: him
      healthMax: 10_000,
      stats: { DAMAGE: 5 },
    });
    const events: SimEvent[] = [];
    for (let i = 0; i < 60 && ofType(events, 'ENEMY_DROPPED_LOOT').length === 0; i++) {
      f.sim.setCombatantControl(foe, { buttons: i % 2 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0 });
      events.push(...f.run(1));
    }
    expect(ofType(events, 'ENTITY_DAMAGED').some((e) => e.entityId === f.snot)).toBe(true);
    const dropped = ofType(events, 'ENEMY_DROPPED_LOOT');
    expect(dropped).toHaveLength(1);
    expect(dropped[0]!.by).toBeNull(); // a blow, not a hand on him
    expect(f.sim.getAi(f.snot)!.carrying).toBeNull();
  });

  it('keeps out of the firelight around the stash: a lit fire guards it', () => {
    const f = field(FAR);
    const fire = f.sim.spawnCombatant({
      faction: 'PROPS',
      position: { x: STASH.x + 1, y: 0, z: STASH.z },
      healthMax: 1,
    });
    f.sim.attachLight(fire, 'light.campfire');
    const events = f.run(20 * 30);
    expect(ofType(events, 'ENEMY_STOLE')).toEqual([]);
    expect(f.sim.stash.count('item.wood')).toBe(4);
  });
});
