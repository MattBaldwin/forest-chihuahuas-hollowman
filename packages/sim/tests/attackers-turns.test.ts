import { EnemyType, loadGameContent, type EnemyDef } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type InputCommand, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { takeTurns, type TurnRules, type TurnTaker } from '../src/ai/turns';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/* Two attackers have a place at one target, and strike one after the other; the rest press and take turns (#372). */

const BASE = loadGameContent();
const HOLLOWED = BASE.require(EnemyType, 'enemy.hollowed') as EnemyDef;
const CONTENT = loadGameContent().register([
  EnemyType.define({
    ...HOLLOWED,
    id: 'enemy.test-mob',
    ai: { ...HOLLOWED.ai, attackersAtOnce: 4, blowsAtOnce: 4 },
  }),
]);
const EAST = -Math.PI / 2;

type Push = Partial<InputCommand>;
interface Fight {
  /** How near each stood to its target (m), tick by tick, while it was not in its blow. */
  near: number[];
  hits: { tick: number; by: number; on: number; blocked: boolean }[];
  /** The most in wind-up or strike at once, on any one target. */
  most: number;
  ids: number[];
  players: number[];
  /** The longest each enemy went without moving while it neither struck nor paused (ticks). */
  idle: number;
  /** Share of the ticks, once they are there, in which two of them stood within a metre. */
  crowded: number;
}

function fight({
  enemies = 3,
  kind = 'enemy.hollowed',
  seconds = 15,
  seed = 'turns',
  players = [{ x: 0, z: 0 }],
  push = (_t: number): Push => ({}),
}): Fight {
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    // Enough health to count every blow.
    config: { combat: { playerHealthMax: 1e5 } },
  });
  const names = players.map((_, i) => `p${i}`);
  for (const n of names) sim.addPlayer(n, { displayName: n });
  for (let i = 0; i < 5; i++) sim.tickOnce();
  const ids: number[] = [];
  players.forEach((at, i) => {
    sim.setPlayerMotion(names[i]!, { ...sim.getPlayerMotion(names[i]!)!, ...at, y: 0 });
    for (let k = 0; k < enemies; k++) {
      const z = at.z + (k - (enemies - 1) / 2) * 1.2;
      ids.push(sim.spawnEnemy(kind, { x: at.x - 3, z }, EAST)!);
    }
  });
  sim.events.drain();
  const out: Fight = {
    ...{ near: [], hits: [], most: 0, ids, idle: 0, crowded: 0 },
    players: names.map((n) => sim.playerEntity(n)!),
  };
  const until = new Map<number, { on: number; tick: number }>();
  const last = new Map<number, { x: number; z: number; since: number }>();
  for (let t = 1; t <= seconds * SERVER_TICK_HZ; t++) {
    for (const n of names) {
      const base = { moveX: 0, moveY: 0, yaw: EAST, pitch: 0, buttons: 0 };
      sim.applyInput(n, { seq: t, tick: sim.tick + 1, ...base, ...push(t) });
    }
    sim.tickOnce();
    const { entities } = sim.snapshot();
    const place = (id: number) => entities[id]!.transform!;
    const near = (id: number) =>
      out.players.reduce((a, b) => {
        const [p, q, r] = [place(id), place(a), place(b)];
        return Math.hypot(p.x - r.x, p.z - r.z) < Math.hypot(p.x - q.x, p.z - q.z) ? b : a;
      });
    for (const e of sim.events.drain() as SimEvent[]) {
      if (e.type === 'ATTACK_STARTED' && ids.includes(e.entityId)) {
        const ticks = ((e.windupMs + e.activeMs) / 1000) * SERVER_TICK_HZ;
        until.set(e.entityId, { on: near(e.entityId), tick: t + ticks });
      }
      if (e.type === 'ENTITY_DAMAGED' && out.players.includes(e.entityId)) {
        out.hits.push({ tick: t, by: e.sourceId!, on: e.entityId, blocked: e.blocked === true });
      }
    }
    if (t > 3 * SERVER_TICK_HZ) {
      const pressed = ids.some((a, i) =>
        ids.slice(i + 1).some((b) => {
          const [p, q] = [place(a), place(b)];
          return Math.hypot(p.x - q.x, p.z - q.z) < 1;
        }),
      );
      if (pressed) out.crowded += 1 / ((seconds - 3) * SERVER_TICK_HZ);
    }
    for (const p of out.players) {
      const n = [...until.values()].filter((u) => u.on === p && u.tick > t).length;
      out.most = Math.max(out.most, n);
    }
    if (t > 3 * SERVER_TICK_HZ)
      for (const id of ids) {
        const [p, q] = [place(id), place(near(id))];
        if ((until.get(id)?.tick ?? -99) < t) out.near.push(Math.hypot(p.x - q.x, p.z - q.z));
      }
    for (const id of ids) {
      const p = place(id);
      const was = last.get(id);
      const busy = (until.get(id)?.tick ?? -99) + 1.2 * SERVER_TICK_HZ > t;
      if (!was || busy || Math.hypot(p.x - was.x, p.z - was.z) > 0.1)
        last.set(id, { x: p.x, z: p.z, since: t });
      else out.idle = Math.max(out.idle, t - was.since);
    }
  }
  sim.dispose();
  return out;
}

const count = (f: Fight, by: number) => f.hits.filter((h) => h.by === by).length;

describe('attackers take turns (#372)', () => {
  it.each([3, 5])('%i at once: one strikes at a time, and all get their turn', (enemies) => {
    const one = fight({ enemies: 1 });
    const all = fight({ enemies });
    expect(all.most).toBe(1);
    expect(all.hits.length).toBeLessThan(one.hits.length * 2.3);
    const each = all.ids.map((id) => count(all, id));
    expect(Math.min(...each)).toBeGreaterThan(0);
    expect(Math.max(...each)).toBeLessThanOrEqual(Math.min(...each) * 2);
  });

  it('three on someone walking away land clearly less than three times one', () => {
    const push = () => ({ moveY: 1 });
    const seeds = ['a', 'b', 'c', 'd'];
    const blows = (enemies: number) =>
      seeds.reduce((sum, seed) => sum + fight({ enemies, push, seed }).hits.length, 0);
    const one = blows(1);
    const three = blows(3);
    expect(three).toBeGreaterThan(one);
    expect(three).toBeLessThan(one * 2.4);
  });

  it('two who strike stand apart, so that each can be told from the other', () => {
    // Backing off and coming on, as in a fight.
    const push = (t: number) => ({ moveY: t % 40 < 10 ? 1 : t % 40 < 20 ? -1 : 0 });
    for (const seed of ['a', 'b', 'c']) {
      const { crowded } = fight({ enemies: 2, push, seed });
      expect(crowded).toBeLessThan(0.2);
    }
  });

  it('they give way to one who walks into them, and keep a step of air between', () => {
    // A stride towards them every two seconds, and a stand.
    const push = (t: number) => ({ moveY: t > 40 && t % 40 < 5 ? -1 : 0 });
    for (const enemies of [1, 2, 3]) {
      const { near } = fight({ enemies, push });
      const close = near.filter((d) => d < 1.05).length / near.length;
      expect(close, `${enemies}: share of the time nearer than 1.05 m`).toBeLessThan(0.25);
    }
  });

  it('one or two are as they were', () => {
    // Turns cost them no blows: each lands as many as the same enemy with no turns to take (four
    // at once), seed by seed, a count would follow balance (12 and 24 at 200 ms between blows;
    // 66ddea61 made it 900 ms). Counted over the same span from each one's own first blow: with
    // one blow at a time the second may start a beat after the first and then keeps its pace, so
    // the end of the fight can cut off its last blow, not the turns (#393: 15 against 16, "b").
    const span = (f: Fight, from: number) => f.hits.filter((h) => h.tick >= from);
    for (const seed of ['turns', 'a', 'b', 'c'])
      for (const enemies of [1, 2]) {
        const turns = fight({ enemies, seed });
        const free = fight({ enemies, seed, kind: 'enemy.test-mob' });
        const first = (f: Fight, id: number) => f.hits.find((h) => h.by === id)?.tick ?? Infinity;
        const latest = Math.max(
          ...turns.ids.map((id) => first(turns, id)),
          ...free.ids.map((id) => first(free, id)),
        );
        expect(latest, `${seed} ${enemies}: each lands`).toBeLessThan(Infinity);
        const end = 15 * SERVER_TICK_HZ - latest;
        const own = (f: Fight, i: number) => {
          const id = f.ids[i]!;
          const from = first(f, id);
          return span(f, from).filter((h) => h.by === id && h.tick < from + end).length;
        };
        for (let i = 0; i < enemies; i++)
          expect(own(turns, i), `${seed} ${enemies}, enemy ${i}`).toBe(own(free, i));
      }
  });

  it('those waiting never stand idle', () => {
    expect(fight({ enemies: 4 }).idle).toBeLessThan(SERVER_TICK_HZ);
  });

  it('an enemy says for itself how many at once', () => {
    expect(fight({ enemies: 4, kind: 'enemy.test-mob' }).most).toBeGreaterThan(2);
  });

  it('each player has their own two', () => {
    const far = [
      { x: 0, z: 0 },
      { x: 0, z: 60 },
    ];
    const both = fight({ players: far });
    const alone = fight({}).hits.length;
    for (const p of both.players)
      expect(both.hits.filter((h) => h.on === p).length).toBeGreaterThan(alone * 0.75);
    expect(both.most).toBe(1);
  });

  it('is the same on every run of a seed', () => {
    expect(fight({ seed: 'again' })).toEqual(fight({ seed: 'again' }));
  });

  it('goes on after blows that were blocked: no place is lost', () => {
    const f = fight({ push: () => ({ buttons: INPUT_BUTTON.BLOCK }) });
    expect(f.hits.some((h) => h.blocked)).toBe(true);
    const late = f.hits.filter((h) => h.tick > 10 * SERVER_TICK_HZ);
    expect(new Set(late.map((h) => h.by)).size).toBe(3);
  });
});

describe('takeTurns', () => {
  const taker = (eid: number, more: Partial<TurnTaker> = {}): TurnTaker => ({
    ...{ eid, target: 1, turn: null, turnUntil: -1, turnAt: -1, answers: false },
    ...more,
  });
  const rules = (tick: number, out: number[] = [], busy: number[] = []): TurnRules<TurnTaker> => ({
    ...{ tick, patience: 40, places: () => 2, most: () => Infinity, near: () => true },
    able: (b) => !out.includes(b.eid),
    busy: (b) => busy.includes(b.eid),
  });
  const holders = (all: TurnTaker[]) => all.filter((b) => b.turn !== null).map((b) => b.eid);

  it('gives a stunned or dead one’s place away in the same tick', () => {
    const all = [taker(2), taker(3), taker(4)];
    takeTurns(all, rules(0));
    expect(holders(all)).toEqual([2, 3]);
    takeTurns(all, rules(1, [2], [2, 3]));
    expect(holders(all)).toEqual([3, 4]);
    // Taken out of the world altogether.
    takeTurns(all.slice(0, 2), rules(2, [], [3]));
    expect(holders(all.slice(0, 2))).toEqual([2, 3]);
  });

  it('takes a place back from one that never strikes, or whose target changed', () => {
    const all = [taker(2), taker(3), taker(4)];
    takeTurns(all, rules(0));
    takeTurns(all, rules(39));
    expect(holders(all)).toEqual([2, 3]);
    takeTurns(all, rules(40));
    expect(holders(all)).toContain(4);
    const moved = [taker(2, { turn: 9, turnUntil: 99 }), taker(3), taker(4)];
    takeTurns(moved, rules(0));
    expect(moved.filter((b) => b.turn === 1)).toHaveLength(2);
  });

  it('who has waited longest goes next', () => {
    const all = [taker(2, { turnAt: 30 }), taker(3, { turnAt: 10 }), taker(4, { turnAt: 20 })];
    takeTurns(all, rules(31));
    expect(holders(all)).toEqual([3, 4]);
  });

  it('one that was struck while it waited answers, even with every place taken', () => {
    const all = [taker(2), taker(3), taker(4)];
    takeTurns(all, rules(0));
    all[2]!.answers = true;
    takeTurns(all, rules(1, [], [2, 3]));
    expect(holders(all)).toEqual([2, 3, 4]);
    expect(all[2]!.answers).toBe(false);
  });
});
