import { EnemyType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import type { AiView, Brain } from '../src/ai/brain';
import { DEFAULT_AI } from '../src/ai/config';
import { escape } from '../src/ai/states/escape';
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
const HEALTH = CONTENT.require(EnemyType, 'enemy.snot-meat').healthMax;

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
    // These scenes are written for players in the dark: switch the flashlight (on from the start, #375) off.
    sim.handleIntent(id, { type: 'TOGGLE_FLASHLIGHT', on: false });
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
  it('drops it to a killing blow, once, at his real health (review of #367)', () => {
    const at = { a: { x: STASH.x + 10, z: STASH.z } };
    const f = field(at);
    f.until((e) => ofType(e, 'ENEMY_STOLE').length > 0, 20 * 30);
    f.look.a = facing(at.a, f.pos(f.snot));
    f.run(2);
    const p = f.pos(f.snot);
    // One blow well past his whole health.
    const foe = f.sim.spawnCombatant({
      faction: 'PLAYERS',
      position: { x: p.x, y: 0, z: p.z + 1.2 },
      yaw: 0,
      healthMax: 10_000,
      stats: { DAMAGE: HEALTH * 10 },
    });
    const events: SimEvent[] = [];
    for (let i = 0; i < 60 && ofType(events, 'ENTITY_DEFEATED').length === 0; i++) {
      f.sim.setCombatantControl(foe, { buttons: i % 2 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0 });
      events.push(...f.run(1));
    }
    f.sim.setCombatantControl(foe, { buttons: 0 });
    events.push(...f.run(20 * 5));
    const hits = ofType(events, 'ENTITY_DAMAGED').filter((e) => e.entityId === f.snot);
    expect(hits).toHaveLength(1);
    expect(ofType(events, 'ENTITY_DEFEATED').map((e) => e.entityId)).toContain(f.snot);
    const dropped = ofType(events, 'ENEMY_DROPPED_LOOT');
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toMatchObject({ entityId: f.snot, itemId: 'item.wood' });
    // It lies on the ground for anyone to pick up.
    expect(f.sim.snapshot().entities[dropped[0]!.itemEntityId]?.item?.itemId).toBe('item.wood');
    expect(ofType(events, 'ENEMY_ESCAPED')).toEqual([]);
  });

  it('gets away with the last item even when light turns him on the way (review of #367)', () => {
    const f = field(FAR, { stash: { 'item.wood': 1 } });
    f.until((e) => ofType(e, 'ENEMY_STOLE').length > 0, 20 * 30);
    expect(f.sim.stash.count('item.wood')).toBe(0);
    // A light flares up right beside him, then goes out.
    const p = f.pos(f.snot);
    const lamp = f.sim.spawnCombatant({
      faction: 'PROPS',
      position: { x: p.x + 4, y: 0, z: p.z }, // out of his contact reach
      healthMax: 1,
    });
    f.sim.attachLight(lamp, 'light.campfire');
    const lit = f.run(20 * 3);
    expect(ofType(lit, 'ENEMY_ESCAPED')).toEqual([]);
    expect(ofType(lit, 'ENEMY_DROPPED_LOOT')).toEqual([]);
    expect(f.sim.getAi(f.snot)!.carrying).toBe('item.wood');
    expect(f.sim.getAi(f.snot)!.state).not.toBe('ESCAPE');
    f.sim.despawnCombatant(lamp);
    // Nothing left in the stash, but he still carries the wood: he goes on with it.
    const after = f.until(
      (e) => ofType(e, 'ENEMY_ESCAPED').length + ofType(e, 'ENEMY_DROPPED_LOOT').length > 0,
      20 * 60,
    );
    expect(ofType(after, 'ENEMY_ESCAPED')).toEqual([
      expect.objectContaining({ entityId: f.snot, itemId: 'item.wood' }),
    ]);
  });

  it('leaves the item where he stood when taken out of the world carrying it (review of #367)', () => {
    const f = field(FAR);
    f.until((e) => ofType(e, 'ENEMY_STOLE').length > 0, 20 * 30);
    f.run(5);
    const p = f.pos(f.snot);
    f.sim.despawnCombatant(f.snot);
    const events = f.sim.events.drain();
    const dropped = ofType(events, 'ENEMY_DROPPED_LOOT');
    expect(dropped).toHaveLength(1);
    expect(dist(dropped[0]!.at, p)).toBeLessThan(0.01);
    expect(f.sim.snapshot().entities[dropped[0]!.itemEntityId]?.item?.itemId).toBe('item.wood');
  });

  it('is gone only once his escape distance from the stash', () => {
    for (const snotAt of [
      { x: STASH.x, z: STASH.z - 8 },
      { x: STASH.x + 7, z: STASH.z },
      { x: STASH.x - 5, z: STASH.z + 5 },
    ]) {
      const f = field(FAR, { snotAt });
      const events = f.until((e) => ofType(e, 'ENEMY_ESCAPED').length > 0, 20 * 90);
      const escaped = ofType(events, 'ENEMY_ESCAPED');
      expect(escaped).toHaveLength(1);
      expect(dist(escaped[0]!.at, STASH)).toBeGreaterThanOrEqual(THIEF.escapeDistance - 1e-3);
    }
  });

  // One test per seed, so each has the time limit to itself on a busy machine (#334).
  it.each(['p1', 'p2', 'p3', 'p4'])(
    'never makes an item vanish: stash, ground, carried and escaped always add up (%s)',
    (seed) => {
      const rng = createRng(`conserve-${seed}`);
      const at = { a: { x: STASH.x + 6, z: STASH.z + 6 }, b: { x: STASH.x - 6, z: STASH.z - 9 } };
      const f = field(at);
      const total = () => {
        let ground = 0;
        for (const e of Object.values(f.sim.snapshot().entities)) ground += e?.item?.count ?? 0;
        return ground;
      };
      const STOCK = 2 + 3 + 4;
      let escaped = 0;
      let snot: number | null = f.snot;
      let foe: number | null = null;
      for (let t = 0; t < 20 * 120; t++) {
        // Players turn and wander at random; now and then someone swings at him, or he is
        // taken out of the world (dawn), and a fresh one comes.
        if (rng.next() < 0.05) {
          for (const id of ['a', 'b']) {
            f.look[id] = rng.next() * Math.PI * 2;
            f.walk[id] = rng.next() < 0.3 ? 1 : 0;
          }
        }
        if (snot !== null && f.exists(snot) && foe === null && rng.next() < 0.004) {
          const p = f.pos(snot);
          foe = f.sim.spawnCombatant({
            faction: 'PLAYERS',
            position: { x: p.x, y: 0, z: p.z + 1.2 },
            yaw: 0,
            healthMax: 10_000,
            stats: { DAMAGE: rng.next() < 0.5 ? HEALTH * 10 : 5 },
          });
        }
        if (foe !== null) {
          f.sim.setCombatantControl(foe, { buttons: t % 2 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0 });
          if (rng.next() < 0.05) {
            f.sim.despawnCombatant(foe);
            foe = null;
          }
        }
        if (snot !== null && rng.next() < 0.002) {
          if (f.exists(snot)) f.sim.despawnCombatant(snot);
          snot = null;
        }
        if (snot === null && rng.next() < 0.01) {
          snot = f.sim.spawnEnemy('enemy.snot-meat', { x: STASH.x, z: STASH.z - 8 });
        }
        const events = f.run(1);
        escaped += ofType(events, 'ENEMY_ESCAPED').length;
        if (snot !== null && !f.exists(snot)) snot = null;
        const carried = snot !== null && f.sim.getAi(snot)?.carrying ? 1 : 0;
        const stash = ['item.bone', 'item.marshmallow', 'item.wood']
          .map((id) => f.sim.stash.count(id))
          .reduce((x, y) => x + y, 0);
        expect(stash + total() + carried + escaped).toBe(STOCK);
      }
      f.sim.dispose();
    },
  );
  it('with nowhere dark to make for, runs on away and is gone only past his escape distance', () => {
    // The ESCAPE state alone: no hideout anywhere, every point walkable, and he is moved
    // straight to each goal he picks.
    const def = CONTENT.require(EnemyType, 'enemy.snot-meat');
    const me = { x: STASH.x + 2, y: 0, z: STASH.z };
    let departedAt: { x: number; z: number } | null = null;
    const b = {
      eid: 7,
      def,
      carrying: 'item.wood',
      robbedAt: { ...STASH },
      fleeFrom: { ...STASH },
      goal: null,
      blocked: false,
      face: null,
      target: null,
      path: [],
      pathGoal: null,
    } as unknown as Brain;
    const v = {
      tick: 0,
      config: DEFAULT_AI,
      position: () => me,
      hideout: () => null,
      walkablePointNear: (_b: Brain, around: { x: number; z: number }) => around,
      depart: () => {
        departedAt = { x: me.x, z: me.z };
      },
    } as unknown as AiView;
    escape.enter?.(b, v);
    for (let i = 0; i < 20 && departedAt === null; i++) {
      escape.tick(b, v);
      if (departedAt === null && b.goal) {
        me.x = b.goal.x;
        me.z = b.goal.z;
      }
    }
    expect(departedAt).not.toBeNull();
    expect(dist(departedAt!, STASH)).toBeGreaterThanOrEqual(THIEF.escapeDistance - 1e-3);
  });
});
