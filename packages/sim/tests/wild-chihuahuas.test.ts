import {
  ChihuahuaType,
  EnemyType,
  SessionPresetType,
  loadGameContent,
  type ContentRegistry,
} from '@fch/content';
import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/**
 * A wild chihuahua before it is recruited (#64), with the real content: the preset's body and a
 * type's own stats, on flat ground by day. One player, placed by hand.
 */

const CONTENT = loadGameContent();
const PRESET = CONTENT.all(SessionPresetType)[0]!.chihuahuaEncounters;
const TYPE = 'chihuahua.standard';

/** Yaw that faces from `a` to `b` (sim convention: yaw 0 faces -Z). */
const facing = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.atan2(-(b.x - a.x), -(b.z - a.z));

/** The game content, with changes for one test (a weaker type, a shorter temper). */
function tuned(change: (c: ContentRegistry) => void): ContentRegistry {
  const c = loadGameContent();
  change(c);
  return c;
}

function field(dogAt = { x: 0, z: -6 }, content: ContentRegistry = CONTENT) {
  const sim = createSim({
    seed: 'wild',
    mode: 'SINGLE_PLAYER',
    content,
    staticWorld: FLAT_GROUND,
  });
  sim.addPlayer('p', { displayName: 'P' });
  const m = sim.getPlayerMotion('p')!;
  sim.setPlayerMotion('p', { ...m, x: 0, z: 0, vx: 0, vy: 0, vz: 0 });
  const dog = sim.spawnWildChihuahua(TYPE, dogAt, 0);
  const player = sim.playerEntity('p')!;
  let seq = 0;
  const pos = (eid: number) => {
    const e = sim.snapshot().entities[eid]!;
    return { x: e.transform!.x, z: e.transform!.z };
  };
  const present = (eid: number) => sim.snapshot().entities[eid] !== undefined;
  const health = (eid: number) => sim.snapshot().entities[eid]!.combat!.health;
  /** Ticks with the player pressing `buttons`, moving `moveY` forward, facing the dog. */
  const run = (ticks: number, buttons = 0, moveY = 0, yaw?: number) => {
    const events: SimEvent[] = [];
    for (let i = 0; i < ticks; i++) {
      sim.applyInput('p', {
        seq: ++seq,
        tick: sim.tick + 1,
        moveX: 0,
        moveY,
        yaw: yaw ?? (present(dog) ? facing(pos(player), pos(dog)) : 0),
        pitch: 0,
        buttons,
      });
      sim.tickOnce();
      events.push(...sim.events.drain());
    }
    return events;
  };
  return { sim, dog, player, run, pos, health, present };
}

const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const TICKS_PER_SECOND = 20;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

describe('wild chihuahuas (#64)', () => {
  it('is the type it was spawned as, with that type’s stats on the preset’s body', () => {
    const f = field();
    expect(f.sim.wildChihuahua(f.dog)).toBe(TYPE);
    expect(f.sim.wildChihuahua(f.player)).toBeUndefined();
    // Drawn as a chihuahua, not as an enemy (and so no aim assist pulls a player onto it).
    expect(f.sim.snapshot().entities[f.dog]!.kind).toBe('CHIHUAHUA');
    const stats = CONTENT.require(ChihuahuaType, TYPE).baseStats;
    expect(f.health(f.dog)).toBe(stats.health);
    expect(f.sim.getAi(f.dog)!.enemyId).toBe(PRESET.body);
  });

  it('tells every client its type as it appears, and in full to one that joins', () => {
    const f = field();
    const appeared = ofType(f.sim.events.drain(), 'WILD_CHIHUAHUAS');
    expect(appeared).toEqual([
      {
        type: 'WILD_CHIHUAHUAS',
        tick: 0,
        full: false,
        chihuahuas: [{ entity: f.dog, chihuahuaId: TYPE }],
      },
    ]);
    expect(appeared[0]!.audience).toBeUndefined();
    expect(f.sim.wildChihuahuaSync()).toEqual({
      type: 'WILD_CHIHUAHUAS',
      tick: f.sim.tick,
      full: true,
      chihuahuas: [{ entity: f.dog, chihuahuaId: TYPE }],
    });
  });

  it('growls before it bites: a sprint close brings a warning, and staying close a bite', () => {
    const f = field({ x: 0, z: -4 });
    // Walking up never warns.
    const walked = f.run(40, 0, 0.5);
    expect(ofType(walked, 'CREATURE_WARNED')).toEqual([]);
    // Sprint in: a warning, with the time to back off.
    const sprint = f.run(30, INPUT_BUTTON.SPRINT, 1);
    const warned = ofType(sprint, 'CREATURE_WARNED');
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatchObject({ entityId: f.dog, targetId: f.player });
    expect(warned[0]!.seconds).toBe(PRESET.warnSeconds);
    expect(ofType(sprint, 'CREATURE_PROVOKED')).toEqual([]);
    // Stay close: once the warning runs out, it is provoked and bites.
    const stay = f.run(TICKS_PER_SECOND * 4);
    expect(ofType(stay, 'CREATURE_PROVOKED')).toEqual([
      expect.objectContaining({ entityId: f.dog, targetId: f.player }),
    ]);
    const provokedAt = ofType(stay, 'CREATURE_PROVOKED')[0]!.tick;
    expect(provokedAt - warned[0]!.tick).toBeGreaterThanOrEqual(
      Math.round(PRESET.warnSeconds * TICKS_PER_SECOND),
    );
    const bites = ofType(stay, 'ENTITY_DAMAGED').filter((e) => e.entityId === f.player);
    expect(bites.length).toBeGreaterThan(0);
    expect(bites.every((b) => b.sourceId === f.dog)).toBe(true);
  });

  it('calms down if the player backs off in time', () => {
    const f = field({ x: 0, z: -4 });
    // Sprint in until it growls, then back straight off, still facing it.
    let sprint: SimEvent[] = [];
    for (let i = 0; i < 40 && ofType(sprint, 'CREATURE_WARNED').length === 0; i++) {
      sprint = f.run(1, INPUT_BUTTON.SPRINT, 1);
    }
    expect(ofType(sprint, 'CREATURE_WARNED')).toHaveLength(1);
    const back = f.run(TICKS_PER_SECOND * 3, 0, -1);
    expect(dist(f.pos(f.player), f.pos(f.dog))).toBeGreaterThan(PRESET.warnRadius);
    const rest = f.run(TICKS_PER_SECOND * 3);
    expect(ofType([...back, ...rest], 'CREATURE_PROVOKED')).toEqual([]);
    expect(ofType([...back, ...rest], 'ENTITY_DAMAGED')).toEqual([]);
  });

  it('a wrong offer warns it too (the recruitment screen calls this, part b)', () => {
    const f = field({ x: 0, z: -1.2 });
    f.run(5);
    f.sim.warnCreature(f.dog, f.player);
    const events = f.run(1);
    expect(ofType(events, 'CREATURE_WARNED')).toHaveLength(1);
    // Asking again while it already growls does not restart the warning.
    f.sim.warnCreature(f.dog, f.player);
    expect(ofType(f.run(1), 'CREATURE_WARNED')).toEqual([]);
  });

  it('a hit provokes it at once, with no warning, and the provocation lapses', () => {
    // A short temper, so the player outlasts it standing still.
    const content = tuned((c) => {
      const body = c.require(EnemyType, PRESET.body);
      (body.ai as { provokedSeconds: number }).provokedSeconds = 2;
    });
    const f = field({ x: 0, z: -0.9 }, content);
    const events = f.run(12, INPUT_BUTTON.ATTACK_LIGHT);
    const hit = ofType(events, 'ENTITY_DAMAGED').find((e) => e.entityId === f.dog);
    expect(hit).toBeDefined();
    const provoked = ofType(events, 'CREATURE_PROVOKED');
    expect(provoked).toEqual([expect.objectContaining({ entityId: f.dog, targetId: f.player })]);
    expect(provoked[0]!.tick).toBe(hit!.tick);
    expect(ofType(events, 'CREATURE_WARNED')).toEqual([]);
    // It fights back while provoked, then calms, though the player stands right there.
    f.run(TICKS_PER_SECOND * 1);
    expect(['CHASE', 'ATTACK']).toContain(f.sim.getAi(f.dog)!.state);
    const after = f.run(TICKS_PER_SECOND * 4);
    expect(['CHASE', 'ATTACK']).not.toContain(f.sim.getAi(f.dog)!.state);
    const bites = (e: readonly SimEvent[]) =>
      ofType(e, 'ENTITY_DAMAGED').filter((d) => d.entityId === f.player);
    expect(bites(after.slice(TICKS_PER_SECOND * 2))).toEqual([]);
  });

  it('is never beaten: hurt to its floor it yields and runs, bleeds nothing, gives no kill XP', () => {
    // A frail one, so bare fists bring it to its floor.
    const content = tuned((c) => {
      const t = c.require(ChihuahuaType, TYPE);
      Object.assign(t.baseStats, { health: 6, armor: 0 });
    });
    const f = field({ x: 0, z: -0.9 }, content);
    const max = f.health(f.dog);
    const floor = max * PRESET.yieldShare;
    // Tap, tap, tap: an attack starts on a press.
    const events: SimEvent[] = [];
    for (let i = 0; i < 12; i++) events.push(...f.run(1, INPUT_BUTTON.ATTACK_LIGHT), ...f.run(11));
    const onDog = ofType(events, 'ENTITY_DAMAGED').filter((e) => e.entityId === f.dog);
    expect(onDog.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...onDog.map((e) => e.health ?? max))).toBeCloseTo(floor, 5);
    expect(f.health(f.dog)).toBeGreaterThan(0);
    expect(ofType(events, 'ENTITY_DEFEATED')).toEqual([]);
    expect(ofType(events, 'XP_CHANGED').filter((e) => e.gained > 0)).toEqual([]);
    // It ran, and fights no more however it is hit.
    expect(dist(f.pos(f.dog), f.pos(f.player))).toBeGreaterThan(3);
    expect(['CHASE', 'ATTACK']).not.toContain(f.sim.getAi(f.dog)!.state);
    // However long the player stays, it never comes back to bite; once out of their sight and
    // far enough off, it leaves (for the day).
    const later = f.run(TICKS_PER_SECOND * 30);
    expect(ofType(later, 'ENTITY_DAMAGED').filter((e) => e.entityId === f.player)).toEqual([]);
    expect(f.present(f.dog)).toBe(false);
  });

  it('barks so players can find it, carrying the preset’s range, now and then', () => {
    const f = field({ x: 0, z: -30 });
    const near = f.run(TICKS_PER_SECOND * 20);
    const barks = ofType(near, 'CHIHUAHUA_BARKED');
    expect(barks.length).toBeGreaterThanOrEqual(2);
    expect(barks[0]).toMatchObject({
      entityId: f.dog,
      chihuahuaId: TYPE,
      radius: PRESET.barkRadius,
    });
    expect(barks[0]!.z).toBeCloseTo(-30, 0);
    expect(barks[1]!.tick - barks[0]!.tick).toBe(PRESET.barkEverySeconds * TICKS_PER_SECOND);
    // Out of earshot it stays quiet.
    const far = field({ x: 0, z: -(PRESET.barkRadius + 10) });
    expect(ofType(far.run(TICKS_PER_SECOND * 10), 'CHIHUAHUA_BARKED')).toEqual([]);
  });

  it('is no quarry for the Hollowed', () => {
    const f = field({ x: 0, z: -40 });
    const hollowed = f.sim.spawnEnemy('enemy.practice-hollowed', { x: 1.5, z: -40 }, 0);
    f.run(TICKS_PER_SECOND * 6, 0, 0, 0);
    expect(f.sim.getAi(hollowed)!.target).not.toBe(f.dog);
    expect(f.health(f.dog)).toBe(CONTENT.require(ChihuahuaType, TYPE).baseStats.health);
  });
});

describe('what a wild chihuahua leaves behind (#64)', () => {
  it('a Hollowed given a gone chihuahua’s entity id can still be beaten: no health floor carries over', () => {
    // A frail Hollowed, so one blow of the fists settles it.
    const content = tuned((c) => {
      const h = c.require(EnemyType, 'enemy.practice-hollowed') as {
        healthMax: number;
        armor?: number;
      };
      h.healthMax = 0.5;
    });
    const f = field({ x: 0, z: -1.2 }, content);
    const reused = f.dog;
    f.sim.despawnCombatant(reused);
    f.run(1);
    // Ids are recycled: spawn until one lands on the chihuahua's old id.
    let foe = -1;
    for (let i = 0; i < 64 && foe !== reused; i++) {
      foe = f.sim.spawnEnemy('enemy.practice-hollowed', { x: 0, z: -1.2 }, 0);
      if (foe !== reused) f.sim.despawnCombatant(foe);
    }
    expect(foe).toBe(reused);
    expect(f.sim.wildChihuahua(foe)).toBeUndefined();
    let defeated = false;
    for (let s = 0; s < 6 && !defeated; s++) {
      const events = [...f.run(1, INPUT_BUTTON.ATTACK_LIGHT), ...f.run(TICKS_PER_SECOND)];
      defeated = events.some((e) => e.type === 'ENTITY_DEFEATED' && e.entityId === foe);
    }
    expect(defeated).toBe(true);
  });
});
