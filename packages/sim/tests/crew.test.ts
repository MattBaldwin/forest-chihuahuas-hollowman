import {
  ChihuahuaType,
  DeathRulesType,
  SessionPresetType,
  loadGameContent,
  type ChihuahuaDef,
} from '@fch/content';
import {
  INPUT_BUTTON,
  MAX_PARTY_SIZE,
  MAX_PLAYERS,
  SERVER_TICK_HZ,
  type Intent,
  type SimEvent,
} from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { DEFAULT_STAT_RULES } from '../src/equipment/stats';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type SimOptions } from '../src/sim';
import type { StaticPrimitive } from '../src/physics/static-world';
import type { PlayerStartState } from '../src/start/start-state';

/*
 * Crew rules (#458): every member's passive is in its owner's stats while it is in the party and
 * not taken; the cap; dismissing to the forest; names for every member. The sim decides it all.
 * Real content, flat ground.
 */

const CONTENT = loadGameContent();
const RULES = CONTENT.require(DeathRulesType, 'death-rules.player');
const RECRUIT = CONTENT.all(SessionPresetType)[0]!.chihuahuaEncounters.recruit;
const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);
const type = (id: string): ChihuahuaDef => CONTENT.require(ChihuahuaType, id);

const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], t: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === t);

const base = (stat: keyof typeof DEFAULT_STAT_RULES) => DEFAULT_STAT_RULES[stat].base;

/** One player per id, standing apart on flat ground, each starting with the crew given. */
function room(crews: Record<string, readonly string[]>, extra: Partial<SimOptions> = {}) {
  const players: Record<string, PlayerStartState> = {};
  for (const [id, crew] of Object.entries(crews)) players[id] = { crew };
  const sim = createSim({
    seed: 'crew',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start: { players },
    ...extra,
  });
  const events: SimEvent[] = [];
  const seq: Record<string, number> = {};
  const join = (id: string) => {
    sim.addPlayer(id, { displayName: id.toUpperCase() });
    events.push(...sim.events.drain());
  };
  for (const id of Object.keys(crews)) join(id);
  const run = (n: number, buttons: Record<string, number> = {}) => {
    for (let i = 0; i < n; i++) {
      for (const id of Object.keys(crews)) {
        if (!sim.getPlayerMotion(id)) continue;
        seq[id] = (seq[id] ?? 0) + 1;
        sim.applyInput(id, {
          seq: seq[id],
          tick: sim.tick + 1,
          moveX: 0,
          moveY: 0,
          yaw: 0,
          pitch: 0,
          buttons: buttons[id] ?? 0,
        });
      }
      sim.tickOnce();
      events.push(...sim.events.drain());
    }
  };
  const stats = (id: string) => sim.getStats(id)!;
  const members = (id: string) => sim.getParty(id).members;
  const intent = (id: string, i: Intent) => {
    const outcome = sim.handleIntent(id, i);
    events.push(...sim.events.drain());
    return outcome;
  };
  return { sim, events, join, run, stats, members, intent };
}

describe('passives (#458)', () => {
  it('a member’s passive is in its owner’s stats, from its content, and nobody else’s', () => {
    const r = room({ a: ['chihuahua.standard'], b: [] });
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 2);
    expect(r.stats('b').ARMOR).toBe(base('ARMOR'));
    // Every modifier of a passive with several: ADD and MULTIPLY.
    const r2 = room({ a: ['chihuahua.elder'] });
    expect(r2.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX') + 15);
    expect(r2.stats('a').LIGHT_DURATION).toBeCloseTo(base('LIGHT_DURATION') * 1.1, 10);
  });

  it('two members with the same passive each give theirs', () => {
    const r = room({ a: ['chihuahua.standard', 'chihuahua.standard'] });
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 4);
    const r2 = room({ a: ['chihuahua.puddle', 'chihuahua.puddle'] });
    expect(r2.stats('a').MOVE_SPEED).toBeCloseTo(base('MOVE_SPEED') * 1.04 * 1.04, 10);
  });

  it('is generic: a passive made up for the test works the same way', () => {
    const c = loadGameContent();
    const made = c.require(ChihuahuaType, 'chihuahua.standard') as {
      passive: { modifiers: unknown[] };
    };
    made.passive.modifiers = [{ stat: 'THROW_RANGE', op: 'ADD', value: 3 }];
    const sim = createSim({
      seed: 'crew',
      mode: 'MULTIPLAYER',
      content: c,
      staticWorld: FLAT_GROUND,
      start: { players: { a: { crew: ['chihuahua.standard'] } } },
    });
    sim.addPlayer('a', { displayName: 'A' });
    expect(sim.getStats('a')!.THROW_RANGE).toBe(base('THROW_RANGE') + 3);
    expect(sim.getStats('a')!.ARMOR).toBe(base('ARMOR'));
  });

  it('taken: its passive stops counting at once, and counts again when it is given back', () => {
    const r = room({ a: ['chihuahua.standard', 'chihuahua.moss'] });
    const moss = r.members('a')[1]!;
    expect(r.sim.setPartyMemberTaken('a', moss.instanceId, true)).toBe(true);
    r.events.push(...r.sim.events.drain());
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX'));
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 2);
    // Still in the party, marked taken.
    expect(r.members('a')).toHaveLength(2);
    expect(r.members('a')[1]).toMatchObject({ instanceId: moss.instanceId, taken: true });
    const taken = ofType(r.events, 'PARTY_CHANGED').filter((e) => e.reason === 'TAKEN');
    expect(taken).toHaveLength(1);
    expect(taken[0]).toMatchObject({ audience: 'a', instanceId: moss.instanceId });
    // Taken twice changes nothing.
    expect(r.sim.setPartyMemberTaken('a', moss.instanceId, true)).toBe(false);

    expect(r.sim.setPartyMemberTaken('a', moss.instanceId, false)).toBe(true);
    r.events.push(...r.sim.events.drain());
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX') + 10);
    expect(r.members('a')[1]!.taken).toBeUndefined();
    expect(ofType(r.events, 'PARTY_CHANGED').some((e) => e.reason === 'RETURNED')).toBe(true);
    expect(r.sim.setPartyMemberTaken('a', 'nobody', true)).toBe(false);
  });

  it('the owner hears of every change in their stats, and only when a figure moves', () => {
    const r = room({ a: ['chihuahua.standard'] });
    r.events.length = 0;
    r.run(40);
    expect(ofType(r.events, 'EQUIPMENT_CHANGED').filter((e) => e.reason === 'STATS')).toEqual([]);
    const [member] = r.members('a');
    r.intent('a', { type: 'PARTY_DISMISS', instanceId: member!.instanceId });
    const stats = ofType(r.events, 'EQUIPMENT_CHANGED').filter((e) => e.reason === 'STATS');
    expect(stats).toHaveLength(1);
    expect(stats[0]!.stats?.ARMOR).toBe(base('ARMOR'));
  });
});

describe('passives never count twice (#458)', () => {
  it('through a dropped connection and back', () => {
    const r = room({ a: ['chihuahua.standard'] });
    r.sim.setPlayerConnected('a', false);
    r.run(20);
    // Still theirs while away.
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 2);
    r.sim.setPlayerConnected('a', true);
    r.run(5);
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 2);
  });

  it('leaving and joining again: the party is kept, and the start’s crew is not given twice', () => {
    const r = room({ a: ['chihuahua.standard', 'chihuahua.moss'] });
    r.sim.removePlayer('a');
    r.run(5);
    r.join('a');
    expect(r.members('a').map((m) => m.chihuahuaId)).toEqual([
      'chihuahua.standard',
      'chihuahua.moss',
    ]);
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 2);
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX') + 10);
  });

  it('late join: a player joining a running game gets their passives at once', () => {
    const r = room({ a: [] });
    r.run(100);
    const sim = r.sim;
    // `late` has a crew from the start the server keeps for them.
    const late = createSim({
      seed: 'crew',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
      start: { players: { late: { crew: ['chihuahua.burr'] } } },
    });
    for (let i = 0; i < 100; i++) late.tickOnce();
    late.addPlayer('late', { displayName: 'LATE' });
    expect(late.getStats('late')!.ARMOR).toBe(base('ARMOR') + 3);
    expect(sim.getStats('a')!.ARMOR).toBe(base('ARMOR'));
  });

  it('downed: kept while down; bled out and back at camp: still counted, once', () => {
    const r = room(
      { a: ['chihuahua.standard', 'chihuahua.moss'], b: [] },
      { downedRulesOn: true, deathRules: RULES },
    );
    r.run(10);
    const at = r.sim.getPlayerMotion('a')!;
    const brute = r.sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: at.x, y: 0, z: at.z - 1.2 },
      yaw: Math.PI,
      healthMax: 1000,
      stats: { DAMAGE: 1000 },
    });
    r.sim.setCombatantControl(brute, { buttons: INPUT_BUTTON.ATTACK_HEAVY, yaw: Math.PI });
    r.run(1);
    r.sim.setCombatantControl(brute, { buttons: 0, yaw: Math.PI });
    for (let i = 0; i < 40 && ofType(r.events, 'PLAYER_DOWNED').length === 0; i++) r.run(1);
    r.sim.despawnCombatant(brute);
    expect(ofType(r.events, 'PLAYER_DOWNED')).toHaveLength(1);
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 2);
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX') + 10);
    // A downed owner can still dismiss (the party is the player's, not the body's).
    const moss = r.members('a')[1]!;
    expect(r.intent('a', { type: 'PARTY_DISMISS', instanceId: moss.instanceId })).toEqual({
      ok: true,
    });
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX'));
    r.run(ticks(RULES.bleedOutSeconds) + 1);
    expect(ofType(r.events, 'PLAYER_RESPAWNED')).toHaveLength(1);
    expect(r.members('a').map((m) => m.chihuahuaId)).toEqual(['chihuahua.standard']);
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 2);
  });
});

describe('dismissing (#458)', () => {
  it('leaves the party, its passive ends that tick, and it goes back to the forest, walking off', () => {
    const r = room({ a: ['chihuahua.standard', 'chihuahua.moss'] });
    r.run(5);
    const [standard, moss] = r.members('a');
    const before = r.sim.tick;
    r.events.length = 0;
    expect(r.intent('a', { type: 'PARTY_DISMISS', instanceId: standard!.instanceId })).toEqual({
      ok: true,
    });
    // At once, in the same tick: no tick has run.
    expect(r.sim.tick).toBe(before);
    expect(r.stats('a').ARMOR).toBe(base('ARMOR'));
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX') + 10);
    expect(r.members('a').map((m) => m.instanceId)).toEqual([moss!.instanceId]);
    const changed = ofType(r.events, 'PARTY_CHANGED');
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({
      reason: 'DISMISSED',
      instanceId: standard!.instanceId,
      audience: 'a',
    });
    expect(changed[0]!.party.members).toHaveLength(1);

    // A wild one of its type, beside its owner.
    const owner = r.sim.getPlayerMotion('a')!;
    const wild = Object.keys(r.sim.snapshot().entities)
      .map(Number)
      .filter((eid) => r.sim.wildChihuahua(eid) === 'chihuahua.standard');
    expect(wild).toHaveLength(1);
    const where = () => r.sim.snapshot().entities[wild[0]!]?.transform;
    const start = where()!;
    expect(Math.hypot(start.x - owner.x, start.z - owner.z)).toBeLessThan(2.5);
    // It walks off, and will not listen to its old owner.
    r.run(ticks(6));
    const later = where();
    expect(later).toBeDefined();
    expect(Math.hypot(later!.x - owner.x, later!.z - owner.z)).toBeGreaterThan(
      Math.hypot(start.x - owner.x, start.z - owner.z) + 4,
    );
    expect(
      r.intent('a', { type: 'RECRUIT', targetEntity: wild[0]!, method: 0 } as Intent),
    ).toMatchObject({ ok: false });
    // Then it is gone from the world.
    r.run(ticks(30));
    expect(where()).toBeUndefined();
    expect(r.sim.wildChihuahua(wild[0]!)).toBeUndefined();
  });

  it('refuses what it cannot do, changing nothing', () => {
    const r = room({ a: ['chihuahua.standard'], b: ['chihuahua.moss'] });
    const theirs = r.members('b')[0]!;
    expect(r.intent('a', { type: 'PARTY_DISMISS', instanceId: theirs.instanceId })).toEqual({
      ok: false,
      reason: 'NO_SUCH_MEMBER',
    });
    expect(r.intent('a', { type: 'PARTY_DISMISS', instanceId: 7 } as unknown as Intent)).toEqual({
      ok: false,
      reason: 'INVALID_INTENT',
    });
    expect(r.members('a')).toHaveLength(1);
    expect(r.members('b')).toHaveLength(1);
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 2);
    // A second dismiss of the same one.
    const mine = r.members('a')[0]!;
    expect(r.intent('a', { type: 'PARTY_DISMISS', instanceId: mine.instanceId })).toEqual({
      ok: true,
    });
    expect(r.intent('a', { type: 'PARTY_DISMISS', instanceId: mine.instanceId })).toEqual({
      ok: false,
      reason: 'NO_SUCH_MEMBER',
    });
  });

  it('sending one home to make room ends its passive too', () => {
    const r = room({ a: ['chihuahua.standard', 'chihuahua.moss'] });
    const moss = r.members('a')[1]!;
    expect(r.intent('a', { type: 'PARTY_SEND_HOME', instanceId: moss.instanceId })).toEqual({
      ok: true,
    });
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX'));
    // Sent home is not dismissed: no body comes back to the forest.
    expect(
      Object.keys(r.sim.snapshot().entities).filter(
        (eid) => r.sim.wildChihuahua(Number(eid)) !== undefined,
      ),
    ).toEqual([]);
  });
});

describe('the cap (#458)', () => {
  const offerStandard = (r: ReturnType<typeof room>, extra: object = {}) => {
    const def = type('chihuahua.standard');
    const index = def.recruitment.findIndex((m) => m.kind === 'OFFERING');
    const method = def.recruitment[index]!;
    if (method.kind !== 'OFFERING') throw new Error('not an offering');
    for (const i of method.items) r.sim.giveItem('a', i.item, i.count);
    const me = r.sim.getPlayerMotion('a')!;
    const dog = r.sim.spawnWildChihuahua('chihuahua.standard', { x: me.x, z: me.z - 1.2 }, 0);
    r.run(2);
    const answer = r.intent('a', {
      type: 'RECRUIT',
      targetEntity: dog,
      method: index,
      ...extra,
    } as Intent);
    r.run(ticks(RECRUIT.offerSeconds) + 4);
    return answer;
  };

  it(`a fifth is refused; swapped for a member, the passives follow in the same step`, () => {
    const four = ['chihuahua.moss', 'chihuahua.moss', 'chihuahua.moss', 'chihuahua.moss'];
    expect(four).toHaveLength(MAX_PARTY_SIZE);
    const r = room({ a: four });
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX') + 40);
    expect(offerStandard(r)).toEqual({ ok: false, reason: 'PARTY_FULL' });
    expect(r.members('a')).toHaveLength(MAX_PARTY_SIZE);
    expect(r.stats('a').ARMOR).toBe(base('ARMOR'));
    const first = r.members('a')[0]!.instanceId;
    expect(offerStandard(r, { sendHome: first })).toEqual({ ok: true });
    expect(r.members('a')).toHaveLength(MAX_PARTY_SIZE);
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX') + 30);
    expect(r.stats('a').ARMOR).toBe(base('ARMOR') + 2);
  });

  it('a start cannot give more than the cap', () => {
    const five = Array.from({ length: MAX_PARTY_SIZE + 1 }, () => 'chihuahua.moss');
    const sim = createSim({
      seed: 'crew',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
      start: { players: { a: { crew: five } } },
    });
    expect(() => sim.addPlayer('a', { displayName: 'A' })).toThrow(/no room in the party/);
  });
});

describe('names (#458)', () => {
  it('every member can be named, through the server’s check', () => {
    const r = room({
      a: ['chihuahua.standard', 'chihuahua.moss', 'chihuahua.wick', 'chihuahua.puddle'],
    });
    r.events.length = 0;
    const names = ['Pip', 'Bean', 'Taco', 'Moth'];
    for (const [i, m] of r.members('a').entries()) {
      expect(
        r.intent('a', { type: 'NAME_CHIHUAHUA', instanceId: m.instanceId, name: names[i]! }),
      ).toEqual({ ok: true });
    }
    expect(r.members('a').map((m) => [m.name, m.named])).toEqual(names.map((n) => [n, true]));
    // The check still holds: a name another member has is refused.
    const last = r.members('a')[3]!;
    expect(
      r.intent('a', { type: 'NAME_CHIHUAHUA', instanceId: last.instanceId, name: 'Pip' }),
    ).toEqual({ ok: false, reason: 'DUPLICATE' });
    // Naming changes no stats, and tells nobody about stats.
    expect(ofType(r.events, 'EQUIPMENT_CHANGED').filter((e) => e.reason === 'STATS')).toEqual([]);
  });
});

describe('off in every shipped preset (#458)', () => {
  it('no preset lets a party fill without a start or a test switch, so nobody has passives', () => {
    for (const preset of CONTENT.all(SessionPresetType)) {
      expect(preset.chihuahuaEncounters.enabled, preset.id).toBe(false);
    }
    const sim = createSim({
      seed: 'crew',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
    });
    sim.addPlayer('a', { displayName: 'A' });
    for (let i = 0; i < 200; i++) sim.tickOnce();
    expect(sim.getParty('a').members).toEqual([]);
    expect(sim.getStats('a')).toEqual(
      Object.fromEntries(
        Object.entries(DEFAULT_STAT_RULES).map(([stat, rule]) => [stat, rule.base]),
      ),
    );
  });
});

describe('cost (#458)', () => {
  it(`${MAX_PLAYERS} players with full crews and 40 wild chihuahuas: passives cost nothing per tick`, () => {
    const types = CONTENT.all(ChihuahuaType).map((t) => t.id);
    const crews: Record<string, string[]> = {};
    for (let p = 0; p < MAX_PLAYERS; p++) {
      crews[`p${p}`] = Array.from(
        { length: MAX_PARTY_SIZE },
        (_, i) => types[(p * MAX_PARTY_SIZE + i) % types.length]!,
      );
    }
    const r = room(crews);
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      r.sim.spawnWildChihuahua(types[i % types.length]!, {
        x: Math.cos(a) * 25,
        z: Math.sin(a) * 25,
      });
    }
    const before = Object.fromEntries(Object.keys(crews).map((id) => [id, r.stats(id)]));
    r.events.length = 0;
    r.run(200);
    // Stats are worked out only when a party changes, never by a tick.
    expect(ofType(r.events, 'EQUIPMENT_CHANGED').filter((e) => e.reason === 'STATS')).toEqual([]);
    for (const id of Object.keys(crews)) {
      expect(r.members(id)).toHaveLength(MAX_PARTY_SIZE);
      expect(r.stats(id)).toEqual(before[id]);
    }
  });
});

describe('crew rules from content (#458)', () => {
  it('`samePassive: ONCE` counts a passive once, however many have it', () => {
    const c = loadGameContent();
    for (const preset of c.all(SessionPresetType)) {
      (preset.chihuahuaEncounters.crew as { samePassive: string }).samePassive = 'ONCE';
    }
    const sim = createSim({
      seed: 'crew',
      mode: 'MULTIPLAYER',
      content: c,
      staticWorld: FLAT_GROUND,
      start: {
        players: { a: { crew: ['chihuahua.standard', 'chihuahua.standard', 'chihuahua.burr'] } },
      },
    });
    sim.addPlayer('a', { displayName: 'A' });
    // Standard's once, and Burr's (another passive).
    expect(sim.getStats('a')!.ARMOR).toBe(base('ARMOR') + 2 + 3);
  });

  it('shipped presets give every member’s passive (EACH)', () => {
    for (const preset of CONTENT.all(SessionPresetType)) {
      expect(preset.chihuahuaEncounters.crew.samePassive, preset.id).toBe('EACH');
    }
  });
});

describe('a passive that raises a maximum never heals (#458)', () => {
  it('stamina: the maximum follows the crew, what the player has does not rise with it', () => {
    const r = room({ a: ['chihuahua.moss', 'chihuahua.moss'] });
    const eid = r.sim.playerEntity('a')!;
    const stamina = () => r.sim.getCombatant(eid)!;
    r.run(2);
    // Joined with the base amount: the crew's +20 is room to fill, not a gift.
    expect(stamina().staminaMax).toBe(base('STAMINA_MAX') + 20);
    expect(stamina().stamina).toBe(base('STAMINA_MAX'));
    const [first, second] = r.members('a');
    let last = stamina().stamina;
    const noMore = () => {
      r.run(1);
      expect(stamina().stamina).toBeLessThanOrEqual(Math.min(last, stamina().staminaMax));
      last = stamina().stamina;
    };
    // Taken, given back, taken again, dismissed, in turn: never more than before.
    r.sim.setPartyMemberTaken('a', first!.instanceId, true);
    noMore();
    expect(stamina().staminaMax).toBe(base('STAMINA_MAX') + 10);
    r.sim.setPartyMemberTaken('a', second!.instanceId, true);
    noMore();
    expect(stamina().staminaMax).toBe(base('STAMINA_MAX'));
    r.sim.setPartyMemberTaken('a', first!.instanceId, false);
    noMore();
    r.sim.setPartyMemberTaken('a', second!.instanceId, false);
    noMore();
    expect(stamina().staminaMax).toBe(base('STAMINA_MAX') + 20);
    r.intent('a', { type: 'PARTY_DISMISS', instanceId: first!.instanceId });
    noMore();
    r.intent('a', { type: 'PARTY_DISMISS', instanceId: second!.instanceId });
    noMore();
    expect(stamina().staminaMax).toBe(base('STAMINA_MAX'));
  });

  it('stamina above a lowered maximum is cut to it, and stays cut when the maximum rises again', () => {
    const r = room({ a: ['chihuahua.moss'] });
    const eid = r.sim.playerEntity('a')!;
    const stamina = () => r.sim.getCombatant(eid)!;
    // Rested to the full 110.
    r.run(ticks(20));
    expect(stamina().stamina).toBe(base('STAMINA_MAX') + 10);
    const [moss] = r.members('a');
    r.sim.setPartyMemberTaken('a', moss!.instanceId, true);
    r.run(1);
    expect(stamina().stamina).toBe(base('STAMINA_MAX'));
    r.sim.setPartyMemberTaken('a', moss!.instanceId, false);
    r.run(1);
    expect(stamina().staminaMax).toBe(base('STAMINA_MAX') + 10);
    expect(stamina().stamina).toBeLessThan(base('STAMINA_MAX') + 1);
  });
});

describe('where a dismissed one appears (#458)', () => {
  const box = (x: number, z: number, hx: number, hz: number): StaticPrimitive => ({
    shape: { type: 'BOX', halfExtents: { x: hx, y: 1, z: hz } },
    position: { x, y: 1, z },
  });
  /** `a` alone at (x, z), facing -Z (their left is -X), in a world with `primitives`. */
  const standing = (x: number, z: number, primitives: StaticPrimitive[], crew: string[]) => {
    const r = room({ a: crew }, { staticWorld: { ...FLAT_GROUND, primitives } });
    r.sim.setPlayerMotion('a', { ...r.sim.getPlayerMotion('a')!, x, z, vx: 0, vy: 0, vz: 0 });
    r.run(3);
    return r;
  };
  const wildOf = (r: ReturnType<typeof room>) =>
    Object.keys(r.sim.snapshot().entities)
      .map(Number)
      .filter((eid) => r.sim.wildChihuahua(eid) !== undefined)
      .map((eid) => ({ eid, at: r.sim.snapshot().entities[eid]!.transform! }));
  const dismissAll = (r: ReturnType<typeof room>) => {
    for (const m of r.members('a')) {
      expect(r.intent('a', { type: 'PARTY_DISMISS', instanceId: m.instanceId })).toEqual({
        ok: true,
      });
    }
  };

  it('never in a wall: with one at its owner’s left, it goes to their right', () => {
    const r = standing(30, -30, [box(28.5, -30, 0.5, 2)], ['chihuahua.standard']);
    const owner = r.sim.getPlayerMotion('a')!;
    dismissAll(r);
    const [dog] = wildOf(r);
    expect(dog).toBeDefined();
    expect(dog!.at.x).toBeGreaterThan(owner.x + 1);
  });

  it('never in the fire', () => {
    const fire = createSim({
      seed: 'crew',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
    }).craftingStation;
    // Standing just east of the fire, it lies at their left.
    const r = standing(fire.x + 1.5, fire.z, [], ['chihuahua.standard']);
    dismissAll(r);
    const [dog] = wildOf(r);
    expect(dog).toBeDefined();
    expect(Math.hypot(dog!.at.x - fire.x, dog!.at.z - fire.z)).toBeGreaterThan(fire.radius + 0.5);
  });

  it('crowded, with nowhere clear beside its owner: no body, and it still goes', () => {
    // A pen: walls from 0.8 m to 3 m round the owner on every side.
    const pen = [
      box(30 - 1.9, 30, 1.1, 3),
      box(30 + 1.9, 30, 1.1, 3),
      box(30, 30 - 1.9, 3, 1.1),
      box(30, 30 + 1.9, 3, 1.1),
    ];
    const r = standing(30, 30, pen, ['chihuahua.standard', 'chihuahua.moss']);
    dismissAll(r);
    expect(wildOf(r)).toEqual([]);
    expect(r.members('a')).toEqual([]);
    expect(r.stats('a').ARMOR).toBe(base('ARMOR'));
    expect(r.stats('a').STAMINA_MAX).toBe(base('STAMINA_MAX'));
  });

  it('the last member, and two in one tick: each its own clear spot, the party empty', () => {
    const r = standing(-30, 30, [], ['chihuahua.standard', 'chihuahua.moss']);
    const before = r.sim.tick;
    dismissAll(r);
    expect(r.sim.tick).toBe(before);
    expect(r.members('a')).toEqual([]);
    const dogs = wildOf(r);
    expect(dogs.map((d) => r.sim.wildChihuahua(d.eid)).sort()).toEqual([
      'chihuahua.moss',
      'chihuahua.standard',
    ]);
    const [one, two] = dogs;
    expect(Math.hypot(one!.at.x - two!.at.x, one!.at.z - two!.at.z)).toBeGreaterThan(0.6);
    const changes = ofType(r.events, 'PARTY_CHANGED').filter((e) => e.reason === 'DISMISSED');
    expect(changes.map((e) => e.party.members.length)).toEqual([1, 0]);
    expect(r.stats('a')).toEqual(room({ b: [] }).stats('b'));
  });
});
