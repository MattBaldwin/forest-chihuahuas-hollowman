import {
  CampfireType,
  ChihuahuaType,
  EnemyType,
  SessionPresetType,
  loadGameContent,
  type ContentRegistry,
} from '@fch/content';
import { SERVER_TICK_HZ, type Intent, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { roundLeader } from '../src/ai/states/follow';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { createSim, PLAYER_FACTION, type SimOptions } from '../src/sim';
import type { PlayerStartState } from '../src/start/start-state';

/*
 * The crew in the world, slice 1 (#465): every member not taken has one body beside its owner,
 * which follows them and is placed back when left behind. Off unless the preset turns it on.
 * Real content, flat ground.
 */

/** Centre to centre, metres: clear of the owner's legs (their 0.3 m and its own), and of each other. */
const MAKE_WAY_OWNER = 0.75;
const MAKE_WAY_EACH = 0.5;
const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);

/** The game's content with the crew in the world on (or as shipped, with `on` false). */
function content(on = true): ContentRegistry {
  const c = loadGameContent();
  if (on) {
    for (const p of c.all(SessionPresetType)) {
      (p.chihuahuaEncounters.crew.inWorld as { enabled: boolean }).enabled = true;
    }
  }
  return c;
}
const ON = content(true);
const RULES = ON.all(SessionPresetType)[0]!.chihuahuaEncounters.crew.inWorld;
const RECRUIT_RULES = ON.all(SessionPresetType)[0]!.chihuahuaEncounters.recruit;

/** Players by id, each starting with the crew given, standing apart on flat ground. */
function room(
  crews: Record<string, readonly string[]>,
  extra: Partial<SimOptions> & { content?: ContentRegistry } = {},
) {
  const players: Record<string, PlayerStartState> = {};
  for (const [id, crew] of Object.entries(crews)) players[id] = { crew };
  const sim = createSim({
    seed: 'crew-in-world',
    mode: 'MULTIPLAYER',
    content: ON,
    staticWorld: FLAT_GROUND,
    start: { players },
    ...extra,
  });
  const events: SimEvent[] = [];
  const seq: Record<string, number> = {};
  const moves: Record<string, { moveX: number; moveY: number; yaw: number }> = {};
  const ids = Object.keys(crews);
  ids.forEach((id, i) => {
    sim.addPlayer(id, { displayName: id.toUpperCase() });
    const m = sim.getPlayerMotion(id)!;
    sim.setPlayerMotion(id, { ...m, x: i * 20, z: 10, vx: 0, vy: 0, vz: 0 });
  });
  events.push(...sim.events.drain());
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      for (const id of ids) {
        if (!sim.getPlayerMotion(id)) continue;
        seq[id] = (seq[id] ?? 0) + 1;
        const m = moves[id] ?? { moveX: 0, moveY: 0, yaw: 0 };
        sim.applyInput(id, { seq: seq[id], tick: sim.tick + 1, pitch: 0, buttons: 0, ...m });
      }
      sim.tickOnce();
      events.push(...sim.events.drain());
    }
  };
  const bodies = (owner?: string) =>
    sim.crewBodies().filter((b) => owner === undefined || b.owner === owner);
  const where = (eid: number) => {
    const t = sim.snapshot().entities[eid]?.transform;
    return t ? { x: t.x, z: t.z } : null;
  };
  const at = (id: string) => {
    const m = sim.getPlayerMotion(id)!;
    return { x: m.x, z: m.z };
  };
  const gap = (eid: number, id: string) => {
    const p = where(eid)!;
    const o = at(id);
    return Math.hypot(p.x - o.x, p.z - o.z);
  };
  return { sim, events, run, moves, bodies, where, at, gap };
}

describe('bodies (#465)', () => {
  it('everyone hears of the crew: each change once, and in full when they join', () => {
    const r = room({ a: ['chihuahua.standard'], b: ['chihuahua.mohawk'] });
    r.run(2);
    const told = r.events.filter((e) => e.type === 'CREW_MEMBERS');
    const last = told.at(-1) as Extract<SimEvent, { type: 'CREW_MEMBERS' }>;
    expect(last.members.map((m) => [m.owner, m.chihuahuaId, m.state])).toEqual([
      ['a', 'chihuahua.standard', 'FOLLOW'],
      ['b', 'chihuahua.mohawk', 'FOLLOW'],
    ]);
    // Nothing changes: nothing is said.
    const before = told.length;
    r.run(ticks(1));
    expect(r.events.filter((e) => e.type === 'CREW_MEMBERS')).toHaveLength(before);
    // A late joiner is given it all.
    expect(r.sim.crewSync()).toMatchObject({
      type: 'CREW_MEMBERS',
      full: true,
      members: last.members,
    });
    // A body going is said at once.
    r.sim.setPlayerConnected('b', false);
    r.run(1);
    const gone = r.events.filter((e) => e.type === 'CREW_MEMBERS').at(-1) as typeof last;
    expect(gone.members.map((m) => m.owner)).toEqual(['a']);
  });

  it('every member has one body beside its owner, on the players’ side; nobody else has one', () => {
    const r = room({ a: ['chihuahua.standard', 'chihuahua.mohawk'], b: [] });
    r.run(2);
    const mine = r.bodies('a');
    expect(mine.map((b) => b.instanceId)).toEqual(
      r.sim.getParty('a').members.map((m) => m.instanceId),
    );
    expect(r.bodies('b')).toEqual([]);
    expect(new Set(mine.map((b) => b.eid)).size).toBe(2);
    for (const b of mine) {
      expect(r.gap(b.eid, 'a')).toBeLessThanOrEqual(RULES.followRadius + 0.01);
      expect(r.sim.getCombatant(b.eid)?.faction).toBe(PLAYER_FACTION);
    }
    // Still one each, many ticks on.
    r.run(ticks(3));
    expect(r.bodies('a').map((b) => b.eid)).toEqual(mine.map((b) => b.eid));
  });

  it('is off as shipped: a party is only records; a game can say otherwise', () => {
    const r = room({ a: ['chihuahua.standard'] }, { content: content(false) });
    r.run(ticks(1));
    expect(r.bodies()).toEqual([]);
    expect(r.sim.getParty('a').members).toHaveLength(1);
    // A game can turn it on (a test start), and off again whatever its preset says.
    const on = room({ a: ['chihuahua.standard'] }, { content: content(false), crewInWorld: true });
    on.run(2);
    expect(on.bodies('a')).toHaveLength(1);
    const off = room({ a: ['chihuahua.standard'] }, { crewInWorld: false });
    off.run(2);
    expect(off.bodies()).toEqual([]);
  });

  it('a taken member has no body; given back, it comes back', () => {
    const r = room({ a: ['chihuahua.standard', 'chihuahua.mohawk'] });
    r.run(2);
    const [first, second] = r.sim.getParty('a').members;
    r.sim.setPartyMemberTaken('a', first!.instanceId, true);
    r.run(1);
    expect(r.bodies('a').map((b) => b.instanceId)).toEqual([second!.instanceId]);
    r.sim.setPartyMemberTaken('a', first!.instanceId, false);
    r.run(1);
    expect(
      r
        .bodies('a')
        .map((b) => b.instanceId)
        .sort(),
    ).toEqual([first!.instanceId, second!.instanceId].sort());
  });

  it('dismissed, its body goes at once and a wild one walks off from where it stood', () => {
    const r = room({ a: ['chihuahua.standard'] });
    r.run(2);
    const [body] = r.bodies('a');
    const stood = r.where(body!.eid)!;
    const outcome = r.sim.handleIntent('a', {
      type: 'PARTY_DISMISS',
      instanceId: body!.instanceId,
    } as never);
    expect(outcome?.ok).toBe(true);
    // Gone at once, before another tick: the wild one stands where it stood.
    expect(r.bodies('a')).toEqual([]);
    const wild = Object.keys(r.sim.snapshot().entities)
      .map(Number)
      .filter((eid) => r.sim.wildChihuahua(eid) !== undefined);
    expect(wild).toHaveLength(1);
    const p = r.where(wild[0]!)!;
    expect(Math.hypot(p.x - stood.x, p.z - stood.z)).toBeLessThan(0.01);
    r.run(1);
    expect(r.bodies('a')).toEqual([]);
  });

  it('recruiting adds a body beside its new owner', () => {
    const r = room({ a: [] });
    r.run(2);
    const type = ON.require(ChihuahuaType, 'chihuahua.standard');
    const index = type.recruitment.findIndex((m) => m.kind === 'OFFERING');
    const method = type.recruitment[index]!;
    if (method.kind !== 'OFFERING') throw new Error('not an offering');
    for (const i of method.items) r.sim.giveItem('a', i.item, i.count);
    const me = r.at('a');
    // In front of them: facing yaw 0 looks along −z.
    const dog = r.sim.spawnWildChihuahua('chihuahua.standard', { x: me.x, z: me.z - 1.2 }, 0);
    r.run(2);
    expect(
      r.sim.handleIntent('a', { type: 'RECRUIT', targetEntity: dog, method: index } as Intent),
    ).toEqual({ ok: true });
    r.run(ticks(RECRUIT_RULES.offerSeconds) + 4);
    expect(r.sim.getParty('a').members).toHaveLength(1);
    const [body] = r.bodies('a');
    expect(body?.instanceId).toBe(r.sim.getParty('a').members[0]!.instanceId);
    // A member's body, on the players' side: the wild one it was has gone (its id may be reused).
    expect(r.sim.wildChihuahua(body!.eid)).toBeUndefined();
    expect(r.sim.getCombatant(body!.eid)?.faction).toBe(PLAYER_FACTION);
    expect(r.gap(body!.eid, 'a')).toBeLessThanOrEqual(RULES.followRadius + 0.01);
  });

  it('goes when its owner leaves, and comes back with them', () => {
    const r = room({ a: ['chihuahua.standard'], b: ['chihuahua.mohawk'] });
    r.run(2);
    const before = r.bodies('a')[0]!;
    r.sim.setPlayerConnected('a', false);
    r.run(2);
    expect(r.bodies('a')).toEqual([]);
    expect(r.bodies('b')).toHaveLength(1);
    r.sim.setPlayerConnected('a', true);
    r.run(2);
    const after = r.bodies('a');
    expect(after.map((b) => b.instanceId)).toEqual([before.instanceId]);
    expect(r.gap(after[0]!.eid, 'a')).toBeLessThanOrEqual(RULES.followRadius + 0.01);
  });
});

/** Rolling ground (up to 0.5 m bumps on 2 m cells), with rocks beside the way south. */
const ROUGH: StaticWorldData = (() => {
  const n = 60;
  const heights: number[] = [];
  for (let r = 0; r <= n; r++)
    for (let c = 0; c <= n; c++) heights.push(0.25 + 0.25 * Math.sin(c * 0.9) * Math.cos(r * 0.7));
  const rock = (x: number, z: number) => ({
    shape: { type: 'BOX' as const, halfExtents: { x: 0.5, y: 0.6, z: 0.5 } },
    position: { x, y: 0.4, z },
  });
  return {
    heightfields: [{ rows: n, cols: n, heights, cellSize: 2, centerX: 0, centerZ: 0 }],
    primitives: [rock(1.4, 6), rock(-1.5, 1), rock(1.3, -4), rock(-1.4, -9)],
  };
})();

describe('following (#465)', () => {
  it('follows over rough ground, round rocks, without being placed back', () => {
    const r = room({ a: ['chihuahua.standard', 'chihuahua.mohawk'] }, { staticWorld: ROUGH });
    r.run(ticks(1));
    expect(r.bodies('a')).toHaveLength(2);
    r.moves.a = { moveX: 0, moveY: 1, yaw: 0 };
    let stride = 0;
    const was = new Map(r.bodies('a').map((b) => [b.eid, r.where(b.eid)!]));
    for (let i = 0; i < ticks(8); i++) {
      if (i === ticks(5)) r.moves.a = { moveX: 0, moveY: 0, yaw: 0 };
      r.run(1);
      for (const b of r.bodies('a')) {
        const p = r.where(b.eid)!;
        const q = was.get(b.eid)!;
        stride = Math.max(stride, Math.hypot(p.x - q.x, p.z - q.z));
        was.set(b.eid, p);
      }
    }
    expect(Math.hypot(r.at('a').x, r.at('a').z - 10)).toBeGreaterThan(12);
    expect(r.bodies('a')).toHaveLength(2);
    expect(stride).toBeLessThan(10 / SERVER_TICK_HZ);
    for (const b of r.bodies('a'))
      expect(r.gap(b.eid, 'a')).toBeLessThanOrEqual(RULES.followRadius);
  });

  it('keeps up with a walking owner, within its follow radius once they stop', () => {
    const r = room({ a: ['chihuahua.standard', 'chihuahua.mohawk', 'chihuahua.elder'] });
    r.run(2);
    // 6 s walking straight on, then standing.
    r.moves.a = { moveX: 0, moveY: 1, yaw: 0 };
    let worst = 0;
    // It walks and runs there all along: never a jump (being placed back), no stride faster than
    // 10 m/s, while its owner walks for 6 s and then stands for 3.
    let stride = 0;
    const was = new Map(r.bodies('a').map((b) => [b.eid, r.where(b.eid)!]));
    for (let i = 0; i < ticks(9); i++) {
      if (i === ticks(6)) r.moves.a = { moveX: 0, moveY: 0, yaw: 0 };
      r.run(1);
      for (const b of r.bodies('a')) {
        worst = Math.max(worst, r.gap(b.eid, 'a'));
        const p = r.where(b.eid)!;
        const q = was.get(b.eid)!;
        stride = Math.max(stride, Math.hypot(p.x - q.x, p.z - q.z));
        was.set(b.eid, p);
      }
    }
    expect(r.bodies('a')).toHaveLength(3);
    expect(stride).toBeLessThan(10 / SERVER_TICK_HZ);
    const o = r.at('a');
    expect(Math.hypot(o.x - 0, o.z - 10)).toBeGreaterThan(15);
    // Never left behind far enough to be placed back.
    expect(worst).toBeLessThan(RULES.placeBackDistance);
    for (const b of r.bodies('a')) {
      expect(r.gap(b.eid, 'a')).toBeLessThanOrEqual(RULES.followRadius);
    }
    // Spread round them, not on top of one another.
    const spots = r.bodies('a').map((b) => r.where(b.eid)!);
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++)
        expect(Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.z - spots[j]!.z)).toBeGreaterThan(
          0.3,
        );
  });

  it('a full crew comes out at once beside an owner who stands still by the fire', () => {
    // Two metres from the fire, facing away from it: behind them on one side is the fire's.
    const r = room({
      a: ['chihuahua.standard', 'chihuahua.mohawk', 'chihuahua.puddle', 'chihuahua.moss'],
    });
    const m = r.sim.getPlayerMotion('a')!;
    r.sim.setPlayerMotion('a', { ...m, x: 2, z: 0 });
    r.run(ticks(1));
    const mine = r.bodies('a');
    expect(mine).toHaveLength(4);
    for (const b of mine) {
      const p = r.where(b.eid)!;
      expect(r.gap(b.eid, 'a')).toBeLessThanOrEqual(RULES.followRadius + 0.01);
      // Never in the fire.
      expect(Math.hypot(p.x, p.z)).toBeGreaterThan(0.9);
    }
  });

  it('stands where an upright screen shows it: two of four beside or ahead, none behind them', () => {
    const r = room({
      a: ['chihuahua.standard', 'chihuahua.mohawk', 'chihuahua.puddle', 'chihuahua.moss'],
    });
    // Facing yaw 0 looks along −z: behind them (towards the camera) is +z.
    const shown = () => {
      const o = r.at('a');
      const spots = r.bodies('a').map((b) => r.where(b.eid)!);
      const besideOrAhead = spots.filter((p) => p.z - o.z <= 0.3).length;
      const inTheWay = spots.filter((p) => p.z - o.z > 0.3 && Math.abs(p.x - o.x) < 0.6).length;
      return { besideOrAhead, inTheWay };
    };
    r.run(ticks(4));
    expect(shown().besideOrAhead).toBeGreaterThanOrEqual(2);
    expect(shown().inTheWay).toBe(0);
    // A walk forward, then a stop: they come up beside and ahead again, not trailing behind.
    r.moves.a = { moveX: 0, moveY: 1, yaw: 0 };
    r.run(ticks(4));
    r.moves.a = { moveX: 0, moveY: 0, yaw: 0 };
    r.run(ticks(4));
    expect(shown().besideOrAhead).toBeGreaterThanOrEqual(2);
    expect(shown().inTheWay).toBe(0);
  });

  it('keeps up with an owner at full stick: beside them on the way, and in place a second after they stop', () => {
    const r = room({
      a: ['chihuahua.standard', 'chihuahua.mohawk', 'chihuahua.puddle', 'chihuahua.moss'],
    });
    r.run(ticks(3));
    r.moves.a = { moveX: 0, moveY: 1, yaw: 0 };
    r.run(ticks(1));
    const start = r.at('a').z;
    for (let s = 0; s < 4; s++) {
      r.run(ticks(0.5));
      // Never further off than the follow radius and a stride: none trails out of the picture.
      for (const b of r.bodies('a')) expect(r.gap(b.eid, 'a')).toBeLessThan(RULES.followRadius + 1);
    }
    // The owner did run (full stick), well past where a walking member would keep up.
    expect(start - r.at('a').z).toBeGreaterThan(6);
    r.moves.a = { moveX: 0, moveY: 0, yaw: 0 };
    r.run(ticks(1));
    const o = r.at('a');
    const spots = r.bodies('a').map((b) => r.where(b.eid)!);
    expect(spots.filter((p) => p.z - o.z <= 0.3).length).toBeGreaterThanOrEqual(2);
    for (const b of r.bodies('a'))
      expect(r.gap(b.eid, 'a')).toBeLessThanOrEqual(RULES.followRadius);
  });

  it('makes way when its owner turns back through it: off their path, and apart from each other', () => {
    const r = room({
      a: ['chihuahua.standard', 'chihuahua.mohawk', 'chihuahua.puddle', 'chihuahua.moss'],
    });
    r.run(ticks(3));
    r.moves.a = { moveX: 0, moveY: 1, yaw: 0 };
    r.run(ticks(3));
    // Back the way they came, through where the crew walks behind them.
    r.moves.a = { moveX: 0, moveY: 1, yaw: Math.PI };
    let nearOwner = Number.POSITIVE_INFINITY;
    let nearEach = Number.POSITIVE_INFINITY;
    for (let t = 0; t < ticks(3); t++) {
      r.run(1);
      const spots = r.bodies('a').map((b) => r.where(b.eid)!);
      const o = r.at('a');
      for (const p of spots) nearOwner = Math.min(nearOwner, Math.hypot(p.x - o.x, p.z - o.z));
      for (let i = 0; i < spots.length; i++)
        for (let j = i + 1; j < spots.length; j++)
          nearEach = Math.min(
            nearEach,
            Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.z - spots[j]!.z),
          );
    }
    expect(nearOwner).toBeGreaterThanOrEqual(MAKE_WAY_OWNER);
    expect(nearEach).toBeGreaterThanOrEqual(MAKE_WAY_EACH);
  });

  it('goes round its leader only when they stand in its way, on its own side', () => {
    const lead = { x: 0, z: 0 };
    // Its way does not pass them: straight on.
    expect(roundLeader({ x: 2, z: 2 }, { x: 2, z: -2 }, lead, 1)).toEqual({ x: 2, z: -2 });
    // Its leader behind it, or past its goal: straight on.
    expect(roundLeader({ x: 0, z: -1 }, { x: 0, z: -3 }, lead, 1)).toEqual({ x: 0, z: -3 });
    // Through them: round them, and two in mirrored places round different sides.
    const a = roundLeader({ x: 0, z: 2 }, { x: 0, z: -2 }, lead, 1);
    const b = roundLeader({ x: 0, z: 2 }, { x: 0, z: -2 }, lead, -1);
    expect(Math.abs(a.x)).toBeGreaterThan(1);
    expect(Math.sign(a.x)).toBe(-Math.sign(b.x));
    // Just off the line, it passes on the side its leader is not.
    expect(roundLeader({ x: 0.2, z: 2 }, { x: 0.2, z: -2 }, lead, -1).x).toBeGreaterThan(1);
  });

  it('never stands in the fire: its ring of stones and a dog’s length are taken ground', () => {
    // Content's fire and the crew's own body: nothing here is a number of the test's.
    const ring = ON.all(CampfireType)[0]!.ringRadius;
    const dog = ON.get(EnemyType, 'enemy.wild-chihuahua' as never)!.body.radius;
    // Standing, nearest its centre comes to the fire's; walking round past its owner, the same.
    let standing = Number.POSITIVE_INFINITY;
    let passing = Number.POSITIVE_INFINITY;
    // The owner stands just off the stones, facing each way round, so every place comes over them.
    for (let k = 0; k < 8; k++) {
      const r = room(
        { a: ['chihuahua.standard', 'chihuahua.mohawk', 'chihuahua.puddle', 'chihuahua.moss'] },
        { campfireOn: true },
      );
      const fire = r.sim.campfire!.state();
      const yaw = (k * Math.PI) / 4;
      const m = r.sim.getPlayerMotion('a')!;
      r.sim.setPlayerMotion('a', { ...m, x: fire.x + 1.3, z: fire.z, yaw, vx: 0, vy: 0, vz: 0 });
      r.moves.a = { moveX: 0, moveY: 0, yaw };
      // Let them come to their places, then watch them stand there.
      r.run(ticks(4));
      for (let t = 0; t < ticks(2); t++) {
        r.run(1);
        for (const b of r.bodies('a')) {
          const p = r.where(b.eid)!;
          const d = Math.hypot(p.x - fire.x, p.z - fire.z);
          const v = r.sim.snapshot().entities[b.eid]!.velocity!;
          passing = Math.min(passing, d);
          if (Math.hypot(v.x, v.z) < 0.05) standing = Math.min(standing, d);
        }
      }
    }
    expect(standing).toBeLessThan(Number.POSITIVE_INFINITY);
    // Where it stands: clear of the stones by a dog's length. Going by: never on them.
    expect(standing).toBeGreaterThanOrEqual(ring + 2 * dog);
    expect(passing).toBeGreaterThanOrEqual(ring + dog);
  });

  it('left far behind, it is placed back beside its owner, behind them', () => {
    const r = room({ a: ['chihuahua.standard'] });
    r.run(2);
    const [body] = r.bodies('a');
    // The owner is moved far off at once (a respawn, a long fall): too far to catch up.
    const m = r.sim.getPlayerMotion('a')!;
    r.sim.setPlayerMotion('a', { ...m, x: 80, z: 10 });
    r.run(2);
    const p = r.where(body!.eid)!;
    expect(r.gap(body!.eid, 'a')).toBeLessThanOrEqual(RULES.followRadius);
    // Behind them: facing yaw 0 looks along −z, so behind is +z.
    expect(p.z).toBeGreaterThan(r.at('a').z);
    // The same body, not a new one.
    expect(r.bodies('a')[0]!.eid).toBe(body!.eid);
  });
});
