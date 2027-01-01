import {
  ChihuahuaType,
  EnemyType,
  SessionPresetType,
  loadGameContent,
  type ContentRegistry,
} from '@fch/content';
import { INPUT_BUTTON, MAX_PARTY_SIZE, type Intent, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type SimOptions } from '../src/sim';

/*
 * Recruiting wild chihuahuas (#64): offerings and trials as data, every outcome decided by the sim.
 * Real content, flat ground; dogs placed by hand. Types are picked by what their content asks.
 */

const CONTENT = loadGameContent();
const RECRUIT = CONTENT.all(SessionPresetType)[0]!.chihuahuaEncounters.recruit;
const TICKS_PER_SECOND = 20;

type Method = ReturnType<typeof CONTENT.require<typeof ChihuahuaType>>['recruitment'][number];
const methodOf = (id: string, kind: string, challenge?: string) => {
  const def = CONTENT.require(ChihuahuaType, id);
  const index = def.recruitment.findIndex(
    (m: Method) =>
      m.kind === kind &&
      (challenge === undefined || ('challenge' in m && m.challenge === challenge)),
  );
  if (index < 0) throw new Error(`${id} has no ${kind} ${challenge ?? ''}`);
  return { index, method: def.recruitment[index]! };
};

const facing = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.atan2(-(b.x - a.x), -(b.z - a.z));

const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

function tuned(change: (c: ContentRegistry) => void): ContentRegistry {
  const c = loadGameContent();
  change(c);
  return c;
}

/** A field with players by id, each standing where given and facing the dog they act on. */
function field(
  o: {
    content?: ContentRegistry;
    players?: Record<string, { x: number; z: number }>;
  } & Partial<SimOptions> = {},
) {
  const { content = CONTENT, players = { p: { x: 0, z: 0 } }, ...rest } = o;
  const sim = createSim({
    seed: 'recruit',
    mode: 'SINGLE_PLAYER',
    content,
    staticWorld: FLAT_GROUND,
    ...rest,
  });
  const seq: Record<string, number> = {};
  for (const [id, at] of Object.entries(players)) {
    sim.addPlayer(id, { displayName: id.toUpperCase() });
    const m = sim.getPlayerMotion(id)!;
    sim.setPlayerMotion(id, { ...m, x: at.x, z: at.z, vx: 0, vy: 0, vz: 0 });
    seq[id] = 0;
  }
  sim.events.drain();
  const pos = (eid: number) => {
    const t = sim.snapshot().entities[eid]?.transform;
    return t ? { x: t.x, z: t.z } : null;
  };
  /** What each player does this tick: buttons, forward move, and the entity they face. */
  type Act = { buttons?: number; moveY?: number; face?: number };
  const tickWith = (acts: Record<string, Act> = {}) => {
    for (const id of Object.keys(players)) {
      const a = acts[id] ?? {};
      const me = pos(sim.playerEntity(id)!);
      const target = a.face !== undefined ? pos(a.face) : null;
      sim.applyInput(id, {
        seq: ++seq[id]!,
        tick: sim.tick + 1,
        moveX: 0,
        moveY: a.moveY ?? 0,
        yaw: me && target ? facing(me, target) : 0,
        pitch: 0,
        buttons: a.buttons ?? 0,
      });
    }
    sim.tickOnce();
    return sim.events.drain();
  };
  const run = (ticks: number, acts: Record<string, Act> = {}) => {
    const out: SimEvent[] = [];
    for (let i = 0; i < ticks; i++) out.push(...tickWith(acts));
    return out;
  };
  const dog = (type: string, at: { x: number; z: number }) => sim.spawnWildChihuahua(type, at, 0);
  const intent = (id: string, i: Intent) => sim.handleIntent(id, i);
  const recruit = (id: string, dogEid: number, method: number, extra: object = {}) =>
    intent(id, { type: 'RECRUIT', targetEntity: dogEid, method, ...extra } as Intent);
  const count = (id: string, itemId: string) =>
    (sim.getInventory(id)?.slots ?? []).reduce(
      (n, s) => n + (s?.itemId === itemId ? s.count : 0),
      0,
    );
  const exists = (eid: number) => sim.snapshot().entities[eid] !== undefined;
  return { sim, run, tickWith, dog, recruit, intent, count, exists, pos };
}

/** Recruit a Standard by its offering, as player `id` (who is given the marshmallow). */
function offerStandard(f: ReturnType<typeof field>, id = 'p', extra: object = {}) {
  const { index, method } = methodOf('chihuahua.standard', 'OFFERING');
  if (method.kind !== 'OFFERING') throw new Error('not an offering');
  for (const i of method.items) f.sim.giveItem(id, i.item, i.count);
  const me = f.pos(f.sim.playerEntity(id)!)!;
  const d = f.dog('chihuahua.standard', { x: me.x, z: me.z - 1.2 });
  f.run(2, { [id]: { face: d } });
  const answer = f.recruit(id, d, index, extra);
  const events = [
    ...f.run(Math.ceil(RECRUIT.offerSeconds * TICKS_PER_SECOND) + 4, { [id]: { face: d } }),
  ];
  return { dog: d, answer, events };
}

describe('recruiting by offering (#64)', () => {
  it('takes the whole ask at once when the offer is held out, and it joins under its type’s name', () => {
    const f = field();
    const { dog, answer, events } = offerStandard(f);
    expect(answer).toEqual({ ok: true });
    expect(ofType(events, 'INTERACTION_STARTED')[0]).toMatchObject({
      target: { kind: 'CHIHUAHUA', id: dog },
      durationMs: RECRUIT.offerSeconds * 1000,
    });
    const recruited = ofType(events, 'CHIHUAHUA_RECRUITED');
    expect(recruited).toHaveLength(1);
    // Announced to the room: no audience.
    expect(recruited[0]!.audience).toBeUndefined();
    expect(recruited[0]).toMatchObject({
      playerId: 'p',
      chihuahuaId: 'chihuahua.standard',
      name: 'Standard',
    });
    expect(f.count('p', 'item.marshmallow')).toBe(0);
    expect(f.exists(dog)).toBe(false);
    const party = f.sim.getParty('p');
    expect(party).toMatchObject({ version: 1, owner: 'p' });
    expect(party.members).toEqual([
      expect.objectContaining({
        chihuahuaId: 'chihuahua.standard',
        name: 'Standard',
        named: false,
        level: 1,
        version: 1,
      }),
    ]);
    // Private to the owner.
    expect(ofType(events, 'PARTY_CHANGED')).toEqual([
      expect.objectContaining({ audience: 'p', reason: 'RECRUITED' }),
    ]);
    const xp = ofType(events, 'XP_CHANGED');
    expect(xp.some((e) => e.source === 'RECRUITMENT' && e.gained > 0)).toBe(true);
  });

  it('without everything it asks for: refused, saying what is missing and how many the player has', () => {
    const f = field();
    const { index } = methodOf('chihuahua.puddle', 'OFFERING');
    f.sim.giveItem('p', 'item.marshmallow', 1);
    const d = f.dog('chihuahua.puddle', { x: 0, z: -1.2 });
    expect(f.recruit('p', d, index)).toEqual({ ok: false, reason: 'MISSING_ITEMS' });
    const events = f.run(1);
    expect(ofType(events, 'RECRUIT_REFUSED')).toEqual([
      expect.objectContaining({
        audience: 'p',
        reason: 'MISSING_ITEMS',
        missing: [{ itemId: 'item.marshmallow', needed: 2, have: 1 }],
      }),
    ]);
    // Asking is no insult: no growl, and nothing taken.
    expect(ofType(events, 'CREATURE_WARNED')).toEqual([]);
    expect(f.count('p', 'item.marshmallow')).toBe(1);
  });

  it('a wrong offer: it growls (a warning first) and takes nothing', () => {
    const f = field();
    const { index } = methodOf('chihuahua.standard', 'OFFERING');
    f.sim.giveItem('p', 'item.wood', 3);
    const d = f.dog('chihuahua.standard', { x: 0, z: -1.2 });
    const answer = f.recruit('p', d, index, { items: [{ itemId: 'item.wood', count: 3 }] });
    expect(answer).toEqual({ ok: false, reason: 'WRONG_OFFER' });
    expect(ofType(f.run(1), 'CREATURE_WARNED')).toHaveLength(1);
    expect(f.count('p', 'item.wood')).toBe(3);
    expect(f.sim.getParty('p').members).toEqual([]);
  });

  it('moving off mid-offer stops it: nothing taken, nothing joins', () => {
    const f = field();
    const { index } = methodOf('chihuahua.standard', 'OFFERING');
    f.sim.giveItem('p', 'item.marshmallow', 1);
    const d = f.dog('chihuahua.standard', { x: 0, z: -1.2 });
    f.run(2, { p: { face: d } });
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    const events = f.run(TICKS_PER_SECOND * 3, { p: { face: d, moveY: -1 } });
    expect(ofType(events, 'INTERACTION_ENDED')[0]).toMatchObject({
      outcome: 'INTERRUPTED',
      reason: 'MOVED',
    });
    expect(ofType(events, 'CHIHUAHUA_RECRUITED')).toEqual([]);
    expect(f.count('p', 'item.marshmallow')).toBe(1);
    expect(f.exists(d)).toBe(true);
  });

  it('items gone by the time the offer completes: refused, nothing taken, nothing joins', () => {
    const f = field();
    const { index } = methodOf('chihuahua.standard', 'OFFERING');
    f.sim.giveItem('p', 'item.marshmallow', 1);
    const d = f.dog('chihuahua.standard', { x: 0, z: -1.2 });
    f.run(2, { p: { face: d } });
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    f.run(5, { p: { face: d } });
    const stack = f.sim.getInventory('p')!.slots.find((s) => s?.itemId === 'item.marshmallow')!;
    expect(
      f.intent('p', { type: 'DROP_ITEM', itemInstanceId: stack.instanceId, count: 1 }),
    ).toEqual({ ok: true });
    const events = f.run(Math.ceil(RECRUIT.offerSeconds * TICKS_PER_SECOND), { p: { face: d } });
    expect(ofType(events, 'CHIHUAHUA_RECRUITED')).toEqual([]);
    expect(ofType(events, 'RECRUIT_REFUSED')[0]).toMatchObject({ reason: 'MISSING_ITEMS' });
    expect(f.sim.getParty('p').members).toEqual([]);
    expect(f.exists(d)).toBe(true);
  });

  it('leaving the game mid-offer: nothing taken; the party is still theirs when they come back', () => {
    const f = field();
    offerStandard(f);
    const { index } = methodOf('chihuahua.standard', 'OFFERING');
    f.sim.giveItem('p', 'item.marshmallow', 1);
    const d = f.dog('chihuahua.standard', { x: 0, z: -1.2 });
    f.run(2, { p: { face: d } });
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    f.sim.setPlayerConnected('p', false);
    const events = f.run(TICKS_PER_SECOND * 3);
    expect(ofType(events, 'CHIHUAHUA_RECRUITED')).toEqual([]);
    f.sim.setPlayerConnected('p', true);
    expect(f.count('p', 'item.marshmallow')).toBe(1);
    expect(f.sim.getParty('p').members).toHaveLength(1);
    expect(f.sim.partySync('p')).toMatchObject({
      type: 'PARTY_CHANGED',
      reason: 'SYNC',
      audience: 'p',
    });
  });

  it('two players at once: the first to finish gets it; the other keeps their offering', () => {
    const f = field({ players: { a: { x: 0, z: 0 }, b: { x: 0, z: -2.4 } } });
    const { index } = methodOf('chihuahua.standard', 'OFFERING');
    f.sim.giveItem('a', 'item.marshmallow', 1);
    f.sim.giveItem('b', 'item.marshmallow', 1);
    const d = f.dog('chihuahua.standard', { x: 0, z: -1.2 });
    const face = { a: { face: d }, b: { face: d } };
    f.run(2, face);
    // Both in the same tick: a's intent arrives first.
    expect(f.recruit('a', d, index)).toEqual({ ok: true });
    expect(f.recruit('b', d, index)).toEqual({ ok: true });
    const events = f.run(Math.ceil(RECRUIT.offerSeconds * TICKS_PER_SECOND) + 4, face);
    expect(ofType(events, 'CHIHUAHUA_RECRUITED').map((e) => e.playerId)).toEqual(['a']);
    expect(f.count('a', 'item.marshmallow')).toBe(0);
    expect(f.count('b', 'item.marshmallow')).toBe(1);
    expect(f.sim.getParty('b').members).toEqual([]);
  });

  it('PURIFY is never offered on a wild one', () => {
    const f = field();
    const { index } = methodOf('chihuahua.frost', 'PURIFY');
    const d = f.dog('chihuahua.frost', { x: 0, z: -1.2 });
    expect(f.recruit('p', d, index)).toEqual({ ok: false, reason: 'NO_SUCH_METHOD' });
    expect(f.recruit('p', d, 99)).toEqual({ ok: false, reason: 'NO_SUCH_METHOD' });
    expect(f.recruit('p', -1, 0)).toEqual({ ok: false, reason: 'INVALID_INTENT' });
    expect(f.recruit('p', f.sim.playerEntity('p')!, 0)).toEqual({ ok: false, reason: 'NO_TARGET' });
  });

  it('must be near it', () => {
    const f = field();
    const d = f.dog('chihuahua.standard', { x: 0, z: -(RECRUIT.reach + 2) });
    expect(f.recruit('p', d, 0)).toEqual({ ok: false, reason: 'OUT_OF_RANGE' });
  });
});

describe('a full party (#64)', () => {
  function fullParty() {
    const f = field();
    for (let i = 0; i < MAX_PARTY_SIZE; i++) expect(offerStandard(f).answer).toEqual({ ok: true });
    expect(f.sim.getParty('p').members).toHaveLength(MAX_PARTY_SIZE);
    return f;
  }

  it('is refused until a member is chosen to send home, then swaps in the same step', () => {
    const f = fullParty();
    const first = f.sim.getParty('p').members[0]!.instanceId;
    const refused = offerStandard(f);
    expect(refused.answer).toEqual({ ok: false, reason: 'PARTY_FULL' });
    expect(f.count('p', 'item.marshmallow')).toBe(1);
    // Choose one to send home: it is still there while the offer is held out.
    const { index } = methodOf('chihuahua.standard', 'OFFERING');
    f.run(2, { p: { face: refused.dog } });
    expect(f.recruit('p', refused.dog, index, { sendHome: 'nobody' })).toEqual({
      ok: false,
      reason: 'NO_SUCH_MEMBER',
    });
    expect(f.recruit('p', refused.dog, index, { sendHome: first })).toEqual({ ok: true });
    f.run(5, { p: { face: refused.dog } });
    expect(f.sim.getParty('p').members.map((m) => m.instanceId)).toContain(first);
    const events = f.run(Math.ceil(RECRUIT.offerSeconds * TICKS_PER_SECOND), {
      p: { face: refused.dog },
    });
    const members = f.sim.getParty('p').members;
    expect(members).toHaveLength(MAX_PARTY_SIZE);
    expect(members.map((m) => m.instanceId)).not.toContain(first);
    // In one tick: sent home, then joined.
    const changes = ofType(events, 'PARTY_CHANGED');
    expect(changes.map((e) => e.reason)).toEqual(['SENT_HOME', 'RECRUITED']);
    expect(changes[0]!.tick).toBe(changes[1]!.tick);
  });

  it('a failed trial never costs a friend', () => {
    const f = fullParty();
    const keep = f.sim.getParty('p').members[0]!.instanceId;
    const { index } = methodOf('chihuahua.mohawk', 'TRIAL', 'DUEL');
    const d = f.dog('chihuahua.mohawk', { x: 0, z: -1.2 });
    expect(f.recruit('p', d, index, { sendHome: keep })).toEqual({ ok: true });
    // Walk off: the trial fails, and the one chosen to go home stays.
    const m = f.sim.getPlayerMotion('p')!;
    f.sim.setPlayerMotion('p', { ...m, z: RECRUIT.leaveRadius + 5 });
    const events = f.run(3);
    expect(ofType(events, 'TRIAL_ENDED')[0]).toMatchObject({ outcome: 'FAILED' });
    expect(f.sim.getParty('p').members.map((x) => x.instanceId)).toContain(keep);
  });

  it('sending one home by itself', () => {
    const f = fullParty();
    const id = f.sim.getParty('p').members[2]!.instanceId;
    expect(f.intent('p', { type: 'PARTY_SEND_HOME', instanceId: id })).toEqual({ ok: true });
    expect(f.sim.getParty('p').members).toHaveLength(MAX_PARTY_SIZE - 1);
    expect(f.intent('p', { type: 'PARTY_SEND_HOME', instanceId: id })).toEqual({
      ok: false,
      reason: 'NO_SUCH_MEMBER',
    });
  });
});

describe('naming a recruit (#64)', () => {
  it('names it, refusing what the rules refuse, without ever blocking play', () => {
    const f = field();
    offerStandard(f);
    offerStandard(f);
    const [a, b] = f.sim.getParty('p').members.map((m) => m.instanceId) as [string, string];
    expect(f.intent('p', { type: 'NAME_CHIHUAHUA', instanceId: a, name: '  Biscuit ' })).toEqual({
      ok: true,
    });
    expect(f.sim.getParty('p').members[0]).toMatchObject({ name: 'Biscuit', named: true });
    // The other can still be called Standard, its type's name, or anything else not taken.
    expect(f.intent('p', { type: 'NAME_CHIHUAHUA', instanceId: b, name: 'biscuit' })).toEqual({
      ok: false,
      reason: 'DUPLICATE',
    });
    expect(f.intent('p', { type: 'NAME_CHIHUAHUA', instanceId: b, name: '<i>x</i>' })).toEqual({
      ok: false,
      reason: 'CHARACTERS',
    });
    const events = f.run(1);
    expect(ofType(events, 'NAME_REJECTED')).toEqual([
      expect.objectContaining({ audience: 'p', instanceId: b, reason: 'DUPLICATE' }),
      expect.objectContaining({ audience: 'p', instanceId: b, reason: 'CHARACTERS' }),
    ]);
    expect(f.sim.getParty('p').members[1]).toMatchObject({ name: 'Standard', named: false });
    expect(f.intent('p', { type: 'NAME_CHIHUAHUA', instanceId: 'x', name: 'Rex' })).toEqual({
      ok: false,
      reason: 'NO_SUCH_MEMBER',
    });
  });
});

describe('recruiting by trial (#64)', () => {
  /** A frail Mohawk, so a few light blows bring it to its floor. */
  const frail = () =>
    tuned((c) => {
      const s = c.require(ChihuahuaType, 'chihuahua.mohawk').baseStats as {
        health: number;
        armor: number;
      };
      // Two punches.
      s.health = 7;
      s.armor = 0;
    });

  it('DUEL: it fights back, and yielding to its player is the win', () => {
    const f = field({ content: frail() });
    const { index } = methodOf('chihuahua.mohawk', 'TRIAL', 'DUEL');
    const d = f.dog('chihuahua.mohawk', { x: 0, z: -1.0 });
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    const started = ofType(f.run(1, { p: { face: d } }), 'TRIAL_STARTED');
    expect(started[0]).toMatchObject({ playerId: 'p', challenge: 'DUEL', players: 1 });
    expect(f.sim.recruitmentTrial('p')).toMatchObject({ dog: d, challenge: 'DUEL' });
    const events: SimEvent[] = [];
    for (let s = 0; s < 20 && f.exists(d); s++) {
      events.push(...f.run(1, { p: { face: d, buttons: INPUT_BUTTON.ATTACK_LIGHT } }));
      events.push(...f.run(TICKS_PER_SECOND / 2, { p: { face: d } }));
    }
    expect(ofType(events, 'TRIAL_ENDED')[0]).toMatchObject({ outcome: 'WON' });
    expect(ofType(events, 'CHIHUAHUA_RECRUITED')).toHaveLength(1);
    // It bit back during the duel, and it was never defeated.
    expect(ofType(events, 'ENTITY_DAMAGED').some((e) => e.sourceId === d)).toBe(true);
    expect(ofType(events, 'ENTITY_DEFEATED').filter((e) => e.entityId === d)).toEqual([]);
    expect(f.sim.getParty('p').members).toHaveLength(1);
  });

  it('DUEL scales by data with the players near when it starts', () => {
    const f = field({ players: { a: { x: 0, z: 0 }, b: { x: 2, z: 0 } } });
    const { index } = methodOf('chihuahua.mohawk', 'TRIAL', 'DUEL');
    const d = f.dog('chihuahua.mohawk', { x: 0, z: -1.2 });
    const solo = CONTENT.require(ChihuahuaType, 'chihuahua.mohawk').baseStats.health;
    expect(f.recruit('a', d, index)).toEqual({ ok: true });
    expect(ofType(f.run(1), 'TRIAL_STARTED')[0]).toMatchObject({ players: 2 });
    expect(f.sim.snapshot().entities[d]!.combat!.health).toBeCloseTo(
      solo * (1 + RECRUIT.coop.duelHealth),
    );
    // One trial at a time on it.
    expect(f.recruit('b', d, index)).toEqual({ ok: false, reason: 'ALREADY_CLAIMED' });
  });

  it('DEFEND: the Hollowed come for it; kept from being driven off until the time is up, it joins', () => {
    // Attackers that can't hurt it, so the time decides.
    const harmless = tuned((c) => {
      const h = c.require(EnemyType, RECRUIT.defend.attacker).stats as Record<string, number>;
      h.DAMAGE = 0;
    });
    const f = field({ content: harmless });
    const { index, method } = methodOf('chihuahua.standard', 'TRIAL', 'DEFEND');
    const d = f.dog('chihuahua.standard', { x: 0, z: -1.2 });
    const before = f.sim.aiCost().enemies;
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    const events = f.run(1);
    const seconds = method.kind === 'TRIAL' ? method.durationSeconds! : 0;
    expect(ofType(events, 'TRIAL_STARTED')[0]).toMatchObject({ challenge: 'DEFEND', seconds });
    expect(f.sim.aiCost().enemies - before).toBe(RECRUIT.defend.attackers);
    // They go for the dog, not only for the player.
    let wentForIt = false;
    const after: SimEvent[] = [];
    for (let s = 0; s < seconds + 2 && !after.some((e) => e.type === 'TRIAL_ENDED'); s++) {
      after.push(...f.run(TICKS_PER_SECOND));
      for (const eid of f.sim.snapshot().entities
        ? Object.keys(f.sim.snapshot().entities).map(Number)
        : []) {
        if (f.sim.getAi(eid)?.target === d) wentForIt = true;
      }
    }
    expect(wentForIt).toBe(true);
    expect(ofType(after, 'TRIAL_ENDED')[0]).toMatchObject({ outcome: 'WON' });
    expect(f.sim.getParty('p').members).toHaveLength(1);
  });

  it('DEFEND: driven off, it is lost for the day, not killed', () => {
    const deadly = tuned((c) => {
      const h = c.require(EnemyType, RECRUIT.defend.attacker).stats as Record<string, number>;
      h.DAMAGE = 200;
    });
    const f = field({ content: deadly });
    const { index } = methodOf('chihuahua.standard', 'TRIAL', 'DEFEND');
    const d = f.dog('chihuahua.standard', { x: 0, z: -1.2 });
    // The player stands well back: the Hollowed reach the dog.
    const m = f.sim.getPlayerMotion('p')!;
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    f.sim.setPlayerMotion('p', { ...m, z: 8 });
    const events = f.run(TICKS_PER_SECOND * 40);
    expect(ofType(events, 'TRIAL_ENDED')[0]).toMatchObject({ outcome: 'FAILED' });
    expect(ofType(events, 'ENTITY_DEFEATED').filter((e) => e.entityId === d)).toEqual([]);
    expect(f.sim.getParty('p').members).toEqual([]);
  });

  it('ENDURE_DARK: not by daylight; by night, staying near it unlit for the time wins it', () => {
    const { index, method } = methodOf('chihuahua.lantern', 'TRIAL', 'ENDURE_DARK');
    const day = field();
    const d0 = day.dog('chihuahua.lantern', { x: 0, z: -1.2 });
    expect(day.recruit('p', d0, index)).toEqual({ ok: false, reason: 'NEEDS_DARK' });

    const night = field({ start: { phase: 'NIGHT' } });
    const d = night.dog('chihuahua.lantern', { x: 0, z: -2 });
    expect(night.recruit('p', d, index)).toEqual({ ok: true });
    const seconds = method.kind === 'TRIAL' ? method.durationSeconds! : 0;
    const events = night.run(TICKS_PER_SECOND * (seconds + 2));
    expect(ofType(events, 'TRIAL_ENDED')[0]).toMatchObject({ outcome: 'WON' });
    const progress = ofType(events, 'TRIAL_PROGRESS').map((e) => e.progress);
    expect(progress.length).toBeGreaterThan(seconds - 3);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it('ENDURE_DARK: walking off from it fails after the grace', () => {
    const { index } = methodOf('chihuahua.lantern', 'TRIAL', 'ENDURE_DARK');
    const f = field({ start: { phase: 'NIGHT' } });
    const d = f.dog('chihuahua.lantern', { x: 0, z: -2 });
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    f.run(TICKS_PER_SECOND * 3);
    const m = f.sim.getPlayerMotion('p')!;
    f.sim.setPlayerMotion('p', { ...m, z: RECRUIT.endureDark.radius + 4 });
    const events = f.run(TICKS_PER_SECOND * (RECRUIT.endureDark.graceSeconds + 1));
    expect(ofType(events, 'TRIAL_ENDED')[0]).toMatchObject({ outcome: 'FAILED' });
    // It won't hear another try, and it leaves for the day (no bite: a failed trial is no insult).
    f.sim.setPlayerMotion('p', { ...f.sim.getPlayerMotion('p')!, z: 0 });
    expect(f.recruit('p', d, index)).toEqual({ ok: false, reason: 'NOT_LISTENING' });
    const after = f.run(TICKS_PER_SECOND * 35);
    expect(f.exists(d)).toBe(false);
    expect(ofType(after, 'CREATURE_PROVOKED')).toEqual([]);
  });

  it('a player who leaves the game abandons the trial: no harm, and it can be tried again', () => {
    // A friend stays near, so it stays in the world.
    const f = field({ content: frail(), players: { p: { x: 0, z: 0 }, q: { x: 3, z: 0 } } });
    const { index } = methodOf('chihuahua.mohawk', 'TRIAL', 'DUEL');
    const d = f.dog('chihuahua.mohawk', { x: 0, z: -1.2 });
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    f.run(2);
    f.sim.setPlayerConnected('p', false);
    expect(ofType(f.run(2), 'TRIAL_ENDED')[0]).toMatchObject({ outcome: 'ABANDONED' });
    f.sim.setPlayerConnected('p', true);
    f.run(TICKS_PER_SECOND * 20);
    expect(f.exists(d)).toBe(true);
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
  });
});

describe('FOLLOW (#64)', () => {
  const { index } = methodOf('chihuahua.puddle', 'TRIAL', 'FOLLOW');

  /** One step of a player keeping `behind` metres behind the dog, facing it. */
  function keepUp(f: ReturnType<typeof field>, d: number, behind: number) {
    const at = f.pos(d);
    if (!at) return [];
    const me = f.pos(f.sim.playerEntity('p')!)!;
    const gap = Math.hypot(me.x - at.x, me.z - at.z);
    if (gap > behind) {
      const k = behind / gap;
      const m = f.sim.getPlayerMotion('p')!;
      f.sim.setPlayerMotion('p', {
        ...m,
        x: at.x + (me.x - at.x) * k,
        z: at.z + (me.z - at.z) * k,
      });
    }
    return f.tickWith({ p: { face: d } });
  }

  it('one who runs over it is not turned off its track (#310)', () => {
    const f = field();
    const d = f.dog('chihuahua.puddle', { x: 0, z: -3 });
    let least = Infinity;
    // Straight ahead (yaw 0), over where it stands.
    for (let t = 0; t < 40; t++) {
      f.tickWith({ p: { moveY: 1 } });
      const at = f.pos(d)!;
      const me = f.pos(f.sim.playerEntity('p')!)!;
      least = Math.min(least, Math.hypot(me.x - at.x, me.z - at.z));
      expect(Math.abs(me.x)).toBeLessThan(0.01);
    }
    expect(least).toBeLessThan(0.35);
  });

  it('it leads, waiting for a player who keeps up; following it all the way wins it, by night too', () => {
    for (const phase of ['DAY', 'NIGHT'] as const) {
      const f = field({ start: { phase } });
      const d = f.dog('chihuahua.puddle', { x: 0, z: -3 });
      expect(f.recruit('p', d, index)).toEqual({ ok: true });
      const start = f.pos(d)!;
      const events: SimEvent[] = [];
      let far = 0;
      for (
        let t = 0;
        t < TICKS_PER_SECOND * 120 && !events.some((e) => e.type === 'TRIAL_ENDED');
        t++
      ) {
        const at = f.pos(d);
        if (at) far = Math.max(far, Math.hypot(at.x - start.x, at.z - start.z));
        events.push(...keepUp(f, d, 5));
      }
      expect(ofType(events, 'TRIAL_ENDED')[0], phase).toMatchObject({ outcome: 'WON' });
      expect(far, phase).toBeGreaterThan(RECRUIT.follow.legMetres);
      expect(f.sim.getParty('p').members, phase).toHaveLength(1);
    }
  });

  it('it waits, rather than running off, while its player is behind', () => {
    const f = field();
    const d = f.dog('chihuahua.puddle', { x: 0, z: -3 });
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    // Keep up for a while, then stand still a little way back.
    for (let t = 0; t < TICKS_PER_SECOND * 6; t++) keepUp(f, d, 5);
    const me = f.pos(f.sim.playerEntity('p')!)!;
    const m = f.sim.getPlayerMotion('p')!;
    const at = f.pos(d)!;
    const back = RECRUIT.follow.waitDistance + 1;
    const k = back / Math.hypot(me.x - at.x, me.z - at.z);
    f.sim.setPlayerMotion('p', { ...m, x: at.x + (me.x - at.x) * k, z: at.z + (me.z - at.z) * k });
    const before = f.pos(d)!;
    const events = f.run(TICKS_PER_SECOND * 2, { p: { face: d } });
    const after = f.pos(d)!;
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(2.5);
    expect(ofType(events, 'TRIAL_ENDED')).toEqual([]);
  });

  it('losing it fails', () => {
    const f = field();
    const d = f.dog('chihuahua.puddle', { x: 0, z: -3 });
    expect(f.recruit('p', d, index)).toEqual({ ok: true });
    // Turn away and walk off.
    const m = f.sim.getPlayerMotion('p')!;
    f.sim.setPlayerMotion('p', { ...m, z: RECRUIT.follow.radius + 3 });
    const events = f.run(TICKS_PER_SECOND * (RECRUIT.follow.loseSeconds + 2));
    expect(ofType(events, 'TRIAL_ENDED')[0]).toMatchObject({ outcome: 'FAILED' });
  });
});

describe('one offer at a time: a second tap never loses the first (#64)', () => {
  const offerTicks = Math.ceil(RECRUIT.offerSeconds * TICKS_PER_SECOND) + 4;
  const standard = () => {
    const { index, method } = methodOf('chihuahua.standard', 'OFFERING');
    if (method.kind !== 'OFFERING') throw new Error('not an offering');
    return { index, method };
  };
  /** Player `p` with one ask's worth, holding out an offer to a Standard just ahead. */
  function offering() {
    const f = field();
    const { index, method } = standard();
    for (const i of method.items) f.sim.giveItem('p', i.item, i.count);
    const me = f.pos(f.sim.playerEntity('p')!)!;
    const a = f.dog('chihuahua.standard', { x: me.x, z: me.z - 1.2 });
    f.run(2, { p: { face: a } });
    expect(f.recruit('p', a, index)).toEqual({ ok: true });
    f.run(5, { p: { face: a } });
    return { f, a, index, me };
  }
  it('the same dog again mid-offer: refused as busy, and the first offer still completes', () => {
    const { f, a, index } = offering();
    expect(f.recruit('p', a, index)).toMatchObject({ ok: false });
    const events = f.run(offerTicks, { p: { face: a } });
    expect(ofType(events, 'CHIHUAHUA_RECRUITED')).toHaveLength(1);
    expect(f.sim.partySync('p')).toMatchObject({ party: { members: [{}] } });
  });

  it('another dog it cannot start on (behind the player): refused, and the first still completes', () => {
    const { f, a, index, me } = offering();
    const b = f.dog('chihuahua.standard', { x: me.x, z: me.z + 1.2 });
    expect(f.recruit('p', b, index)).toMatchObject({ ok: false });
    const events = f.run(offerTicks, { p: { face: a } });
    expect(ofType(events, 'CHIHUAHUA_RECRUITED')).toHaveLength(1);
    expect(f.exists(b)).toBe(true);
    expect(f.sim.wildChihuahua(b)).toBe('chihuahua.standard');
  });

  it('another dog it can start on: the first is given up, the second completes', () => {
    const { f, a, index, me } = offering();
    const b = f.dog('chihuahua.standard', { x: me.x + 1.1, z: me.z - 0.6 });
    f.run(2, { p: { face: b } });
    expect(f.recruit('p', b, index)).toEqual({ ok: true });
    const events = f.run(offerTicks, { p: { face: b } });
    const ended = ofType(events, 'INTERACTION_ENDED');
    expect(ended.some((e) => e.target.id === a && e.outcome === 'CANCELLED')).toBe(true);
    expect(ofType(events, 'CHIHUAHUA_RECRUITED')).toHaveLength(1);
    expect(f.sim.partySync('p')).toMatchObject({ party: { members: [{}] } });
    // Only one ask was given: the first dog is still wild.
    expect(f.sim.wildChihuahua(a)).toBe('chihuahua.standard');
  });

  it('an interrupted offer is gone: a bare BEGIN_INTERACTION afterwards offers nothing', () => {
    const { f, a } = offering();
    const moved = f.run(3, { p: { moveY: 1, face: a } });
    expect(
      ofType(moved, 'INTERACTION_ENDED').some(
        (e) => e.target.id === a && e.outcome === 'INTERRUPTED',
      ),
    ).toBe(true);
    // Step back into reach, facing it, and try the channel without RECRUIT.
    const at = f.pos(a)!;
    const m = f.sim.getPlayerMotion('p')!;
    f.sim.setPlayerMotion('p', { ...m, x: at.x, z: at.z + 1.2, vx: 0, vy: 0, vz: 0 });
    f.run(2, { p: { face: a } });
    const begun = f.intent('p', {
      type: 'BEGIN_INTERACTION',
      target: { kind: 'CHIHUAHUA', id: a },
    });
    expect(begun).toMatchObject({ ok: false });
    const events = f.run(offerTicks, { p: { face: a } });
    expect(ofType(events, 'CHIHUAHUA_RECRUITED')).toEqual([]);
    expect(f.sim.partySync('p')).toMatchObject({ party: { members: [] } });
  });
});
