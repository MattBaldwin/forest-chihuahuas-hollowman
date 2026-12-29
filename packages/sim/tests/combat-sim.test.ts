import {
  INPUT_BUTTON,
  playerMotion,
  type EquipmentState,
  type InputCommand,
  type SimEvent,
} from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { msToTicks } from '../src/combat/combat';
import { DEFAULT_COMBAT, STAT_LIMITS } from '../src/combat/config';
import { DEFAULT_MOVEMENT } from '../src/movement';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { motionBookkeeping, Predictor, type AuthoritativeMotion } from '../src/prediction';
import { createSim, type CombatantOptions } from '../src/sim';

const { ATTACK_LIGHT, ATTACK_HEAVY, BLOCK, DODGE } = INPUT_BUTTON;
const config = DEFAULT_COMBAT;

const ofType = <K extends SimEvent['type']>(events: SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

/** One player at the camp, settled on flat ground, facing -Z. */
function arena(staticWorld: StaticWorldData = FLAT_GROUND, downedRulesOn = false) {
  const sim = createSim({ seed: 'combat', mode: 'MULTIPLAYER', staticWorld, downedRulesOn });
  const eid = sim.addPlayer('p', { displayName: 'P' });
  let seq = 0;
  const step = (buttons = 0, extra: Partial<InputCommand> = {}) => {
    sim.applyInput('p', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons,
      ...extra,
    });
    sim.tickOnce();
  };
  for (let i = 0; i < 10; i++) step();
  const at = sim.getPlayerMotion('p')!;
  /** An enemy `distance` metres in front of the player, facing it. */
  const enemy = (distance: number, o: Partial<CombatantOptions> = {}) =>
    sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: at.x, y: 0, z: at.z - distance },
      yaw: Math.PI,
      healthMax: 50,
      ...o,
    });
  const give = (itemId: string, slot: string) => {
    sim.giveItem('p', itemId, 1);
    const stack = sim.getInventory('p')!.slots.find((s) => s?.itemId === itemId)!;
    expect(
      sim.handleIntent('p', { type: 'EQUIP', itemInstanceId: stack.instanceId, slot }),
    ).toEqual({
      ok: true,
    });
  };
  sim.events.drain();
  return { sim, eid, step, enemy, give, at };
}

describe('knockback (#310)', () => {
  const zOf = (sim: ReturnType<typeof arena>['sim'], id: number) =>
    sim.snapshot().entities[id]!.transform!.z;

  it('a landed blow pushes its target back by the distance the move says', () => {
    const { sim, step, enemy, give } = arena();
    give('item.stick', 'MAIN_HAND');
    const target = enemy(1.2);
    const from = zOf(sim, target);
    step(ATTACK_LIGHT);
    for (let i = 0; i < 14; i++) step();
    expect(from - zOf(sim, target)).toBeCloseTo(0.12, 2);
  });

  it('never knocks a target out of a chain: every swing lands from the edge of reach', () => {
    const { sim, step, enemy, give } = arena();
    give('item.stick', 'MAIN_HAND');
    const target = enemy(1.9, { healthMax: 500 });
    let hits = 0;
    for (let i = 0; i < 40; i++) {
      // Asks to close in while the target is far, as every client does (`attack-step.ts`).
      const far = sim.getPlayerMotion('p')!.z - zOf(sim, target) > 1.5;
      step(i % 2 && i < 26 ? ATTACK_LIGHT : 0, far ? { step: 0.1 } : {});
      hits += ofType(sim.events.drain() as SimEvent[], 'ENTITY_DAMAGED').length;
    }
    expect(hits).toBeGreaterThanOrEqual(3);
  });

  it('pushes an enemy with a body and a mind of its own through its motor', () => {
    const { sim, step, give, at } = arena();
    give('item.stick', 'MAIN_HAND');
    const target = sim.spawnEnemy('enemy.practice-hollowed', { x: at.x, z: at.z - 1.2 }, Math.PI);
    step(ATTACK_LIGHT);
    for (let i = 0; i < 20; i++) {
      const before = zOf(sim, target);
      step();
      if (ofType(sim.events.drain() as SimEvent[], 'ENTITY_DAMAGED').length === 0) continue;
      const hitAt = zOf(sim, target);
      step();
      // The first tick carries 45% of 12 cm, on top of whatever it was doing.
      expect(hitAt - zOf(sim, target)).toBeGreaterThan(0.03);
      expect(Math.abs(hitAt - before)).toBeLessThan(0.3);
      return;
    }
    throw new Error('the swing never landed');
  });

  it('a punch, which has no push, moves nobody', () => {
    const { sim, step, enemy } = arena();
    const target = enemy(1.2);
    const from = zOf(sim, target);
    step(ATTACK_LIGHT);
    for (let i = 0; i < 14; i++) step();
    expect(sim.getCombatant(target)!.health).toBeLessThan(50);
    expect(zOf(sim, target)).toBe(from);
  });

  it('never moves a player who is hit: their motion is predicted', () => {
    const { sim, eid, step, enemy, at } = arena();
    const foe = enemy(1.2, { moveset: 'moveset.club' });
    sim.setCombatantControl(foe, { buttons: ATTACK_LIGHT, yaw: Math.PI });
    for (let i = 0; i < 12; i++) step();
    const hits = ofType(sim.events.drain() as SimEvent[], 'ENTITY_DAMAGED');
    expect(hits.some((h) => h.entityId === eid)).toBe(true);
    expect(sim.getPlayerMotion('p')!.z).toBeCloseTo(at.z, 6);
  });
});

describe('melee in the sim', () => {
  it('lands an unarmed punch on the first active tick, with source, type and location', () => {
    const { sim, eid, step, enemy } = arena();
    const target = enemy(1.2);
    const pressed = sim.tick + 1;
    step(ATTACK_LIGHT);
    const started = ofType(sim.events.peek() as SimEvent[], 'ATTACK_STARTED');
    expect(started).toEqual([
      {
        type: 'ATTACK_STARTED',
        tick: pressed,
        entityId: eid,
        attack: 'LIGHT',
        windupMs: 100,
        activeMs: 100,
        recoveryMs: 200,
        // Which move and which way it faces, for the client's animation (#44, #310); a player
        // carries no turn limit.
        move: 'moveset.fists:LIGHT',
        yaw: 0,
        // How far off the drawn blow may meet its target.
        reach: 0.9,
      },
    ]);
    for (let t = 0; t < 12; t++) step();
    const hits = ofType(sim.events.drain(), 'ENTITY_DAMAGED');
    expect(hits).toEqual([
      {
        type: 'ENTITY_DAMAGED',
        tick: pressed + msToTicks(100),
        entityId: target,
        sourceId: eid,
        amount: 3.5,
        damageType: 'PHYSICAL',
        hitLocation: 'TORSO',
        blocked: false,
        health: 46.5,
      },
    ]);
    expect(sim.getCombatant(target)).toMatchObject({ health: 46.5, healthMax: 50, action: 'NONE' });
  });

  it('shows health and the action in the snapshot', () => {
    const { sim, eid, step, enemy } = arena();
    const target = enemy(5, { healthMax: 30 });
    expect(sim.snapshot().entities[eid]?.combat).toEqual({
      health: config.playerHealthMax,
      healthMax: config.playerHealthMax,
      action: 'NONE',
      phase: 'NONE',
    });
    step(ATTACK_HEAVY);
    expect(sim.snapshot().entities[eid]?.combat).toMatchObject({
      action: 'HEAVY_ATTACK',
      phase: 'WINDUP',
    });
    expect(sim.snapshot().entities[target]).toMatchObject({
      kind: 'ENEMY',
      combat: { health: 30, healthMax: 30, action: 'NONE', phase: 'NONE' },
    });
  });

  it('strikes each target once per swing, and never other players', () => {
    const { sim, step, enemy } = arena();
    const a = enemy(1.1);
    const b = enemy(1.3, { faction: 'PLAYERS' }); // an ally: never struck
    sim.addPlayer('q', { displayName: 'Q' });
    step(ATTACK_HEAVY);
    for (let t = 0; t < 30; t++) step();
    const hits = ofType(sim.events.drain(), 'ENTITY_DAMAGED');
    expect(hits.map((h) => h.entityId)).toEqual([a]);
    expect(sim.getCombatant(b)?.health).toBe(50);
  });

  it('does not strike through a wall', () => {
    const { sim, step, enemy, at } = arena({
      ...FLAT_GROUND,
      primitives: [
        {
          shape: { type: 'BOX', halfExtents: { x: 3, y: 2, z: 0.05 } },
          position: { x: 2, y: 1, z: -0.5 },
        },
      ],
    });
    expect(at.z).toBeCloseTo(0, 1); // the wall stands between the player and the enemy
    enemy(1.2);
    step(ATTACK_LIGHT);
    for (let t = 0; t < 12; t++) step();
    expect(ofType(sim.events.drain(), 'ENTITY_DAMAGED')).toEqual([]);
  });

  it('does not strike past a thin wall beside the strike, between attacker and target', () => {
    // The wall runs along the strike's path (x 2.4–2.5 m, z 0 to −4 m), not across it; the
    // enemy stands flush behind it. Without the wall, the same punch lands.
    const punch = (wall: boolean) => {
      const a = arena({
        ...FLAT_GROUND,
        primitives: wall
          ? [
              {
                shape: { type: 'BOX', halfExtents: { x: 0.05, y: 2, z: 2 } },
                position: { x: 2.45, y: 1, z: -2 },
              },
            ]
          : [],
      });
      expect(a.at.x).toBeCloseTo(2, 1);
      expect(a.at.z).toBeCloseTo(0, 1);
      a.sim.spawnCombatant({
        faction: 'HOLLOW',
        position: { x: 2.8, y: 0, z: -0.8 },
        yaw: Math.PI,
        healthMax: 50,
      });
      a.step(ATTACK_LIGHT);
      for (let t = 0; t < 12; t++) a.step();
      return ofType(a.sim.events.drain(), 'ENTITY_DAMAGED');
    };
    expect(punch(false)).toHaveLength(1);
    expect(punch(true)).toEqual([]);
  });

  it('defeats a fighter at zero health; it no longer acts or takes hits', () => {
    const { sim, eid, step, enemy } = arena();
    const target = enemy(1.2, { healthMax: 4.5 });
    for (let swing = 0; swing < 3; swing++) {
      step(ATTACK_LIGHT);
      for (let t = 0; t < 10; t++) step();
    }
    const events = sim.events.drain();
    expect(ofType(events, 'ENTITY_DAMAGED').map((e) => e.health)).toEqual([1, 0]);
    expect(ofType(events, 'ENTITY_DEFEATED')).toEqual([
      expect.objectContaining({ entityId: target, sourceId: eid }),
    ]);
    expect(sim.getCombatant(target)).toMatchObject({ health: 0, action: 'DEFEATED' });
    sim.setCombatantControl(target, { buttons: ATTACK_LIGHT });
    sim.tickOnce();
    expect(sim.getCombatant(target)?.action).toBe('DEFEATED');
    sim.despawnCombatant(target);
    expect(sim.getCombatant(target)).toBeUndefined();
    expect(sim.snapshot().entities[target]).toBeUndefined();
  });

  it('makes a stick and a rock reach and hit harder than fists', () => {
    for (const [item, damage] of [
      ['item.stick', 5],
      ['item.rock', 6],
    ] as const) {
      const { sim, step, enemy, give } = arena();
      give(item, 'MAIN_HAND');
      const target = enemy(item === 'item.stick' ? 1.9 : 1.2);
      sim.events.drain();
      step(ATTACK_LIGHT);
      for (let t = 0; t < 20; t++) step();
      const hits = ofType(sim.events.drain(), 'ENTITY_DAMAGED');
      expect(
        hits.map((h) => [h.entityId, h.amount]),
        item,
      ).toEqual([[target, damage]]);
    }
    // Fists do not reach 1.9 m.
    const { sim, step, enemy } = arena();
    enemy(1.9);
    step(ATTACK_LIGHT);
    for (let t = 0; t < 20; t++) step();
    expect(ofType(sim.events.drain(), 'ENTITY_DAMAGED')).toEqual([]);
  });

  it('refuses an attack the player cannot afford', () => {
    const { sim, step, enemy } = arena();
    enemy(1.2);
    sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, stamina: 5 });
    step(ATTACK_LIGHT);
    expect(sim.getCombatant(sim.playerEntity('p')!)?.action).toBe('NONE');
    for (let t = 0; t < 12; t++) step();
    expect(ofType(sim.events.drain(), 'ATTACK_STARTED')).toEqual([]);
  });
});

describe('defending in the sim', () => {
  /** An enemy 1.2 m in front of the player starts a light punch on the next tick. */
  function duel(o: Partial<CombatantOptions> = {}) {
    const a = arena();
    const foe = a.enemy(1.2, o);
    const punch = () => {
      a.sim.setCombatantControl(foe, { buttons: ATTACK_LIGHT, yaw: Math.PI });
    };
    const release = () => a.sim.setCombatantControl(foe, { buttons: 0, yaw: Math.PI });
    return { ...a, foe, punch, release };
  }
  const WINDUP = msToTicks(150); // unarmed

  it('parries a block raised just before the strike: no damage, the attacker reels', () => {
    const { sim, eid, step, foe, punch, release } = duel();
    punch();
    step();
    release();
    step(BLOCK);
    for (let t = 0; t < 4; t++) step(BLOCK);
    const events = sim.events.drain();
    expect(ofType(events, 'ATTACK_PARRIED')).toEqual([
      expect.objectContaining({ entityId: eid, sourceId: foe }),
    ]);
    expect(ofType(events, 'ENTITY_STAGGERED')).toEqual([
      expect.objectContaining({ entityId: foe, sourceId: eid, durationMs: config.parryStaggerMs }),
    ]);
    expect(ofType(events, 'ENTITY_DAMAGED')).toEqual([]);
    // A parry is free: the parrier's stamina is untouched (still full, never drained).
    expect(sim.getCombatant(eid)!.stamina).toBe(sim.getCombatant(eid)!.staminaMax);
    expect(sim.getPlayerMotion('p')!.sinceDrain).toBeGreaterThan(0.5);
    expect(sim.getCombatant(foe)?.action).toBe('STAGGER');
    // A staggered attacker cannot strike back for the stagger's length.
    sim.setCombatantControl(foe, { buttons: ATTACK_LIGHT });
    step(BLOCK);
    expect(sim.getCombatant(foe)?.action).toBe('STAGGER');
  });

  it('lands both strikes of a same-tick trade, whichever fighter has the lower id', () => {
    const { sim, eid, step, foe } = duel();
    expect(eid).toBeLessThan(foe); // the player resolves first
    // Both swing a heavy (it staggers) on the same tick: the player's landing first must not
    // cancel the enemy's.
    sim.setCombatantControl(foe, { buttons: ATTACK_HEAVY, yaw: Math.PI });
    step(ATTACK_HEAVY);
    sim.setCombatantControl(foe, { buttons: 0, yaw: Math.PI });
    for (let t = 0; t < 20; t++) step();
    const hits = ofType(sim.events.drain(), 'ENTITY_DAMAGED');
    expect(hits.map((h) => [h.entityId, h.sourceId])).toEqual([
      [foe, eid],
      [eid, foe],
    ]);
    expect(hits[0]!.tick).toBe(hits[1]!.tick);
  });

  it('blocks a strike after the parry window: reduced damage, stamina spent', () => {
    const { sim, eid, step, punch, release } = duel();
    for (let t = 0; t < 10; t++) step(BLOCK);
    const before = sim.getCombatant(eid)!.stamina;
    punch();
    step(BLOCK);
    release();
    for (let t = 0; t < WINDUP + 1; t++) step(BLOCK);
    const hit = ofType(sim.events.drain(), 'ENTITY_DAMAGED');
    expect(hit).toEqual([expect.objectContaining({ entityId: eid, blocked: true })]);
    expect(hit[0]!.amount).toBeCloseTo(2 * (1 - config.blockDamageReduction));
    const spent = 2 * config.blockStaminaPerDamage;
    const regen = DEFAULT_MOVEMENT.staminaRegenPerSecond * config.blockRegenFactor * 0.05;
    expect(sim.getCombatant(eid)!.stamina).toBeLessThanOrEqual(before - spent + 4 * regen);
  });

  it('breaks the guard of a blocker without the stamina for the blow', () => {
    const { sim, eid, step, punch, release } = duel({ stats: { DAMAGE: 60 } });
    for (let t = 0; t < 10; t++) step(BLOCK);
    punch();
    step(BLOCK);
    release();
    for (let t = 0; t < WINDUP + 1; t++) step(BLOCK);
    const events = sim.events.drain();
    expect(ofType(events, 'ENTITY_DAMAGED')).toEqual([
      expect.objectContaining({ entityId: eid, amount: 60, blocked: false, health: 40 }),
    ]);
    expect(ofType(events, 'ENTITY_STAGGERED')).toEqual([
      expect.objectContaining({ entityId: eid, durationMs: config.guardBreakStaggerMs }),
    ]);
    expect(sim.getCombatant(eid)).toMatchObject({ stamina: 0, action: 'STAGGER' });
  });

  it('dodges through a strike inside the i-frames, and is hit without them', () => {
    // A long reach, so the strike still touches the player stepping back.
    const reach = { stats: { REACH: 3 } };
    const dodged = duel(reach);
    dodged.punch();
    dodged.step();
    dodged.release();
    dodged.step(DODGE);
    for (let t = 0; t < 6; t++) dodged.step();
    const events = dodged.sim.events.drain();
    expect(ofType(events, 'DODGE_STARTED')).toHaveLength(1);
    expect(ofType(events, 'ATTACK_EVADED')).toEqual([
      expect.objectContaining({ entityId: dodged.eid, sourceId: dodged.foe }),
    ]);
    expect(ofType(events, 'ENTITY_DAMAGED')).toEqual([]);

    const hit = duel(reach);
    hit.punch();
    hit.step();
    hit.release();
    for (let t = 0; t < 6; t++) hit.step();
    expect(ofType(hit.sim.events.drain(), 'ENTITY_DAMAGED')).toHaveLength(1);
  });

  it('applies the wearer ARMOR to hits taken', () => {
    const { sim, eid, step, punch, release, give } = duel({ stats: { DAMAGE: 10 } });
    give('item.camp-jacket', 'BODY');
    give('item.hiking-boots', 'FEET');
    const armor = sim.getStats('p')!.ARMOR;
    expect(armor).toBeGreaterThan(0);
    sim.events.drain();
    punch();
    step();
    release();
    for (let t = 0; t < 6; t++) step();
    expect(ofType(sim.events.drain(), 'ENTITY_DAMAGED')).toEqual([
      expect.objectContaining({ entityId: eid, amount: 10 - armor }),
    ]);
  });
});

describe('stats in movement and stamina', () => {
  const speedAfter = (sim: ReturnType<typeof arena>, ticks = 20) => {
    for (let t = 0; t < ticks; t++) sim.step(0, { moveY: 1 });
    const m = sim.sim.getPlayerMotion('p')!;
    return Math.hypot(m.vx, m.vz);
  };

  it('moves at the MOVE_SPEED stat, floored when content zeroes it', () => {
    const plain = arena();
    expect(speedAfter(plain)).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed);
    const maul = arena();
    maul.give('item.splitting-maul', 'MAIN_HAND');
    expect(maul.sim.getStats('p')!.MOVE_SPEED).toBeCloseTo(0.95);
    expect(speedAfter(maul)).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed * 0.95);
    const zero = arena();
    zero.sim.mirrorEquipment('p', zero.sim.getEquipment('p')!, { MOVE_SPEED: 0 });
    expect(speedAfter(zero)).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed * STAT_LIMITS.MOVE_SPEED.min);
  });

  it('slows attackers and blockers', () => {
    const attacking = arena();
    attacking.step(ATTACK_HEAVY, { moveY: 1 });
    expect(speedAfter(attacking, 8)).toBeCloseTo(
      DEFAULT_MOVEMENT.walkSpeed * config.attackMoveFactor,
    );
    const blocking = arena();
    for (let t = 0; t < 20; t++) blocking.step(BLOCK, { moveY: 1 });
    const m = blocking.sim.getPlayerMotion('p')!;
    expect(Math.hypot(m.vx, m.vz)).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed * config.blockMoveFactor);
  });

  it('sizes the stamina pool by STAMINA_MAX, floored, and regenerates after a delay', () => {
    const { sim, step, eid } = arena();
    sim.mirrorEquipment('p', sim.getEquipment('p')!, { STAMINA_MAX: 150 });
    for (let t = 0; t < 100; t++) step();
    expect(sim.getCombatant(eid)).toMatchObject({ stamina: 150, staminaMax: 150 });
    sim.mirrorEquipment('p', sim.getEquipment('p')!, { STAMINA_MAX: -5 });
    step();
    expect(sim.getCombatant(eid)).toMatchObject({
      stamina: STAT_LIMITS.STAMINA_MAX.min,
      staminaMax: STAT_LIMITS.STAMINA_MAX.min,
    });

    // Regeneration waits `staminaRegenDelay` after spending.
    sim.mirrorEquipment('p', sim.getEquipment('p')!, { STAMINA_MAX: 100 });
    for (let t = 0; t < 200; t++) step();
    step(DODGE);
    const after = sim.getCombatant(eid)!.stamina;
    expect(after).toBe(100 - config.dodgeStaminaCost);
    // The spending tick counts towards the delay: nothing comes back for `delay - 1` more ticks.
    const delay = Math.round(DEFAULT_MOVEMENT.staminaRegenDelay * 20);
    for (let t = 0; t < delay - 2; t++) step();
    expect(sim.getCombatant(eid)!.stamina).toBe(after);
    for (let t = 0; t < 5; t++) step();
    expect(sim.getCombatant(eid)!.stamina).toBeGreaterThan(after);
  });
});

describe('client-side prediction of combat', () => {
  it('predicts attacking, blocking and dodging exactly, with the authority equipment', () => {
    const { sim, give } = arena();
    give('item.splitting-maul', 'MAIN_HAND');
    const changed = ofType(sim.events.drain(), 'EQUIPMENT_CHANGED').at(-1)!;
    const m = sim.getPlayerMotion('p')!;
    const predictor = new Predictor({ staticWorld: FLAT_GROUND }, m);
    predictor.setEquipment(changed.equipment, changed.stats);
    let seq = sim.lastProcessedInput('p');
    const script: [number, number, number][] = [];
    for (let t = 0; t < 120; t++) {
      const phase = Math.floor(t / 20);
      const buttons =
        phase === 0 && t % 20 === 0
          ? ATTACK_LIGHT
          : phase === 1 && t % 20 === 2
            ? ATTACK_HEAVY
            : phase === 2
              ? BLOCK
              : phase === 3 && t % 20 === 1
                ? DODGE
                : phase === 4 && t % 5 === 0
                  ? ATTACK_LIGHT
                  : 0;
      script.push([buttons, t % 7 === 0 ? 1 : 0, phase % 2 ? 0.3 : -0.2]);
    }
    for (const [buttons, moveY, yaw] of script) {
      const cmd: InputCommand = {
        seq: ++seq,
        tick: sim.tick + 1,
        moveX: 0,
        moveY,
        yaw,
        pitch: 0,
        buttons,
      };
      sim.applyInput('p', cmd);
      sim.tickOnce();
      const predicted = predictor.predict(cmd);
      const actual = sim.getPlayerMotion('p')!;
      expect(predicted.x).toBe(actual.x);
      expect(predicted.z).toBe(actual.z);
      expect(predicted.stamina).toBe(actual.stamina);
      expect(predicted.combat.action).toBe(actual.combat.action);
    }
    predictor.dispose();
  });

  /** The player and a predictor in lockstep: each input goes to both. */
  function predicted(o: Partial<CombatantOptions> = {}, downedRules = false) {
    const a = arena(FLAT_GROUND, downedRules);
    const foe = a.enemy(1.2, o);
    const predictor = new Predictor(
      { staticWorld: FLAT_GROUND, downedRules },
      a.sim.getPlayerMotion('p')!,
    );
    let seq = a.sim.lastProcessedInput('p');
    const step = (buttons = 0, moveY = 0) => {
      const cmd: InputCommand = {
        seq: ++seq,
        tick: a.sim.tick + 1,
        moveX: 0,
        moveY,
        yaw: 0,
        pitch: 0,
        buttons,
      };
      a.sim.applyInput('p', cmd);
      a.sim.tickOnce();
      predictor.predict(cmd);
    };
    /** What a snapshot says now (its motion and combat action), and the exact `MOTION`. */
    const fromSnapshot = (): AuthoritativeMotion => {
      const e = a.sim.snapshot().entities[a.eid]!;
      return { ...playerMotion(e)!, combatAction: e.combat!.action };
    };
    const exactMotion = (): AuthoritativeMotion => ({
      ...playerMotion(a.sim.snapshot().entities[a.eid])!,
      ...motionBookkeeping(a.sim.getPlayerMotion('p')!),
    });
    return { ...a, foe, predictor, step, seq: () => seq, fromSnapshot, exactMotion };
  }

  it('adopts a stagger it could not predict: at once from the snapshot, exactly from MOTION', () => {
    const { sim, foe, predictor, step, seq, fromSnapshot, exactMotion } = predicted();
    // The player swings; the enemy raises a fresh block just before the strike lands.
    step(ATTACK_LIGHT);
    sim.setCombatantControl(foe, { buttons: BLOCK, yaw: Math.PI });
    for (let t = 0; t < 4; t++) step();
    expect(sim.getPlayerMotion('p')!.combat.action).toBe('STAGGER');
    // The predictor (alone in its world) saw no parry.
    expect(predictor.state.combat.action).not.toBe('STAGGER');

    predictor.reconcile(fromSnapshot(), seq(), []);
    expect(predictor.state.combat.action).toBe('STAGGER');
    expect(predictor.synced).toBe(false); // asks for the exact state

    predictor.reconcile(exactMotion(), seq(), [], true);
    expect(predictor.synced).toBe(true);
    const server = sim.getPlayerMotion('p')!;
    expect(predictor.state.combat).toMatchObject({
      action: 'STAGGER',
      elapsed: server.combat.elapsed,
      duration: server.combat.duration,
    });
    // From here the prediction matches the authority tick for tick, through the stagger's end.
    for (let t = 0; t < 25; t++) {
      step(t === 20 ? ATTACK_LIGHT : 0);
      const actual = sim.getPlayerMotion('p')!;
      expect(predictor.state.combat.action).toBe(actual.combat.action);
      expect(predictor.state.x).toBe(actual.x);
      expect(predictor.state.z).toBe(actual.z);
      predictor.reconcile(fromSnapshot(), seq(), []);
      expect(predictor.synced).toBe(true);
    }
    predictor.dispose();
  });

  it('without the downed rules, a defeated player cannot move, and the prediction agrees', () => {
    // Every shipped preset has the downed rules off (#42): as before them, defeat is final.
    const { sim, foe, predictor, step, seq, fromSnapshot, exactMotion } = predicted({
      stats: { DAMAGE: 10_000 },
    });
    sim.setCombatantControl(foe, { buttons: ATTACK_LIGHT, yaw: Math.PI });
    step();
    sim.setCombatantControl(foe, { buttons: 0, yaw: Math.PI });
    for (let t = 0; t < 6; t++) step();
    expect(sim.getPlayerMotion('p')!.combat.action).toBe('DEFEATED');
    predictor.reconcile(fromSnapshot(), seq(), []);
    predictor.reconcile(exactMotion(), seq(), [], true);
    const from = sim.getPlayerMotion('p')!;
    for (let t = 0; t < 20; t++) {
      step(0, 1);
      const actual = sim.getPlayerMotion('p')!;
      expect(predictor.state.x).toBe(actual.x);
      expect(predictor.state.z).toBe(actual.z);
      predictor.reconcile(fromSnapshot(), seq(), []);
      expect(predictor.synced).toBe(true);
    }
    const to = sim.getPlayerMotion('p')!;
    expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeLessThan(0.01);
    predictor.dispose();
  });

  it('adopts a defeat and exhaustion from the authority, and stays in sync', () => {
    const { sim, foe, predictor, step, seq, fromSnapshot, exactMotion } = predicted(
      { stats: { DAMAGE: 10_000 } },
      true,
    );
    sim.setCombatantControl(foe, { buttons: ATTACK_LIGHT, yaw: Math.PI });
    step();
    sim.setCombatantControl(foe, { buttons: 0, yaw: Math.PI });
    for (let t = 0; t < 6; t++) step();
    expect(sim.getPlayerMotion('p')!.combat.action).toBe('DEFEATED');

    predictor.reconcile(fromSnapshot(), seq(), []);
    expect(predictor.state.combat.action).toBe('DEFEATED');
    predictor.reconcile(exactMotion(), seq(), [], true);
    for (let t = 0; t < 10; t++) {
      step(ATTACK_LIGHT);
      predictor.reconcile(fromSnapshot(), seq(), []);
      expect(predictor.state.combat.action).toBe('DEFEATED');
      expect(predictor.synced).toBe(true);
    }
    // Downed, they crawl (#42): the prediction crawls with the authority, tick for tick.
    const from = sim.getPlayerMotion('p')!;
    for (let t = 0; t < 20; t++) {
      step(0, 1);
      const actual = sim.getPlayerMotion('p')!;
      expect(Math.abs(predictor.state.x - actual.x)).toBeLessThan(0.01);
      expect(Math.abs(predictor.state.z - actual.z)).toBeLessThan(0.01);
      predictor.reconcile(fromSnapshot(), seq(), []);
    }
    const to = sim.getPlayerMotion('p')!;
    expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeGreaterThan(0.5);

    // Exhaustion (a guard broken by a blow) arrives with the exact state too.
    const fresh = predicted();
    const motion = { ...fresh.exactMotion(), exhausted: true, sinceDrain: 0 };
    fresh.predictor.reconcile(motion, fresh.seq(), [], true);
    expect(fresh.predictor.state).toMatchObject({ exhausted: true, sinceDrain: 0 });
    fresh.predictor.dispose();
    predictor.dispose();
  });

  it('mirrors equipment for prediction without touching the inventory', () => {
    const { sim } = arena();
    const empty = sim.getEquipment('p')!;
    const withMaul = {
      ...empty,
      MAIN_HAND: { instanceId: 99, itemId: 'item.splitting-maul', count: 1 },
    };
    sim.mirrorEquipment('p', withMaul as EquipmentState);
    expect(sim.getEquipment('p')!.MAIN_HAND?.itemId).toBe('item.splitting-maul');
    expect(sim.getStats('p')!.DAMAGE).toBe(14);
    expect(sim.getInventory('p')!.slots.every((s) => s === null)).toBe(true);
    expect(sim.events.drain()).toEqual([]);
  });
});
