import { DeathRulesType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ as TPS, type SimEvent } from '@fch/protocol';
import { beforeAll, describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { ringOneWorld } from './ring-one-world';

/**
 * A beaten player is let be (#394): whoever put them down goes away, by day and by night, and they
 * wake to a moment's peace, unless they start it again themselves.
 */

const CONTENT = loadGameContent();
const RULES = CONTENT.require(DeathRulesType, 'death-rules.player');
const HOLLOWED = 'enemy.hollowed';

function game(
  o: { rules?: Partial<typeof RULES>; players?: string[]; health?: number; seed?: string } = {},
) {
  const ids = o.players ?? ['ann'];
  const sim = createSim({
    seed: o.seed ?? 'mercy',
    mode: ids.length > 1 ? 'MULTIPLAYER' : 'SINGLE_PLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    campfireOn: true,
    nightWavesOn: true,
    enemySpawns: true,
    downedRulesOn: true,
    deathRules: { ...RULES, ...o.rules },
    config: {
      light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } },
      ...(o.health ? { combat: { playerHealthMax: o.health } } : {}),
    },
  });
  const eid = Object.fromEntries(ids.map((id) => [id, sim.addPlayer(id, { displayName: id })]));
  const events: SimEvent[] = [];
  const spot: Record<string, { x: number; z: number }> = {};
  let seq = 0;
  /** `each` sees every tick; `buttons` are held by the first player. */
  const run = (seconds: number, each?: () => void, buttons = 0) => {
    for (let t = 0; t < seconds * TPS; t++) {
      seq++;
      for (const [i, id] of ids.entries()) {
        const at = spot[id];
        const m = sim.getPlayerMotion(id)!;
        if (at) sim.setPlayerMotion(id, { ...m, x: at.x, z: at.z, vx: 0, vz: 0 });
        sim.applyInput(id, {
          seq,
          tick: sim.tick + 1,
          moveX: 0,
          moveY: 0,
          yaw: 0,
          pitch: 0,
          buttons: i === 0 ? buttons : 0,
        });
      }
      sim.tickOnce();
      events.push(...sim.events.drain());
      each?.();
    }
  };
  /** Night, the fire out, and a wave of four Hollowed on its way. */
  const night = () => {
    for (let i = 0; i < 4; i++) sim.mark!.add(eid[ids[0]!]!, 'LEFT_ALIVE', { enemyId: HOLLOWED });
    sim.skipToPhase('NIGHT');
    sim.campfire!.setLit(false);
  };
  const count = (type: SimEvent['type'], reason?: string) =>
    events.filter(
      (e) => e.type === type && (!reason || (e as { reason?: string }).reason === reason),
    ).length;
  return { sim, eid, spot, run, night, events, count };
}

describe('a beaten player is let be (#394)', () => {
  // The physics loads once: not on the first case's time.
  beforeAll(() => game().run(1));

  // Compared seed by seed, not against a count: how often a Hollowed strikes is balance (the
  // playable build's 900 ms between blows, 66ddea61, made it 3 downs without the rules, not 4+).
  // One test a seed: each is two nights of 90 s.
  it.each(['mercy', 'a', 'b', 'c'])(
    'one who does nothing for a minute and a half of the night is put down once or twice with these rules, and more often without them (seed %s)',
    (seed) => {
      const downs = (rules: Partial<typeof RULES>) => {
        const g = game({ rules, seed });
        g.night();
        g.run(90);
        return g.count('PLAYER_DOWNED', 'DOWNED');
      };
      const withThem = downs({});
      expect(withThem).toBeGreaterThan(0);
      expect(withThem).toBeLessThanOrEqual(2);
      expect(downs({ winnersLeave: false, peaceSeconds: 0 })).toBeGreaterThan(withThem);
    },
  );

  it('those who put them down turn away at once, and are only taken away far off and unseen', () => {
    const g = game();
    g.night();
    const last = new Map<number, number>();
    const gone: number[] = [];
    let atDown: number[] | null = null;
    const from = new Map<number, number>();
    let left: number | null = null;
    let striking: number | null = null;
    g.run(150, () => {
      const me = g.sim.getPlayerMotion('ann')!;
      const all = g.sim.snapshot().entities;
      const here = g.sim.waves!.members();
      for (const [eid, d] of last) {
        if (here.includes(eid)) continue;
        gone.push(d);
        last.delete(eid);
      }
      for (const eid of here) {
        const p = all[eid]?.transform;
        if (!p) continue;
        last.set(eid, Math.hypot(p.x - me.x, p.z - me.z));
      }
      const first = g.events.find((e) => e.type === 'PLAYER_DOWNED');
      if (!first) return;
      atDown ??= here.filter((eid) => (last.get(eid) ?? 99) < 4);
      const since = (g.sim.tick - first.tick) / TPS;
      // Whoever was in the middle of a blow has finished it, and nobody begins another.
      if (since === 2) {
        for (const eid of atDown) from.set(eid, last.get(eid)!);
        striking = atDown.filter((eid) => all[eid]?.combat?.action !== 'NONE').length;
      }
      // Four seconds on, still lying there: every one of them has walked on away.
      if (since === 6)
        left = Math.min(...atDown.map((eid) => (last.get(eid) ?? 99) - from.get(eid)!));
    });
    expect(atDown!.length).toBeGreaterThan(0);
    expect(striking).toBe(0);
    expect(left).toBeGreaterThan(3.5);
    expect(gone.length).toBeGreaterThan(0);
    for (const d of gone) expect(d).toBeGreaterThanOrEqual(24.5);
  });

  it('those the forest sent by day walk off too, and are not gone at once', () => {
    const sim = createSim({
      seed: 'mercy-day',
      mode: 'SINGLE_PLAYER',
      content: CONTENT,
      world: ringOneWorld(CONTENT, 'mercy-day'),
      enemySpawns: true,
      enemySpawnTuning: { campClearRadius: 0 },
      downedRulesOn: true,
      deathRules: RULES,
      config: { combat: { playerHealthMax: 1 } },
    });
    sim.addPlayer('ann', { displayName: 'ann' });
    const events: SimEvent[] = [];
    const run = (seconds: number, until = () => false) => {
      for (let t = 0; t < seconds * TPS && !until(); t++) {
        sim.tickOnce();
        events.push(...sim.events.drain());
      }
    };
    const away = () => {
      const me = sim.getPlayerMotion('ann')!;
      return Object.values(sim.snapshot().entities)
        .filter((e) => e.kind === 'ENEMY')
        .map((e) => Math.hypot(e.transform!.x - me.x, e.transform!.z - me.z));
    };
    run(120, () => away().length > 0);
    const foe = Object.values(sim.snapshot().entities).find((e) => e.kind === 'ENEMY')!.transform!;
    // Right in front of it: one blow is enough.
    const m = sim.getPlayerMotion('ann')!;
    const at = { x: foe.x - Math.sin(foe.yaw) * 1.5, z: foe.z - Math.cos(foe.yaw) * 1.5 };
    sim.setPlayerMotion('ann', { ...m, ...at, y: foe.y, vx: 0, vz: 0 });
    run(30, () => events.some((e) => e.type === 'PLAYER_DOWNED'));
    expect(events.some((e) => e.type === 'PLAYER_DOWNED')).toBe(true);
    const near = Math.min(...away());
    expect(near).toBeLessThan(4);
    for (let second = 1; second <= 6; second++) {
      run(1);
      expect(away().length, `${second} s on`).toBeGreaterThan(0);
    }
    expect(Math.min(...away())).toBeGreaterThan(near + 2);
    sim.dispose();
  });

  it('nobody walks past them while they are at peace: whoever comes near turns off', () => {
    const g = game();
    g.night();
    let woke: number | null = null;
    let least = Infinity;
    const near = new Set<number>();
    g.run(150, () => {
      const e = g.events.at(-1);
      if (woke === null && g.count('PLAYER_RESPAWNED') > 0) woke = g.sim.tick;
      if (woke === null || !e || g.sim.tick > woke + RULES.peaceSeconds * TPS) return;
      const me = g.sim.getPlayerMotion('ann')!;
      const all = g.sim.snapshot().entities;
      for (const eid of g.sim.waves!.members()) {
        const p = all[eid]?.transform;
        if (!p) continue;
        const d = Math.hypot(p.x - me.x, p.z - me.z);
        // Those who were there as they fell are on their way out.
        if (g.sim.tick < woke + 10 * TPS && d < 10) near.add(eid);
        if (!near.has(eid)) least = Math.min(least, d);
      }
    });
    expect(woke).not.toBeNull();
    expect(least).toBeGreaterThan(5);
  });

  it('they go for someone else who is still standing, and do not leave', () => {
    const g = game({ players: ['ann', 'bob'], health: 40 });
    g.spot.ann = { x: 0, z: 20 };
    g.spot.bob = { x: 3, z: 20 };
    g.night();
    const downs = () => g.events.filter((e) => e.type === 'PLAYER_DOWNED' && e.reason === 'DOWNED');
    while (downs().length < 2 && g.sim.tick < 200 * TPS) g.run(1 / TPS);
    expect(downs()).toHaveLength(2);
    expect(downs()[1]!.tick - downs()[0]!.tick).toBeLessThan(12 * TPS);
  });

  it('one that keeps a place of its own goes back to it, and is not taken away', () => {
    const g = game({ health: 20 });
    g.spot.ann = { x: 0, z: 40 };
    const h = g.sim.spawnEnemy(HOLLOWED, { x: 0, z: 44 });
    g.run(6);
    expect(g.count('PLAYER_DOWNED', 'DOWNED')).toBe(1);
    delete g.spot.ann;
    g.run(60);
    expect(g.sim.getAi(h)).toBeDefined();
  });

  it(`${RULES.peaceSeconds} s of peace after waking: near, but not after them, and then it is`, () => {
    const g = game({ health: 20 });
    g.spot.ann = { x: 0, z: 40 };
    const h = g.sim.spawnEnemy(HOLLOWED, { x: 0, z: 44 });
    while (g.count('PLAYER_RESPAWNED') === 0 && g.sim.tick < 40 * TPS) g.run(1 / TPS);
    expect(g.count('PLAYER_RESPAWNED')).toBe(1);
    const woke = g.sim.tick;
    // Right beside it, in plain sight.
    let after: number | null = null;
    g.run(RULES.peaceSeconds + 20, () => {
      const p = g.sim.snapshot().entities[h]!.transform!;
      if (after === null) g.spot.ann = { x: p.x, z: p.z + 3 };
      if (after === null && g.sim.getAi(h)!.state === 'CHASE') after = g.sim.tick - woke;
    });
    expect(after).not.toBeNull();
    expect(after! / TPS).toBeGreaterThanOrEqual(RULES.peaceSeconds - 0.1);
  });

  it('the peace is over as soon as they strike', () => {
    const g = game({ health: 20 });
    g.spot.ann = { x: 0, z: 40 };
    const h = g.sim.spawnEnemy(HOLLOWED, { x: 0, z: 44 });
    while (g.count('PLAYER_RESPAWNED') === 0 && g.sim.tick < 40 * TPS) g.run(1 / TPS);
    const near = () => {
      const p = g.sim.snapshot().entities[h]!.transform!;
      g.spot.ann = { x: p.x, z: p.z + 1.1 };
    };
    for (let i = 0; i < 20 && g.sim.getAi(h)!.state !== 'CHASE'; i++) {
      g.run(1 / TPS, near, INPUT_BUTTON.ATTACK_LIGHT);
      g.run(0.7, near);
      if (['CHASE', 'ATTACK'].includes(g.sim.getAi(h)!.state)) break;
    }
    expect(['CHASE', 'ATTACK']).toContain(g.sim.getAi(h)!.state);
  });
});
