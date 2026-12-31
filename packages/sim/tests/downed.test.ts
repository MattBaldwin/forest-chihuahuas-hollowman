import {
  DeathRulesType,
  loadGameContent,
  SessionPresetType,
  type DeathRulesDef,
} from '@fch/content';
import {
  INPUT_BUTTON,
  INTERACTION_REACH,
  SERVER_TICK_HZ,
  type InputCommand,
  type Phase,
  type SimEvent,
} from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { DEFAULT_COMBAT } from '../src/combat/config';
import { packSpot } from '../src/downed/downed';
import { DEFAULT_MOVEMENT } from '../src/movement';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';

/*
 * Downed, revive, death and respawn (#42; owner decision 2026-12-24): revived, you keep
 * everything; bled out, you respawn at camp and your gear stays where you fell in one pack you can
 * go back for; a team wipe respawns everyone at camp at dawn; single player respawns at camp with
 * the same loss.
 */

const RULES = loadGameContent().require(DeathRulesType, 'death-rules.player');
const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);

const ofType = <K extends SimEvent['type']>(events: readonly SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

interface Party {
  sim: Sim;
  eid: Record<string, number>;
  /** One tick; each player holds what `input` gives them (nothing by default). */
  step(input?: Record<string, Partial<InputCommand>>): void;
  run(n: number, input?: Record<string, Partial<InputCommand>>): void;
  /** Put a player at (x, z), facing -Z. */
  place(id: string, x: number, z: number): void;
  /**
   * A hostile blow that takes them to 0 health (or, already down, lands on them where they lie).
   * Returns once the sim says so (`PLAYER_DOWNED`).
   */
  knockDown(id: string): void;
  /** `id` revives `target` (standing in front of them, holding Interact for the channel). */
  revive(id: string, target: string): void;
  events: SimEvent[];
}

function party(
  ids: string[],
  o: {
    mode?: 'MULTIPLAYER' | 'SINGLE_PLAYER';
    deathRules?: Partial<DeathRulesDef>;
    startPhase?: Phase;
    downedAlone?: boolean;
  } = {},
): Party {
  const sim = createSim({
    seed: 'downed',
    mode: o.mode ?? 'MULTIPLAYER',
    staticWorld: FLAT_GROUND,
    deathRules: { ...RULES, ...o.deathRules },
    downedRulesOn: true,
    ...(o.downedAlone !== undefined ? { downedAlone: o.downedAlone } : {}),
  });
  if (o.startPhase) sim.setStartPhase(o.startPhase);
  const eid: Record<string, number> = {};
  for (const id of ids) eid[id] = sim.addPlayer(id, { displayName: id.toUpperCase() });
  const seq: Record<string, number> = {};
  const events: SimEvent[] = [];
  const step = (input: Record<string, Partial<InputCommand>> = {}) => {
    for (const id of ids) {
      if (!sim.getPlayerMotion(id)) continue;
      seq[id] = (seq[id] ?? 0) + 1;
      sim.applyInput(id, {
        seq: seq[id],
        tick: sim.tick + 1,
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons: 0,
        ...input[id],
      });
    }
    sim.tickOnce();
    events.push(...sim.events.drain());
  };
  const run = (n: number, input?: Record<string, Partial<InputCommand>>) => {
    for (let i = 0; i < n; i++) step(input);
  };
  const place = (id: string, x: number, z: number) => {
    sim.setPlayerMotion(id, { ...sim.getPlayerMotion(id)!, x, y: 0, z, vx: 0, vy: 0, vz: 0 });
  };
  run(10);
  return {
    sim,
    eid,
    step,
    run,
    place,
    events,
    knockDown(id) {
      const at = sim.getPlayerMotion(id)!;
      const brute = sim.spawnCombatant({
        faction: 'HOLLOW',
        position: { x: at.x, y: 0, z: at.z - 1.2 },
        yaw: Math.PI,
        healthMax: 1000,
        stats: { DAMAGE: 1000 },
      });
      const told = () =>
        ofType(events, 'PLAYER_DOWNED').filter((e) => e.entityId === eid[id]).length;
      const before = told();
      sim.setCombatantControl(brute, { buttons: INPUT_BUTTON.ATTACK_HEAVY, yaw: Math.PI });
      step();
      sim.setCombatantControl(brute, { buttons: 0, yaw: Math.PI });
      for (let i = 0; i < 40 && told() <= before; i++) step();
      sim.despawnCombatant(brute);
      expect(told()).toBeGreaterThan(before);
    },
    revive(id, target) {
      const at = sim.getPlayerMotion(target)!;
      place(id, at.x, at.z + 1.2);
      step();
      const outcome = sim.handleIntent(id, {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'DOWNED_PLAYER', id: eid[target]! },
      });
      expect(outcome).toEqual({ ok: true });
      run(ticks(RULES.reviveSeconds) + 2);
    },
  };
}

/** `id` puts on `itemId` from their inventory, into `slot`. */
function wear(p: Party, id: string, itemId: string, slot: string): void {
  const stack = p.sim.getInventory(id)!.slots.find((s) => s?.itemId === itemId)!;
  expect(
    p.sim.handleIntent(id, { type: 'EQUIP', itemInstanceId: stack.instanceId, slot } as never),
  ).toEqual({ ok: true });
}

/** `id` walks up to pack `packId` and takes it. */
function takePack(p: Party, id: string, packId: number): void {
  const pack = p.sim.getPacks().find((k) => k.packId === packId)!;
  p.place(id, pack.x, pack.z + 1.2);
  p.step();
  expect(
    p.sim.handleIntent(id, { type: 'BEGIN_INTERACTION', target: { kind: 'PACK', id: packId } }),
  ).toEqual({ ok: true });
  p.run(SERVER_TICK_HZ * 2);
}

/** What `id` carries, item by item. */
function carried(p: Party, id: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of p.sim.getInventory(id)!.slots)
    if (s) out[s.itemId] = (out[s.itemId] ?? 0) + s.count;
  return out;
}

const downedOf = (p: Party, id: string) => p.sim.snapshot().entities[p.eid[id]!]?.player?.downed;

describe('the downed rules switch (#42)', () => {
  it('is off in every shipped session preset, and a game without it says so', () => {
    for (const preset of loadGameContent().all(SessionPresetType)) {
      expect(preset.downedRules, preset.id).toBe(false);
    }
    const sim = createSim({ seed: 'downed', mode: 'MULTIPLAYER', staticWorld: FLAT_GROUND });
    expect(sim.downedRulesOn).toBe(false);
  });

  it('off: a player at 0 health is defeated as before #42, nothing more', () => {
    const sim = createSim({ seed: 'downed', mode: 'MULTIPLAYER', staticWorld: FLAT_GROUND });
    const a = sim.addPlayer('a', { displayName: 'A' });
    sim.addPlayer('b', { displayName: 'B' });
    let seq = 0;
    const events: SimEvent[] = [];
    const step = (moveY = 0) => {
      seq++;
      for (const id of ['a', 'b']) {
        sim.applyInput(id, {
          seq,
          tick: sim.tick + 1,
          moveX: 0,
          moveY: id === 'a' ? moveY : 0,
          yaw: 0,
          pitch: 0,
          buttons: 0,
        });
      }
      sim.tickOnce();
      events.push(...sim.events.drain());
    };
    for (let i = 0; i < 10; i++) step();
    const at = sim.getPlayerMotion('a')!;
    const brute = sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: at.x, y: 0, z: at.z - 1.2 },
      yaw: Math.PI,
      healthMax: 1000,
      stats: { DAMAGE: 1000 },
    });
    sim.setCombatantControl(brute, { buttons: INPUT_BUTTON.ATTACK_HEAVY, yaw: Math.PI });
    step();
    sim.setCombatantControl(brute, { buttons: 0, yaw: Math.PI });
    for (let i = 0; i < 40 && sim.getPlayerMotion('a')!.combat.action !== 'DEFEATED'; i++) step();
    expect(sim.getPlayerMotion('a')!.combat.action).toBe('DEFEATED');

    // Defeated, they cannot move.
    const from = sim.getPlayerMotion('a')!;
    for (let i = 0; i < SERVER_TICK_HZ; i++) step(1);
    const to = sim.getPlayerMotion('a')!;
    expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeLessThan(0.01);

    // No bleed-out, revive, respawn, pack or wipe, however long it lasts; no screen state.
    sim.setCombatantControl(brute, { buttons: INPUT_BUTTON.ATTACK_HEAVY, yaw: Math.PI });
    for (let i = 0; i < ticks(RULES.bleedOutSeconds) + SERVER_TICK_HZ; i++) step();
    expect(sim.getPlayerMotion('a')!.combat.action).toBe('DEFEATED');
    const downedEvents = [
      'PLAYER_DOWNED',
      'PLAYER_REVIVED',
      'PLAYER_RESPAWNED',
      'TEAM_WIPED',
      'PACK_CHANGED',
    ];
    expect(events.filter((e) => downedEvents.includes(e.type))).toEqual([]);
    expect(sim.snapshot().entities[a]?.player?.downed).toBeUndefined();
    expect(sim.getPacks()).toEqual([]);
    expect(sim.packSync()).toEqual([]);
    // Nobody can offer a revive.
    const b = sim.getPlayerMotion('b')!;
    sim.setPlayerMotion('a', { ...sim.getPlayerMotion('a')!, x: b.x, z: b.z + 1.2 });
    const outcome = sim.handleIntent('b', {
      type: 'BEGIN_INTERACTION',
      target: { kind: 'DOWNED_PLAYER', id: a },
    });
    expect(outcome).toMatchObject({ ok: false });
  });
});

describe('downed (#42)', () => {
  it('goes down at 0 health, with a bleed-out everyone sees, and can only crawl', () => {
    const p = party(['a', 'b']);
    p.knockDown('a');
    const down = ofType(p.events, 'PLAYER_DOWNED');
    expect(down).toHaveLength(1);
    expect(down[0]).toMatchObject({ entityId: p.eid.a, playerId: 'a', reason: 'DOWNED' });
    expect(down[0]!.bleedOutEndsTick).toBe(down[0]!.tick + ticks(RULES.bleedOutSeconds));
    expect(downedOf(p, 'a')).toEqual({
      bleedOutEndsTick: down[0]!.bleedOutEndsTick,
      alone: false,
      // The full length, for the marker's ring (#296 round 10).
      bleedOutTicks: ticks(RULES.bleedOutSeconds),
    });
    expect(downedOf(p, 'b')).toBeUndefined();
    // Crawling forward for a second covers the downed share of a walk.
    const from = p.sim.getPlayerMotion('a')!;
    p.run(SERVER_TICK_HZ, { a: { moveY: 1, buttons: INPUT_BUTTON.SPRINT | INPUT_BUTTON.JUMP } });
    const to = p.sim.getPlayerMotion('a')!;
    const crawled = Math.hypot(to.x - from.x, to.z - from.z);
    const walk = DEFAULT_MOVEMENT.walkSpeed * DEFAULT_COMBAT.downedMoveFactor;
    expect(crawled).toBeGreaterThan(walk * 0.7);
    expect(crawled).toBeLessThan(walk * 1.3);
    expect(to.y).toBeLessThan(0.1); // no jumping
  });

  it('cannot act, interact or be revived by themselves while down', () => {
    const p = party(['a', 'b']);
    p.knockDown('a');
    expect(
      p.sim.handleIntent('a', {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'DOWNED_PLAYER', id: p.eid.a! },
      }),
    ).toMatchObject({ ok: false });
    p.step({ a: { buttons: INPUT_BUTTON.ATTACK_LIGHT } });
    expect(ofType(p.events, 'ATTACK_STARTED').filter((e) => e.entityId === p.eid.a)).toEqual([]);
  });

  it('a blow on a downed player brings their bleed-out closer', () => {
    const p = party(['a', 'b']);
    p.knockDown('a');
    const before = downedOf(p, 'a')!.bleedOutEndsTick;
    p.knockDown('a'); // another blow lands on them where they lie
    const hit = ofType(p.events, 'PLAYER_DOWNED').filter((e) => e.reason === 'HIT');
    expect(hit).toHaveLength(1);
    expect(downedOf(p, 'a')!.bleedOutEndsTick).toBe(before - ticks(RULES.hitSeconds));
    // A hit shortens what is left, not the full length the ring empties over.
    expect(downedOf(p, 'a')!.bleedOutTicks).toBe(ticks(RULES.bleedOutSeconds));
  });
});

describe('revive (#42)', () => {
  it('a teammate holding Interact gets them up with all their gear and items', () => {
    const p = party(['a', 'b']);
    p.sim.giveItem('a', 'item.wood', 7);
    p.sim.giveItem('a', 'item.torch', 1);
    const torch = p.sim.getInventory('a')!.slots.find((s) => s?.itemId === 'item.torch')!;
    p.sim.handleIntent('a', { type: 'EQUIP', itemInstanceId: torch.instanceId, slot: 'MAIN_HAND' });
    const inventory = p.sim.getInventory('a');
    const equipment = p.sim.getEquipment('a');
    p.knockDown('a');
    p.revive('b', 'a');
    const revived = ofType(p.events, 'PLAYER_REVIVED');
    expect(revived).toEqual([
      expect.objectContaining({
        entityId: p.eid.a,
        reviverId: p.eid.b,
        health: DEFAULT_COMBAT.playerHealthMax * RULES.reviveHealthShare,
      }),
    ]);
    expect(p.sim.getCombatant(p.eid.a!)).toMatchObject({ action: 'NONE' });
    expect(downedOf(p, 'a')).toBeUndefined();
    expect(p.sim.getInventory('a')).toEqual(inventory);
    expect(p.sim.getEquipment('a')).toEqual(equipment);
    expect(p.sim.getPacks()).toEqual([]);
    // Up again: they act and move at full speed.
    p.step({ a: { buttons: INPUT_BUTTON.ATTACK_LIGHT } });
    expect(ofType(p.events, 'ATTACK_STARTED').some((e) => e.entityId === p.eid.a)).toBe(true);
  });

  it('only a downed player can be revived, and only from close by', () => {
    const p = party(['a', 'b']);
    const begin = () =>
      p.sim.handleIntent('b', {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'DOWNED_PLAYER', id: p.eid.a! },
      });
    p.place('b', 0, 10);
    p.place('a', 0, 8.8);
    p.step();
    expect(begin()).toEqual({ ok: false, reason: 'NO_TARGET' }); // not down
    p.knockDown('a');
    p.place('b', 30, 30);
    p.step();
    expect(begin()).toMatchObject({ ok: false });
  });
});

describe('reach whatever the look (#397 blind review)', () => {
  // Looking along yaw 0 is looking toward -z; a target at +z is behind.
  it('revives a teammate lying behind, within reach; not one out of reach', () => {
    const p = party(['a', 'b']);
    p.knockDown('a');
    const at = p.sim.getPlayerMotion('a')!;
    const begin = () =>
      p.sim.handleIntent('b', {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'DOWNED_PLAYER', id: p.eid.a! },
      });
    // The reach is the same as before: too far behind is still too far.
    p.place('b', at.x, at.z - (INTERACTION_REACH + 1));
    p.step();
    expect(begin()).toEqual({ ok: false, reason: 'OUT_OF_RANGE' });
    // Behind, past the old free distance (1 m) and still within reach.
    p.place('b', at.x, at.z - 1.5);
    p.step();
    expect(begin()).toEqual({ ok: true });
    p.run(ticks(RULES.reviveSeconds) + 2);
    expect(ofType(p.events, 'PLAYER_REVIVED')).toHaveLength(1);
  });

  it('takes your own pack lying behind you, within reach', () => {
    const p = party(['a', 'b']);
    p.sim.giveItem('a', 'item.wood', 3);
    p.knockDown('a');
    p.run(ticks(RULES.bleedOutSeconds) + 1);
    const pack = p.sim.getPacks()[0]!;
    p.place('a', pack.x, pack.z - 1.5);
    p.step();
    expect(
      p.sim.handleIntent('a', {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'PACK', id: pack.packId },
      }),
    ).toEqual({ ok: true });
  });
});

describe('bleeding out (#42)', () => {
  it('with a teammate still up: respawn at camp at once, the things left in one pack', () => {
    const p = party(['a', 'b']);
    p.place('a', 20, -15);
    p.step();
    p.sim.giveItem('a', 'item.wood', 7);
    p.sim.giveItem('a', 'item.torch', 1);
    const torch = p.sim.getInventory('a')!.slots.find((s) => s?.itemId === 'item.torch')!;
    p.sim.handleIntent('a', { type: 'EQUIP', itemInstanceId: torch.instanceId, slot: 'MAIN_HAND' });
    p.knockDown('a');
    const fell = p.sim.getPlayerMotion('a')!;
    const phase = p.sim.snapshot().phase;
    p.run(ticks(RULES.bleedOutSeconds) + 1);
    const respawned = ofType(p.events, 'PLAYER_RESPAWNED');
    expect(respawned).toHaveLength(1);
    expect(respawned[0]).toMatchObject({ entityId: p.eid.a, reason: 'BLED_OUT' });
    // At camp (the spawn ring), on their feet, at full health, at once (no wait for dawn).
    const now = p.sim.getPlayerMotion('a')!;
    expect(Math.hypot(now.x, now.z)).toBeLessThan(3);
    expect(p.sim.getCombatant(p.eid.a!)).toMatchObject({ action: 'NONE', health: 100 });
    expect(p.sim.snapshot().phase).toBe(phase);
    // Nothing on them: it all lies in one pack where they fell.
    expect(p.sim.getInventory('a')!.slots.every((s) => s === null)).toBe(true);
    expect(p.sim.getEquipment('a')!.MAIN_HAND).toBeNull();
    const packs = p.sim.getPacks();
    expect(packs).toHaveLength(1);
    expect(packs[0]).toMatchObject({ ownerId: 'a', ownerName: 'A', shared: false });
    expect(packs[0]!.items).toEqual(
      expect.arrayContaining([
        { itemId: 'item.torch', count: 1 },
        { itemId: 'item.wood', count: 7 },
      ]),
    );
    expect(packs[0]!.items).toHaveLength(2);
    expect(Math.hypot(packs[0]!.x - fell.x, packs[0]!.z - fell.z)).toBeLessThan(0.01);
    expect(respawned[0]!.packId).toBe(packs[0]!.packId);
    expect(p.sim.snapshot().entities[packs[0]!.packId]).toMatchObject({ kind: 'PACK' });
    expect(ofType(p.events, 'PACK_CHANGED')).toEqual([
      expect.objectContaining({ reason: 'DROPPED', pack: packs[0] }),
    ]);
  });

  it('wakes at camp with what a new game starts with: a full flashlight', () => {
    const p = party(['a', 'b']);
    const fresh = p.sim.getLight(p.eid.a!)!;
    expect(p.sim.handleIntent('a', { type: 'TOGGLE_FLASHLIGHT', on: true })).toEqual({ ok: true });
    p.run(ticks(20));
    expect(p.sim.getLight(p.eid.a!)!.charge).toBeLessThan(fresh.charge);
    p.knockDown('a');
    p.run(ticks(RULES.bleedOutSeconds) + 1);
    expect(ofType(p.events, 'PLAYER_RESPAWNED')).toHaveLength(1);
    // The same light a new player gets: full charge, switched as content says (on, #375; off
    // when waking in full daylight, as at the start of a day, #397).
    const woke = p.sim.getLight(p.eid.a!)!;
    expect({ ...woke, charge: 0 }).toEqual({ ...fresh, charge: 0 });
    // Full when given (then lit, at night, for the tick or two the run went on after it).
    expect(woke.charge).toBeGreaterThan(fresh.chargeMax - 0.1);
  });

  it('leaves no pack with nothing in it, nor under the LOST rule', () => {
    const empty = party(['a', 'b']);
    empty.knockDown('a');
    empty.run(ticks(RULES.bleedOutSeconds) + 1);
    expect(empty.sim.getPacks()).toEqual([]);
    expect(ofType(empty.events, 'PLAYER_RESPAWNED')[0]!.packId).toBeNull();
    const lost = party(['a', 'b'], { deathRules: { loss: 'LOST' } });
    lost.sim.giveItem('a', 'item.wood', 3);
    lost.knockDown('a');
    lost.run(ticks(RULES.bleedOutSeconds) + 1);
    expect(lost.sim.getPacks()).toEqual([]);
    expect(lost.sim.getInventory('a')!.slots.every((s) => s === null)).toBe(true);
  });

  it('the respawn kit is never doubled: the pack holds only what the kit does not give back', () => {
    const p = party(['a', 'b'], {
      deathRules: { respawnKit: [{ item: 'item.wood' as never, count: 2 }] },
    });
    p.sim.giveItem('a', 'item.wood', 5);
    p.knockDown('a');
    p.run(ticks(RULES.bleedOutSeconds) + 1);
    const wood = (id: string) =>
      p.sim
        .getInventory(id)!
        .slots.filter((s) => s?.itemId === 'item.wood')
        .reduce((n, s) => n + (s?.count ?? 0), 0);
    expect(wood('a')).toBe(2);
    const pack = p.sim.getPacks()[0]!;
    expect(pack.items).toEqual([{ itemId: 'item.wood', count: 3 }]);
    p.place('a', pack.x, pack.z + 1.2);
    p.step();
    expect(
      p.sim.handleIntent('a', {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'PACK', id: pack.packId },
      }),
    ).toEqual({ ok: true });
    p.run(SERVER_TICK_HZ * 2);
    expect(wood('a')).toBe(5); // what they had, not 7
  });
});

describe('packs (#42)', () => {
  it('only the owner can take a pack until the next dawn, then teammates too', () => {
    // From nightfall, not a whole day before it (#334): the pack drops in the night and the
    // clock still runs through it to dawn.
    const p = party(['a', 'b'], { startPhase: 'NIGHT' });
    p.sim.giveItem('a', 'item.wood', 4);
    p.knockDown('a');
    p.run(ticks(RULES.bleedOutSeconds) + 1);
    const pack = p.sim.getPacks()[0]!;
    const take = (id: string) =>
      p.sim.handleIntent(id, {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'PACK', id: pack.packId },
      });
    p.place('b', pack.x, pack.z + 1.2);
    p.step();
    expect(take('b')).toEqual({ ok: false, reason: 'NOT_YOURS' });
    // Dawn comes (the clock runs through the night). The phase is read from the sim, not a whole
    // snapshot each tick (#334).
    while (p.sim.phase !== 'DAWN') p.sim.tickOnce();
    p.events.push(...p.sim.events.drain());
    expect(p.sim.getPacks()[0]!.shared).toBe(true);
    expect(ofType(p.events, 'PACK_CHANGED').map((e) => e.reason)).toEqual(['DROPPED', 'SHARED']);
    p.place('b', pack.x, pack.z + 1.2);
    p.step();
    expect(take('b')).toEqual({ ok: true });
    p.run(SERVER_TICK_HZ * 2);
    expect(p.sim.getPacks()).toEqual([]);
    expect(p.sim.snapshot().entities[pack.packId]).toBeUndefined();
    expect(p.sim.getInventory('b')!.slots.find((s) => s?.itemId === 'item.wood')?.count).toBe(4);
    expect(ofType(p.events, 'PACK_CHANGED').at(-1)).toMatchObject({
      reason: 'TAKEN',
      pack: null,
      by: p.eid.b,
    });
  });

  it('taken back by its owner, what they wore goes back on where it was', () => {
    const p = party(['a', 'b']);
    p.place('a', 20, -15);
    p.step();
    for (const item of ['item.stick', 'item.torch', 'item.camp-jacket', 'item.lucky-acorn'])
      p.sim.giveItem('a', item, 1);
    p.sim.giveItem('a', 'item.wood', 3);
    wear(p, 'a', 'item.stick', 'MAIN_HAND');
    wear(p, 'a', 'item.torch', 'OFF_HAND');
    wear(p, 'a', 'item.camp-jacket', 'BODY');
    // The second trinket place, so it is not just the first that fits.
    wear(p, 'a', 'item.lucky-acorn', 'TRINKET_2');
    p.knockDown('a');
    p.run(ticks(RULES.bleedOutSeconds) + 1);
    const pack = p.sim.getPacks()[0]!;
    expect(pack.worn).toEqual(
      expect.arrayContaining([
        { slot: 'MAIN_HAND', itemId: 'item.stick' },
        { slot: 'OFF_HAND', itemId: 'item.torch' },
        { slot: 'BODY', itemId: 'item.camp-jacket' },
        { slot: 'TRINKET_2', itemId: 'item.lucky-acorn' },
      ]),
    );
    expect(pack.worn).toHaveLength(4);
    const before = p.events.length;
    takePack(p, 'a', pack.packId);
    const eq = p.sim.getEquipment('a')!;
    expect(eq.MAIN_HAND?.itemId).toBe('item.stick');
    expect(eq.OFF_HAND?.itemId).toBe('item.torch');
    expect(eq.BODY?.itemId).toBe('item.camp-jacket');
    expect(eq.TRINKET_2?.itemId).toBe('item.lucky-acorn');
    expect(eq.TRINKET_1).toBeNull();
    // Only what was carried is in the inventory, and the stats know what they wear.
    expect(carried(p, 'a')).toEqual({ 'item.wood': 3 });
    const put = ofType(p.events.slice(before), 'EQUIPMENT_CHANGED');
    expect(put.map((e) => e.reason)).toEqual(['EQUIPPED']);
    expect(p.sim.getPacks()).toEqual([]);
  });

  it('a piece whose place is taken again stays in the inventory; the new one stays on', () => {
    const p = party(['a', 'b']);
    p.sim.giveItem('a', 'item.stick', 1);
    p.sim.giveItem('a', 'item.camp-jacket', 1);
    wear(p, 'a', 'item.stick', 'MAIN_HAND');
    wear(p, 'a', 'item.camp-jacket', 'BODY');
    p.knockDown('a');
    p.run(ticks(RULES.bleedOutSeconds) + 1);
    const pack = p.sim.getPacks()[0]!;
    // Back at camp they took up a rock before going back for their pack.
    p.sim.giveItem('a', 'item.rock', 1);
    wear(p, 'a', 'item.rock', 'MAIN_HAND');
    takePack(p, 'a', pack.packId);
    const eq = p.sim.getEquipment('a')!;
    expect(eq.MAIN_HAND?.itemId).toBe('item.rock');
    expect(eq.BODY?.itemId).toBe('item.camp-jacket');
    expect(carried(p, 'a')).toEqual({ 'item.stick': 1 });
  });

  it('a two-handed piece goes back on only with the off hand free', () => {
    const p = party(['a', 'b']);
    p.sim.giveItem('a', 'item.splitting-maul', 1);
    wear(p, 'a', 'item.splitting-maul', 'MAIN_HAND');
    p.knockDown('a');
    p.run(ticks(RULES.bleedOutSeconds) + 1);
    const pack = p.sim.getPacks()[0]!;
    p.sim.giveItem('a', 'item.torch', 1);
    wear(p, 'a', 'item.torch', 'OFF_HAND');
    takePack(p, 'a', pack.packId);
    const eq = p.sim.getEquipment('a')!;
    // Its own place was empty, but putting it on would have taken the torch off.
    expect(eq.MAIN_HAND).toBeNull();
    expect(eq.OFF_HAND?.itemId).toBe('item.torch');
    expect(carried(p, 'a')).toEqual({ 'item.splitting-maul': 1 });
  });

  it('a teammate who takes a shared pack wears none of it: all of it goes in their inventory', () => {
    const p = party(['a', 'b'], { startPhase: 'NIGHT' });
    p.sim.giveItem('a', 'item.camp-jacket', 1);
    wear(p, 'a', 'item.camp-jacket', 'BODY');
    p.knockDown('a');
    p.run(ticks(RULES.bleedOutSeconds) + 1);
    const pack = p.sim.getPacks()[0]!;
    while (p.sim.phase !== 'DAWN') p.sim.tickOnce();
    p.events.push(...p.sim.events.drain());
    takePack(p, 'b', pack.packId);
    expect(p.sim.getEquipment('b')!.BODY).toBeNull();
    expect(carried(p, 'b')).toEqual({ 'item.camp-jacket': 1 });
  });

  it('dying again leaves a second pack; the first stays; an arrival is told of both', () => {
    const p = party(['a', 'b']);
    for (let i = 0; i < 2; i++) {
      p.place('a', 10 + i * 10, 10);
      p.step();
      p.sim.giveItem('a', 'item.wood', 1 + i);
      p.knockDown('a');
      p.run(ticks(RULES.bleedOutSeconds) + 1);
    }
    expect(p.sim.getPacks().map((k) => k.items)).toEqual([
      [{ itemId: 'item.wood', count: 1 }],
      [{ itemId: 'item.wood', count: 2 }],
    ]);
    const sync = p.sim.packSync();
    expect(sync.map((e) => e.type === 'PACK_CHANGED' && e.reason)).toEqual(['SYNC', 'SYNC']);
  });

  it('lands on the nearest dry ground when its owner fell in deep water', () => {
    // A lake of radius 5 round the origin; the ground is everywhere.
    const water = (x: number, z: number) => (Math.hypot(x, z) < 5 ? 2 : 0);
    const at = packSpot({ x: 0, y: -1, z: 0 }, () => 0, water);
    expect(Math.hypot(at.x, at.z)).toBeGreaterThanOrEqual(5);
    expect(Math.hypot(at.x, at.z)).toBeLessThanOrEqual(6);
    expect(at.y).toBe(0);
    // Already dry: right there.
    expect(packSpot({ x: 9, y: 0, z: 0 }, () => 0, water)).toEqual({ x: 9, y: 0, z: 0 });
  });
});

describe('team wipe (#42)', () => {
  it('everyone down at once: the clock runs on to dawn and all respawn at camp', () => {
    const p = party(['a', 'b']);
    p.place('b', 6, 0);
    p.step();
    p.sim.giveItem('a', 'item.wood', 2);
    p.sim.giveItem('b', 'item.wood', 3);
    const day = p.sim.phaseSync();
    p.knockDown('a');
    expect(ofType(p.events, 'TEAM_WIPED')).toEqual([]);
    p.knockDown('b');
    // A beat to see it first: nothing happens until the wipe's seconds are up.
    p.run(ticks(RULES.wipeSeconds) - 2);
    expect(ofType(p.events, 'TEAM_WIPED')).toEqual([]);
    expect(p.sim.getCombatant(p.eid.b!)).toMatchObject({ action: 'DEFEATED' });
    p.run(3);
    expect(ofType(p.events, 'TEAM_WIPED')).toEqual([
      expect.objectContaining({ downed: [p.eid.a, p.eid.b] }),
    ]);
    // Through dusk and night to dawn, the same day.
    const phases = ofType(p.events, 'PHASE_CHANGED').map((e) => e.to);
    expect(phases).toEqual(['DUSK', 'NIGHT', 'DAWN']);
    expect(p.sim.snapshot().phase).toBe('DAWN');
    expect(p.sim.phaseSync()).toMatchObject({ day: day.type === 'PHASE_SYNC' ? day.day : -1 });
    const respawned = ofType(p.events, 'PLAYER_RESPAWNED');
    expect(respawned.map((e) => [e.entityId, e.reason])).toEqual([
      [p.eid.a, 'TEAM_WIPE'],
      [p.eid.b, 'TEAM_WIPE'],
    ]);
    for (const id of ['a', 'b']) {
      expect(p.sim.getCombatant(p.eid[id]!)).toMatchObject({ action: 'NONE' });
      expect(downedOf(p, id)).toBeUndefined();
    }
    // Their packs fell after dawn: still theirs alone until the next one.
    expect(p.sim.getPacks().map((k) => [k.ownerId, k.shared])).toEqual([
      ['a', false],
      ['b', false],
    ]);
  });

  it('counts only connected players: the last one up leaving is a wipe too', () => {
    const p = party(['a', 'b']);
    p.knockDown('a');
    p.step();
    expect(ofType(p.events, 'TEAM_WIPED')).toEqual([]);
    p.sim.setPlayerConnected('b', false);
    p.run(ticks(RULES.wipeSeconds) + 1);
    expect(ofType(p.events, 'TEAM_WIPED')).toHaveLength(1);
    expect(ofType(p.events, 'PLAYER_RESPAWNED')).toEqual([
      expect.objectContaining({ entityId: p.eid.a, reason: 'TEAM_WIPE' }),
    ]);
  });
});

describe('team wipe, called off (#42)', () => {
  it('is called off if someone is up again before it happens', () => {
    const p = party(['a', 'b']);
    p.knockDown('a');
    p.sim.setPlayerConnected('b', false); // every connected player is down
    p.run(ticks(RULES.wipeSeconds) - 5);
    p.sim.setPlayerConnected('b', true); // b is back, up: a can still be revived
    p.run(10);
    expect(ofType(p.events, 'TEAM_WIPED')).toEqual([]);
    expect(downedOf(p, 'a')).toBeDefined();
  });
});

describe('single player (#42)', () => {
  it('a test start with a teammate (`downedAlone: false`): the team countdown, revivable', () => {
    const p = party(['solo', 'mate'], { mode: 'SINGLE_PLAYER', downedAlone: false });
    p.knockDown('solo');
    expect(downedOf(p, 'solo')).toMatchObject({ alone: false });
    p.run(ticks(RULES.aloneBleedOutSeconds) + 2);
    // Still down past the alone countdown: the team's is longer.
    expect(ofType(p.events, 'PLAYER_RESPAWNED')).toEqual([]);
    expect(downedOf(p, 'solo')).toBeDefined();
  });

  it('nobody can revive: a short countdown, then camp with the same loss, no wipe', () => {
    const p = party(['solo'], { mode: 'SINGLE_PLAYER' });
    p.sim.giveItem('solo', 'item.wood', 4);
    p.knockDown('solo');
    expect(downedOf(p, 'solo')).toMatchObject({ alone: true });
    const phase = p.sim.snapshot().phase;
    p.run(ticks(RULES.aloneBleedOutSeconds) - 2);
    expect(ofType(p.events, 'PLAYER_RESPAWNED')).toEqual([]);
    p.run(3);
    expect(ofType(p.events, 'TEAM_WIPED')).toEqual([]);
    expect(ofType(p.events, 'PLAYER_RESPAWNED')).toEqual([
      expect.objectContaining({ reason: 'BLED_OUT' }),
    ]);
    expect(p.sim.snapshot().phase).toBe(phase);
    expect(p.sim.getPacks()[0]!.items).toEqual([{ itemId: 'item.wood', count: 4 }]);
    expect(p.sim.getCombatant(p.eid.solo!)).toMatchObject({ action: 'NONE', health: 100 });
  });
});
