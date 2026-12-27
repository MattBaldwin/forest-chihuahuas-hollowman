import {
  EnemyTableType,
  EnemyType,
  MarkRulesType,
  MarkSourceType,
  loadGameContent,
  type EnemyTableDef,
} from '@fch/content';
import { INPUT_BUTTON, type Phase, type SimEvent } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { createWaves, planWave, waveSize } from '../src/mark/waves';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/**
 * The night's wave (#51): sized from the room's total Mark, mostly the kinds the players angered,
 * spawned out of sight beyond every light and away from anyone out in the forest, a few at a time
 * up to a cap, walking to camp; gone, unseen, at dawn.
 */

const CONTENT = loadGameContent();
const RULES = CONTENT.all(MarkRulesType)[0]!;
const WAVES = RULES.waves;
const LEFT = CONTENT.all(MarkSourceType).find((s) => s.kind === 'LEFT_ALIVE')!.amount!;
const TPS = 20;
const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

describe('wave size (#51)', () => {
  it('grows with the room total, but ten players do not bring ten times the wave', () => {
    // A hard day each: three enemies left alive and one hostile place.
    const each = 3 * LEFT + 3;
    const sizes = [1, 4, 10].map((n) => waveSize(WAVES, each * n, n));
    // The table the issue asks for (recorded in ADR 0085): 1 → 6, 4 → 12, 10 → 19.
    expect(sizes).toEqual([6, 12, 19]);
    expect(sizes[1]! / sizes[0]!).toBeLessThanOrEqual(2);
    expect(sizes[2]! / sizes[0]!).toBeLessThan(3.5);
    // Never past the cap, however marked the room.
    expect(waveSize(WAVES, 10_000, 10)).toBe(WAVES.maxTotal);
    expect(waveSize(WAVES, 0, 4)).toBe(0);
    // Unless a game wants some every night: then never fewer, and more Mark still brings more.
    expect([0, 2, 40].map((n) => waveSize({ ...WAVES, atLeast: 3 }, n, 1))).toEqual([3, 3, 20]);
    expect(waveSize({ ...WAVES, atLeast: 3 }, 0, 0)).toBe(0);
  });
});

describe('wave composition (#51)', () => {
  const tables = new Map<string, EnemyTableDef>(CONTENT.all(EnemyTableType).map((t) => [t.id, t]));
  const tablesFor = (zone: string) =>
    zone === 'zone.whispering-pines' ? [tables.get('enemy-table.whispering-pines')!] : [];

  it('mostly the kinds angered, the rest from those zones’ night tables', () => {
    const rng = createRng('waves');
    const kinds = planWave(
      WAVES,
      400,
      new Map([['enemy.rattler', 9]]),
      new Map([['zone.whispering-pines', 9]]),
      tablesFor,
      rng,
    );
    expect(kinds).toHaveLength(400);
    const rattlers = kinds.filter((k) => k === 'enemy.rattler').length / 400;
    // angeredShare of them, plus the table's own rattlers in the rest.
    expect(rattlers).toBeGreaterThan(WAVES.angeredShare);
    const table = new Set<string>(
      tables.get('enemy-table.whispering-pines')!.entries.map((e) => e.enemy),
    );
    expect(kinds.every((k) => k === 'enemy.rattler' || table.has(k))).toBe(true);
    expect(new Set(kinds).size).toBeGreaterThan(1);
  });

  it('weights the angered kinds by the Mark each gave', () => {
    const kinds = planWave(
      { ...WAVES, angeredShare: 1 },
      300,
      new Map([
        ['enemy.hollowed', 3],
        ['enemy.snot-meat', 1],
      ]),
      new Map(),
      tablesFor,
      createRng('weights'),
    );
    const share = kinds.filter((k) => k === 'enemy.hollowed').length / 300;
    expect(share).toBeGreaterThan(0.65);
    expect(share).toBeLessThan(0.85);
  });

  it('is the same for the same seed', () => {
    const plan = () =>
      planWave(
        WAVES,
        20,
        new Map([['enemy.hollowed', 4]]),
        new Map([['zone.whispering-pines', 4]]),
        tablesFor,
        createRng('same'),
      );
    expect(plan()).toEqual(plan());
  });
});

function night(
  o: {
    spawns?: boolean;
    downed?: boolean;
    atLeast?: number;
    players?: Record<string, { x: number; z: number }>;
  } = {},
) {
  const sim = createSim({
    seed: 'waves',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    campfireOn: true,
    nightWavesOn: true,
    enemySpawns: o.spawns ?? true,
    ...(o.downed ? { downedRulesOn: true } : {}),
    ...(o.atLeast === undefined ? {} : { nightWaveAtLeast: o.atLeast }),
    config: { light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } } },
  });
  const ids: Record<string, number> = {};
  for (const [id, at] of Object.entries(o.players ?? { ann: { x: 0, z: 2 } })) {
    sim.addPlayer(id, { displayName: id });
    const m = sim.getPlayerMotion(id)!;
    sim.setPlayerMotion(id, { ...m, x: at.x, z: at.z, vx: 0, vy: 0, vz: 0 });
    ids[id] = sim.playerEntity(id)!;
  }
  sim.events.drain();
  let seq = 0;
  const run = (ticks: number) => {
    const out: SimEvent[] = [];
    for (let i = 0; i < ticks; i++) {
      seq++;
      for (const id of Object.keys(ids)) {
        // Everyone faces +Z, so spawns behind them are out of sight.
        sim.applyInput(id, {
          seq,
          tick: sim.tick + 1,
          moveX: 0,
          moveY: 0,
          yaw: Math.PI,
          pitch: 0,
          buttons: 0,
        });
      }
      sim.tickOnce();
      out.push(...sim.events.drain());
    }
    return out;
  };
  const pos = (eid: number) => {
    const t = sim.snapshot().entities[eid]?.transform;
    return t ? { x: t.x, z: t.z } : null;
  };
  return { sim, ids, run, pos };
}

describe('the night’s wave in the sim (#51)', () => {
  describe('a night, and its dawn', () => {
    let game: ReturnType<typeof night>;
    beforeAll(() => {
      game = night({ players: { ann: { x: 0, z: 2 }, bo: { x: 36, z: 0 } } });
    });

    it('comes from the dark at night, beyond the light, a few at a time, and walks to camp', () => {
      const { sim, ids, run, pos } = game;
      // Ann angered Rattlers and Hollowed today.
      for (let i = 0; i < 4; i++)
        sim.mark!.add(ids.ann!, 'LEFT_ALIVE', { enemyId: 'enemy.hollowed' });
      for (let i = 0; i < 4; i++)
        sim.mark!.add(ids.ann!, 'LEFT_ALIVE', { enemyId: 'enemy.rattler' });
      // Announced at nightfall, the end of dusk.
      sim.skipToPhase('NIGHT');
      const dusk = ofType(sim.events.drain(), 'DUSK_SUMMARY')[0]!;
      const expected = waveSize(WAVES, 8 * LEFT, 2);
      expect(expected).toBeLessThanOrEqual(WAVES.liveCap);
      expect(dusk).toMatchObject({ total: 8 * LEFT, wave: expected });
      expect(dusk.kinds).toEqual(expect.arrayContaining(['enemy.hollowed', 'enemy.rattler']));
      const spawned: { eid: number; x: number; z: number; kind: string }[] = [];
      let mostAlive = 0;
      // All spawned within half a minute, and well on their way to camp a little later (#394).
      const seconds = 40;
      for (let t = 0; t < seconds * TPS; t++) {
        for (const e of ofType(run(1), 'ENEMIES')) {
          for (const x of e.enemies) {
            const p = pos(x.entity)!;
            spawned.push({ eid: x.entity, x: p.x, z: p.z, kind: x.enemyId });
          }
        }
        mostAlive = Math.max(mostAlive, sim.waves!.members().length);
      }
      expect(spawned.length).toBe(expected);
      expect(sim.waves!.queued()).toHaveLength(0);
      expect(mostAlive).toBeLessThanOrEqual(WAVES.liveCap);
      for (const s of spawned) {
        const fromCamp = Math.hypot(s.x, s.z);
        expect(fromCamp).toBeGreaterThanOrEqual(WAVES.minFromCamp - 0.01);
        // Never close to Bo, who is out in the forest.
        expect(Math.hypot(s.x - 36, s.z)).toBeGreaterThanOrEqual(WAVES.fairDistance);
      }
      const angered = spawned.filter(
        (s) => s.kind === 'enemy.hollowed' || s.kind === 'enemy.rattler',
      );
      expect(angered.length).toBe(spawned.length);
      // They head for camp.
      const closer = spawned.filter((s) => {
        const p = pos(s.eid);
        return p && Math.hypot(p.x, p.z) < Math.hypot(s.x, s.z) - 3;
      });
      expect(closer.length).toBeGreaterThan(spawned.length / 2);
    });

    it('at dawn its survivors are gone', () => {
      const { sim, run } = game;
      expect(sim.waves!.members().length).toBeGreaterThan(0);
      // At dawn the survivors are gone once no one sees them, within 90 s. Nothing joins a wave
      // at dawn (none is queued), so the first second with none left is the answer.
      sim.skipToPhase('DAWN');
      let gone = 0;
      while (gone < 90 && sim.waves!.members().length > 0) {
        run(TPS);
        gone++;
      }
      expect(sim.waves!.members()).toHaveLength(0);
      expect(gone).toBeLessThanOrEqual(90);
    });
  });

  it('a player downed at nightfall still counts: the wave is the one the summary announced', () => {
    const { sim, ids, run, pos } = night({
      downed: true,
      players: { ann: { x: 0, z: 2 }, bo: { x: 3, z: 2 } },
    });
    for (let i = 0; i < 4; i++)
      sim.mark!.add(ids.ann!, 'LEFT_ALIVE', { enemyId: 'enemy.hollowed' });
    sim.skipToPhase('DUSK');
    const seen: SimEvent[] = sim.events.drain();
    // Ann is knocked down at dusk (a heavy blow from right in front of her).
    const at = pos(ids.ann!)!;
    const brute = sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: at.x, y: 0, z: at.z - 1.2 },
      yaw: Math.PI,
      healthMax: 1000,
      stats: { DAMAGE: 1000 },
    });
    sim.setCombatantControl(brute, { buttons: INPUT_BUTTON.ATTACK_HEAVY, yaw: Math.PI });
    let downed = false;
    for (let i = 0; i < 40 && !downed; i++) {
      const tick = run(1);
      seen.push(...tick);
      downed = ofType(tick, 'PLAYER_DOWNED').some((e) => e.entityId === ids.ann);
      sim.setCombatantControl(brute, { buttons: 0, yaw: Math.PI });
    }
    sim.despawnCombatant(brute);
    expect(downed).toBe(true);
    sim.skipToPhase('NIGHT');
    seen.push(...sim.events.drain());
    // The last word before the night, whenever it came.
    const summary = ofType(seen, 'DUSK_SUMMARY').at(-1)!;
    expect(summary.players.map((p) => p.entityId)).toContain(ids.ann);
    expect(summary.wave).toBeGreaterThan(0);
    run(1);
    expect(sim.waves!.queued().length + sim.waves!.members().length).toBe(summary.wave);
  });

  it('holds the rest back at the live cap until some fall', () => {
    const { sim, ids, run } = night();
    for (let i = 0; i < 40; i++)
      sim.mark!.add(ids.ann!, 'LEFT_ALIVE', { enemyId: 'enemy.hollowed' });
    sim.skipToPhase('NIGHT');
    const every = WAVES.spawnEverySeconds * TPS;
    run(every * (WAVES.liveCap + 4));
    expect(sim.waves!.members()).toHaveLength(WAVES.liveCap);
    expect(sim.waves!.queued()).toHaveLength(WAVES.maxTotal - WAVES.liveCap);
    // Two fall: two more come, one spawn at a time.
    for (const eid of sim.waves!.members().slice(0, 2)) sim.despawnCombatant(eid);
    run(every * 4);
    expect(sim.waves!.members()).toHaveLength(WAVES.liveCap);
    expect(sim.waves!.queued()).toHaveLength(WAVES.maxTotal - WAVES.liveCap - 2);
  });

  it('no Mark, no wave', () => {
    const { sim, run } = night();
    sim.skipToPhase('NIGHT');
    run(60 * TPS);
    expect(sim.waves!.members()).toHaveLength(0);
  });

  it('`nightWaveAtLeast` are announced even without any Mark', () => {
    const { sim } = night({ atLeast: 3 });
    sim.skipToPhase('NIGHT');
    expect(ofType(sim.events.drain(), 'DUSK_SUMMARY')[0]).toMatchObject({ total: 0, wave: 3 });
  });

  it('says so at nightfall when enemy spawning is off, and sends no one', () => {
    const { sim, ids, run } = night({ spawns: false });
    sim.mark!.set(ids.ann!, 40);
    sim.skipToPhase('NIGHT');
    expect(ofType(sim.events.drain(), 'DUSK_SUMMARY')[0]).toMatchObject({
      total: 40,
      wave: 0,
      waveOff: 'ENEMY_SPAWNS_OFF',
    });
    run(60 * TPS);
    expect(sim.waves!.members()).toHaveLength(0);
  });

  it('is off unless switched on: no Mark, no wave, as before', () => {
    const sim = createSim({
      seed: 'waves',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
    });
    expect(sim.mark).toBeUndefined();
    expect(sim.waves).toBeUndefined();
  });
});

describe('where the wave may appear (#51)', () => {
  const hollowed = CONTENT.require(EnemyType, 'enemy.hollowed');
  function waves(o: {
    watched?: (x: number, z: number) => boolean;
    light?: (x: number, z: number) => number;
    players?: { eid: number; x: number; z: number }[];
    walkable?: (x: number, z: number) => boolean;
    /** Members stay alive where they spawned (default: each falls at once). */
    stay?: boolean;
    /** Nobody was angered, and this many come all the same. */
    atLeast?: number;
  }) {
    const spawned: { x: number; z: number }[] = [];
    const sentTo: { x: number; z: number }[] = [];
    let phase: Phase = 'DUSK';
    let next = 100;
    const at = new Map<number, { x: number; z: number }>();
    const gone: number[] = [];
    const w = createWaves({
      rules: { ...WAVES, atLeast: o.atLeast ?? 0 },
      rng: createRng('where'),
      dt: 1 / TPS,
      phase: () => phase,
      enabled: () => true,
      camp: { x: 0, z: 0 },
      players: () => o.players ?? [{ eid: 1, x: 0, z: 0 }],
      tonight: () => ({
        players: [1],
        total: o.atLeast ? 0 : 1000,
        angered: new Map(o.atLeast ? [] : [['enemy.hollowed', 1]]),
        zones: new Map(),
      }),
      home: () => 'zone.whispering-pines',
      tablesFor: (zone) =>
        o.atLeast && zone === 'zone.whispering-pines'
          ? [CONTENT.require(EnemyTableType, 'enemy-table.whispering-pines')]
          : [],
      enemy: () => hollowed,
      walkable: o.walkable ?? (() => true),
      watched: o.watched ?? (() => false),
      sourceLight: o.light ?? (() => 0),
      insideFire: (x, z) => Math.hypot(x, z) < 10,
      spawn: (_id, x, z) => {
        spawned.push({ x, z });
        at.set(next, { x, z });
        return next++;
      },
      despawn: (eid) => {
        gone.push(eid);
        at.delete(eid);
      },
      summon: (_eid, x, z) => sentTo.push({ x, z }),
      sendTo: (_eid, x, z) => sentTo.push({ x, z }),
      alive: (eid) => (o.stay ? at.has(eid) : false),
      exists: (eid) => (o.stay ? at.has(eid) : true),
      position: (eid) => at.get(eid) ?? null,
    });
    const run = (seconds: number) => {
      for (let t = 0; t < seconds * TPS; t++) w.spawner(t);
    };
    return {
      spawned,
      sentTo,
      gone,
      members: () => w.members(),
      night() {
        phase = 'NIGHT';
        run(WAVES.spawnEverySeconds * (WAVES.maxTotal + 2));
      },
      dawn(seconds: number) {
        phase = 'DAWN';
        run(seconds);
      },
    };
  }

  it('nobody angered: as many as come at least, from the tables of the zone camp is in', () => {
    const w = waves({ atLeast: 3, stay: true });
    w.night();
    expect(w.spawned).toHaveLength(3);
  });

  it('never where anyone is looking', () => {
    const w = waves({ watched: (_x, z) => z > 0 });
    w.night();
    expect(w.spawned).toHaveLength(WAVES.maxTotal);
    expect(w.spawned.every((p) => p.z <= 0)).toBe(true);
    // Each is sent to camp.
    expect(w.sentTo.every((p) => p.x === 0 && p.z === 0)).toBe(true);
  });

  it('never under a light', () => {
    const w = waves({ light: (x) => (x > 0 ? 0.5 : 0) });
    w.night();
    expect(w.spawned).toHaveLength(WAVES.maxTotal);
    expect(w.spawned.every((p) => p.x <= 0)).toBe(true);
  });

  it('never within a fair distance of a player out in the forest; a player in camp does not count', () => {
    const out = { eid: 2, x: 40, z: 0 };
    const w = waves({ players: [{ eid: 1, x: 0, z: 0 }, out] });
    w.night();
    expect(w.spawned).toHaveLength(WAVES.maxTotal);
    for (const p of w.spawned) {
      expect(Math.hypot(p.x - out.x, p.z - out.z)).toBeGreaterThanOrEqual(WAVES.fairDistance);
      const fromCamp = Math.hypot(p.x, p.z);
      expect(fromCamp).toBeGreaterThanOrEqual(WAVES.minFromCamp);
      expect(fromCamp).toBeLessThanOrEqual(WAVES.maxFromCamp);
    }
  });

  it('at dawn, a survivor someone is watching stays until they look away', () => {
    let looking = false;
    const w = waves({ stay: true, watched: () => looking });
    w.night();
    expect(w.members()).toHaveLength(WAVES.liveCap);
    looking = true;
    w.dawn(10);
    expect(w.gone).toHaveLength(0);
    // Sent away from camp, to the leaving distance.
    const away = w.sentTo.slice(-WAVES.liveCap);
    for (const p of away) expect(Math.hypot(p.x, p.z)).toBeCloseTo(WAVES.leaveDistance, 5);
    looking = false;
    w.dawn(1);
    expect(w.members()).toHaveLength(0);
    expect(w.gone).toHaveLength(WAVES.liveCap);
  });

  it('at dawn, each leaves for somewhere it can stand, not into a lake or off the map', () => {
    // Nowhere to stand further out than the map's edge, nor in the lake north of camp.
    const dry = (x: number, z: number) => Math.hypot(x, z) < 70 && !(z > 5 && Math.abs(x) < z);
    let looking = false;
    const w = waves({ stay: true, watched: () => looking, walkable: dry });
    w.night();
    const came = w.spawned.slice(0, WAVES.liveCap);
    looking = true;
    w.dawn(1);
    const away = w.sentTo.slice(-WAVES.liveCap);
    expect(came).toHaveLength(away.length);
    away.forEach((p, i) => {
      expect(dry(p.x, p.z)).toBe(true);
      // Away from camp all the same, and not across it.
      expect(Math.hypot(p.x, p.z)).toBeGreaterThan(40);
      expect(p.x * came[i]!.x + p.z * came[i]!.z).toBeGreaterThan(0);
    });
  });

  it('waits rather than break a rule: nowhere unseen, no one comes', () => {
    const w = waves({ watched: () => true });
    w.night();
    expect(w.spawned).toHaveLength(0);
  });
});
