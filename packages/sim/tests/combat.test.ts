import { MovesetType } from '@fch/content';
import { INPUT_BUTTON, type AttackKind } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  combatPhase,
  idleCombat,
  isInvulnerable,
  isParrying,
  moveModifiers,
  dodgeTravelled,
  msToTicks,
  defeat,
  stagger,
  stepCombat,
  type CombatInput,
  type CombatMotion,
  type ResolvedAttack,
  type StaminaState,
} from '../src/combat/combat';
import { DEFAULT_COMBAT, STAT_LIMITS } from '../src/combat/config';
import {
  closestSegmentPoints,
  mitigate,
  resolveHit,
  sweepStrike,
  type Defender,
} from '../src/combat/hits';
import { createWeaponLookup, effectiveStats, resolveAttack } from '../src/combat/weapons';
import { defaultContent } from '../src/content';
import { DEFAULT_STAT_RULES, type CharacterStats } from '../src/equipment/stats';

const config = DEFAULT_COMBAT;
const content = defaultContent();
const weapons = createWeaponLookup(
  content,
  config.unarmedMoveset,
  DEFAULT_STAT_RULES.ATTACK_SPEED.base,
);
const baseStats = (): CharacterStats => {
  const out = {} as CharacterStats;
  for (const [k, r] of Object.entries(DEFAULT_STAT_RULES)) out[k as keyof CharacterStats] = r.base;
  return out;
};

/** A test attack: 2 ticks wind-up, 2 active, 3 recovery. */
const ATTACK: ResolvedAttack = {
  kind: 'LIGHT',
  move: 'moveset.test:LIGHT',
  windup: 2,
  active: 2,
  recovery: 3,
  damage: 10,
  damageType: 'PHYSICAL',
  reach: 1,
  hitRadius: 0.2,
  arc: Math.PI / 2,
  staminaCost: 10,
  hitStagger: 0,
};

function fighter() {
  const combat = idleCombat();
  const stamina: StaminaState = { current: 100, exhausted: false, sinceDrain: 5 };
  const input = (buttons = 0, extra: Partial<CombatInput> = {}): CombatInput => ({
    buttons,
    moveX: 0,
    moveY: 0,
    yaw: 0,
    grounded: true,
    ...extra,
  });
  const step = (buttons = 0, extra: Partial<CombatInput> = {}, attack = ATTACK) =>
    stepCombat(
      combat,
      input(buttons, extra),
      stamina,
      (kind: AttackKind) => ({ ...attack, kind }),
      config,
    );
  return { combat, stamina, step };
}

/** Phase on each tick, starting with the tick the button is pressed. */
function timeline(c: CombatMotion, step: (b?: number) => unknown, ticks: number, press: number) {
  const out: string[] = [];
  for (let t = 0; t < ticks; t++) {
    step(t === 0 ? press : 0);
    out.push(c.action === 'NONE' ? 'NONE' : combatPhase(c) === 'NONE' ? c.action : combatPhase(c));
  }
  return out;
}

describe('attack timings', () => {
  it('runs wind-up, active and recovery for exactly their ticks, then frees the fighter', () => {
    const { combat, step } = fighter();
    expect(timeline(combat, step, 9, INPUT_BUTTON.ATTACK_LIGHT)).toEqual([
      'WINDUP',
      'WINDUP',
      'ACTIVE',
      'ACTIVE',
      'RECOVERY',
      'RECOVERY',
      'RECOVERY',
      'NONE',
      'NONE',
    ]);
  });

  it('turns moveset milliseconds into ticks, scaled by the wielder attack speed', () => {
    const unarmed = content.require(MovesetType, 'moveset.unarmed');
    const fist = resolveAttack('LIGHT', weapons.forItem(undefined), baseStats());
    expect([fist.windup, fist.active, fist.recovery]).toEqual([
      msToTicks(unarmed.light.windupMs),
      msToTicks(unarmed.light.activeMs),
      msToTicks(unarmed.light.recoveryMs),
    ]);
    expect(fist.damage).toBe(DEFAULT_STAT_RULES.DAMAGE.base);
    // Twice the weapon's own attack speed halves every phase.
    const fast = resolveAttack('LIGHT', weapons.forItem(undefined), {
      ...baseStats(),
      ATTACK_SPEED: DEFAULT_STAT_RULES.ATTACK_SPEED.base * 2,
    });
    expect(fast.windup).toBe(Math.round(fist.windup / 2));
    expect(fast.recovery).toBe(Math.round(fist.recovery / 2));
    expect(fast.active).toBeGreaterThanOrEqual(1);
  });

  it('uses each weapon moveset, and a heavy attack is slower, costlier and harder', () => {
    const stick = weapons.forItem('item.stick');
    expect(stick.moveset.id).toBe('moveset.club');
    expect(stick.attackSpeed).toBe(1.2);
    const stats = { ...baseStats(), DAMAGE: 5, ATTACK_SPEED: 1.2, REACH: 1.4 };
    const light = resolveAttack('LIGHT', stick, stats);
    const heavy = resolveAttack('HEAVY', stick, stats);
    expect(light.reach).toBe(1.4);
    expect(heavy.windup).toBeGreaterThan(light.windup);
    expect(heavy.staminaCost).toBeGreaterThan(light.staminaCost);
    expect(heavy.damage).toBeGreaterThan(light.damage);
    // An item without a moveset fights unarmed, with its own numbers.
    expect(weapons.forItem('item.torch').moveset.id).toBe('moveset.unarmed');
    expect(weapons.forItem('item.no-such-thing').moveset.id).toBe('moveset.unarmed');
  });

  it('follows the look during wind-up, then holds the strike direction', () => {
    const { combat, step } = fighter();
    step(INPUT_BUTTON.ATTACK_LIGHT, { yaw: 0.1 });
    step(0, { yaw: 0.2 });
    step(0, { yaw: 0.3 }); // first active tick
    step(0, { yaw: 1.5 });
    expect(combatPhase(combat)).toBe('ACTIVE');
    expect(combat.attackYaw).toBe(0.3);
  });

  it('buffers a press made while busy and acts on it when free', () => {
    const { combat, step } = fighter();
    step(INPUT_BUTTON.ATTACK_LIGHT);
    for (let t = 0; t < 4; t++) step(); // into recovery
    step(INPUT_BUTTON.ATTACK_HEAVY); // too early: remembered
    step();
    expect(combat.action).toBe('LIGHT_ATTACK');
    step();
    expect(combat.action).toBe('HEAVY_ATTACK');
    expect(combat.elapsed).toBe(0);
  });

  it('forgets a buffered press after the buffer window', () => {
    const { combat, step } = fighter();
    const long = { ...ATTACK, recovery: 20 };
    step(INPUT_BUTTON.ATTACK_LIGHT, {}, long);
    step(INPUT_BUTTON.ATTACK_HEAVY, {}, long);
    for (let t = 0; t < 30; t++) step(0, {}, long);
    expect(combat.action).toBe('NONE');
  });
});

describe('an attack asked for during a dodge (#310)', () => {
  const { DODGE, ATTACK_LIGHT, ATTACK_HEAVY, BLOCK } = INPUT_BUTTON;
  const TICKS = msToTicks(config.dodgeMs);
  /** A dodge with these buttons pressed so many ticks into it; stops as it ends. */
  function dodge(
    presses: Record<number, number>,
    before?: (f: ReturnType<typeof fighter>) => void,
  ) {
    const f = fighter();
    f.step(DODGE);
    for (let t = 1; t <= TICKS; t++) {
      expect(f.combat.action).toBe('DODGE');
      if (t === TICKS) before?.(f);
      f.step(presses[t] ?? 0);
    }
    return f;
  }

  it('comes out as the dodge ends, however early the tap was', () => {
    for (let t = 1; t < TICKS; t++) {
      expect(dodge({ [t]: ATTACK_LIGHT }).combat.action, `tick ${t}`).toBe('LIGHT_ATTACK');
      expect(dodge({ [t]: ATTACK_HEAVY }).combat.action, `tick ${t}`).toBe('HEAVY_ATTACK');
    }
  });

  it('is one press, and the last one wins', () => {
    expect(dodge({ 1: ATTACK_LIGHT, 3: ATTACK_HEAVY }).combat.action).toBe('HEAVY_ATTACK');
    expect(dodge({ 1: ATTACK_LIGHT, 6: DODGE }).combat.elapsed).toBe(0);
    expect(dodge({ 1: ATTACK_LIGHT, 6: DODGE }).combat.action).toBe('DODGE');
    expect(dodge({ 1: ATTACK_LIGHT, 3: BLOCK }).combat.action).toBe('NONE');
    expect(dodge({ 1: BLOCK, 3: ATTACK_LIGHT }).combat.action).toBe('LIGHT_ATTACK');
    const once = dodge({ 1: ATTACK_LIGHT });
    for (let t = 0; t < 20; t++) once.step();
    expect(once.combat.action).toBe('NONE');
  });

  it('is lost to a blow that staggers or downs them', () => {
    for (const struck of [(c: CombatMotion) => stagger(c, 4), defeat]) {
      const f = fighter();
      f.step(DODGE);
      f.step(ATTACK_LIGHT);
      struck(f.combat);
      for (let t = 0; t < 12; t++) {
        f.step();
        expect(f.combat.action).not.toBe('LIGHT_ATTACK');
      }
    }
  });

  it('needs its stamina when it comes out, not when it was pressed', () => {
    const poor = (f: ReturnType<typeof fighter>) => void (f.stamina.current = 0);
    expect(dodge({ 1: ATTACK_LIGHT }, poor).combat.action).toBe('NONE');
    const f = fighter();
    f.stamina.current = config.dodgeStaminaCost;
    f.step(DODGE);
    f.step(ATTACK_LIGHT);
    f.stamina.current = 100;
    f.stamina.exhausted = false;
    for (let t = 2; t <= TICKS; t++) f.step();
    expect(f.combat.action).toBe('LIGHT_ATTACK');
  });
});

describe('stamina gating', () => {
  it('spends stamina to attack, and refuses an attack it cannot afford', () => {
    const { combat, stamina, step } = fighter();
    stamina.current = 15;
    step(INPUT_BUTTON.ATTACK_LIGHT);
    expect(combat.action).toBe('LIGHT_ATTACK');
    expect(stamina.current).toBe(5);
    expect(stamina.sinceDrain).toBe(0);
    for (let t = 0; t < 8; t++) step();
    step(INPUT_BUTTON.ATTACK_LIGHT);
    expect(combat.action).toBe('NONE');
    expect(stamina.current).toBe(5);
  });

  it('exhausts when an action empties the pool, and an exhausted fighter cannot act or block', () => {
    const { combat, stamina, step } = fighter();
    stamina.current = 10;
    step(INPUT_BUTTON.ATTACK_LIGHT);
    expect(stamina).toMatchObject({ current: 0, exhausted: true });
    for (let t = 0; t < 8; t++) step();
    stamina.current = 50; // regenerated, but still exhausted until movement clears it
    step(INPUT_BUTTON.BLOCK);
    expect(combat.action).toBe('NONE');
    stamina.exhausted = false;
    step(INPUT_BUTTON.BLOCK);
    expect(combat.action).toBe('BLOCK');
  });

  it('refuses attacks and dodges while exhausted, even with the stamina for them', () => {
    for (const button of [
      INPUT_BUTTON.ATTACK_LIGHT,
      INPUT_BUTTON.ATTACK_HEAVY,
      INPUT_BUTTON.DODGE,
    ]) {
      const { combat, stamina, step } = fighter();
      stamina.current = 100; // far above any cost
      stamina.exhausted = true;
      step(button);
      expect(combat.action).toBe('NONE');
      expect(stamina.current).toBe(100);
    }
  });

  it('needs the dodge cost and solid ground; a refused press waits out the buffer window', () => {
    const { combat, stamina, step } = fighter();
    stamina.current = config.dodgeStaminaCost - 1;
    step(INPUT_BUTTON.DODGE);
    expect(combat.action).toBe('NONE');
    stamina.current = config.dodgeStaminaCost; // affordable within the buffer window: it goes
    step(0);
    expect(combat.action).toBe('DODGE');
    expect(stamina.current).toBe(0);

    const air = fighter();
    air.step(INPUT_BUTTON.DODGE, { grounded: false });
    expect(air.combat.action).toBe('NONE');
    for (let t = 0; t < msToTicks(config.inputBufferMs); t++) air.step(0, { grounded: false });
    air.step(0); // landed, but the press has expired
    expect(air.combat.action).toBe('NONE');
    air.step(INPUT_BUTTON.DODGE);
    expect(air.combat.action).toBe('DODGE');
    expect(air.stamina.current).toBe(100 - config.dodgeStaminaCost);
  });
});

describe('block, parry and dodge windows', () => {
  it('raises a block while held; its first ticks parry', () => {
    const { combat, step } = fighter();
    const parryTicks = msToTicks(config.parryWindowMs);
    step(INPUT_BUTTON.BLOCK);
    expect(combat.action).toBe('BLOCK');
    for (let t = 0; t < parryTicks; t++) {
      expect(isParrying(combat, config)).toBe(true);
      step(INPUT_BUTTON.BLOCK);
    }
    expect(isParrying(combat, config)).toBe(false);
    expect(combat.action).toBe('BLOCK');
    step(0);
    expect(combat.action).toBe('NONE');
  });

  it('opens a parry window only on a fresh press, never on a block held up again', () => {
    const { combat, step } = fighter();
    const { BLOCK, ATTACK_LIGHT } = INPUT_BUTTON;
    // Out of a held block into an attack and back: the block goes up again, but cannot parry.
    step(BLOCK);
    expect(isParrying(combat, config)).toBe(true);
    step(BLOCK | ATTACK_LIGHT);
    expect(combat.action).toBe('LIGHT_ATTACK');
    for (let t = 0; t < 10 && combat.action !== 'BLOCK'; t++) step(BLOCK);
    expect(combat.action).toBe('BLOCK');
    expect(isParrying(combat, config)).toBe(false);
    // Through a stagger, the same.
    stagger(combat, 3);
    for (let t = 0; t < 5 && combat.action !== 'BLOCK'; t++) step(BLOCK);
    expect(combat.action).toBe('BLOCK');
    expect(isParrying(combat, config)).toBe(false);
  });

  it('does not parry within the re-arm time of releasing block; blocking still works', () => {
    const { combat, step } = fighter();
    const { BLOCK } = INPUT_BUTTON;
    const rearm = msToTicks(config.parryRearmMs);
    expect(rearm).toBe(8);
    // Tapping: hold 4 ticks, release 1, press again.
    const parried: boolean[] = [];
    for (let round = 0; round < 5; round++) {
      for (let t = 0; t < 4; t++) {
        step(BLOCK);
        parried.push(isParrying(combat, config));
      }
      step(0);
      parried.push(false);
    }
    // Only the very first press (from rest) opens a window.
    expect(parried.filter(Boolean)).toHaveLength(4);
    expect(parried.slice(5).some(Boolean)).toBe(false);
    // Each later block still blocks.
    step(BLOCK);
    expect(combat.action).toBe('BLOCK');
    // Pressed again one tick before the re-arm time is up: no parry.
    step(0); // released (tick 0)
    for (let t = 1; t < rearm - 1; t++) step(0);
    step(BLOCK); // tick rearm - 1
    expect(isParrying(combat, config)).toBe(false);
    // Pressed exactly the re-arm time after release: a fresh press parries again.
    step(0);
    for (let t = 1; t < rearm; t++) step(0);
    step(BLOCK); // tick rearm
    expect(isParrying(combat, config)).toBe(true);
  });

  it('is invulnerable only inside the dodge i-frames, and moves at dodge speed', () => {
    const { combat, step } = fighter();
    step(INPUT_BUTTON.DODGE, { moveX: 1, yaw: 0 });
    const frames: boolean[] = [];
    const pace: number[] = [];
    for (let t = 0; t < msToTicks(config.dodgeMs); t++) {
      frames.push(isInvulnerable(combat, config));
      const mods = moveModifiers(combat, config, 100, 1);
      // Strafing right at yaw 0 is +X.
      pace.push(mods.overrideVx!);
      expect(mods.overrideVz).toBeCloseTo(0);
      step();
    }
    // Fastest at once, slowing all the way (#310), at `dodgeSpeed` on average.
    expect(pace[0]).toBeGreaterThan(config.dodgeSpeed * 1.3);
    for (let i = 1; i < pace.length; i++) expect(pace[i]).toBeLessThan(pace[i - 1]!);
    expect(pace.reduce((a, b) => a + b, 0) / pace.length).toBeCloseTo(config.dodgeSpeed);
    // What is drawn from it agrees, between ticks too.
    expect(dodgeTravelled(0)).toBe(0);
    expect(dodgeTravelled(0.05)).toBeCloseTo(pace[0]! / config.dodgeSpeed / pace.length);
    expect(dodgeTravelled(config.dodgeMs / 1000)).toBeCloseTo(1);
    expect(dodgeTravelled(9)).toBeCloseTo(1);
    const start = msToTicks(config.dodgeIframeStartMs);
    const end = msToTicks(config.dodgeIframeEndMs);
    expect(frames).toEqual(frames.map((_, i) => i >= start && i < end));
    expect(combat.action).toBe('NONE');
  });

  it('steps back when dodging with no direction held', () => {
    const { combat, step } = fighter();
    step(INPUT_BUTTON.DODGE, { yaw: 0 }); // yaw 0 faces -Z
    expect(combat.dirZ).toBeCloseTo(1);
  });

  it('lets a dodge cut recovery short, but not the wind-up', () => {
    const { combat, step } = fighter();
    step(INPUT_BUTTON.ATTACK_LIGHT);
    step(INPUT_BUTTON.DODGE); // wind-up: buffered
    expect(combat.action).toBe('LIGHT_ATTACK');
    step();
    step();
    step(); // recovery
    expect(combat.action).toBe('DODGE');
  });

  it('slows attackers and blockers, and a stagger stops the fighter and drops its plans', () => {
    const { combat, step } = fighter();
    step(INPUT_BUTTON.ATTACK_LIGHT);
    // Slower and slower over the wind-up, at its slowest as the blow goes out (#310).
    let last = 1;
    while (combat.elapsed < combat.attack!.windup) {
      const mods = moveModifiers(combat, config, 100, 1);
      expect(mods).toMatchObject({ canSprint: false, canJump: false });
      expect(mods.speedFactor).toBeLessThan(last);
      last = mods.speedFactor;
      step();
    }
    expect(last).toBeGreaterThan(config.attackMoveFactor);
    expect(moveModifiers(combat, config, 100, 1).speedFactor).toBe(config.attackMoveFactor);
    // And picks its pace up again over the recovery, never in one jump (#310).
    const { windup, active, recovery } = combat.attack!;
    while (combat.elapsed < windup + active) step();
    last = config.attackMoveFactor;
    for (let i = 0; i < recovery; i++) {
      const { speedFactor } = moveModifiers(combat, config, 100, 1);
      expect(speedFactor).toBeGreaterThan(last);
      expect(speedFactor - last).toBeLessThan(0.2);
      last = speedFactor;
      step();
    }
    step(INPUT_BUTTON.ATTACK_HEAVY);
    stagger(combat, 3);
    expect(combat).toMatchObject({ action: 'STAGGER', buffered: null, attack: null });
    expect(moveModifiers(combat, config, 100, 1).speedFactor).toBe(0);
    step(INPUT_BUTTON.ATTACK_LIGHT); // ignored while staggered
    step();
    step();
    expect(combat.action).toBe('NONE');
    expect(moveModifiers(idleCombat(), config, 100, 1.3).speedFactor).toBe(1.3);
  });
});

describe('hit resolution', () => {
  const defender = (combat: CombatMotion, extra: Partial<Defender> = {}): Defender => ({
    combat,
    yaw: 0, // facing -Z
    x: 0,
    z: 0,
    stamina: 100,
    armor: 0,
    resist: { PHYSICAL: 0, FIRE: 0, LIGHT: 0 },
    ...extra,
  });
  /** A block raised by a fresh press (it may parry). */
  const blocking = (elapsed: number): CombatMotion => ({
    ...idleCombat(),
    action: 'BLOCK',
    elapsed,
    parryable: true,
  });

  it('lands a clean hit in full, with the move stagger', () => {
    const out = resolveHit(defender(idleCombat()), 0, -1, { ...ATTACK, hitStagger: 4 }, config);
    expect(out).toEqual({
      kind: 'DAMAGED',
      amount: 10,
      blocked: false,
      staminaCost: 0,
      stagger: 4,
      guardBroken: false,
    });
  });

  it('parries a strike from the front at the start of a block', () => {
    const out = resolveHit(defender(blocking(1)), 0, -1, ATTACK, config);
    expect(out).toEqual({ kind: 'PARRIED', attackerStagger: msToTicks(config.parryStaggerMs) });
  });

  it('only blocks, never parries, with a block that was not freshly pressed', () => {
    const held = { ...blocking(1), parryable: false };
    expect(resolveHit(defender(held), 0, -1, ATTACK, config)).toMatchObject({
      kind: 'DAMAGED',
      blocked: true,
    });
  });

  it('blocks a strike from the front: less damage, stamina per damage', () => {
    const out = resolveHit(defender(blocking(20)), 0, -1, ATTACK, config);
    expect(out).toMatchObject({ kind: 'DAMAGED', blocked: true, stagger: 0 });
    if (out.kind !== 'DAMAGED') throw new Error('expected damage');
    expect(out.amount).toBeCloseTo(10 * (1 - config.blockDamageReduction));
    expect(out.staminaCost).toBe(10 * config.blockStaminaPerDamage);
  });

  it('cannot block or parry a strike from behind', () => {
    expect(resolveHit(defender(blocking(1)), 0, 1, ATTACK, config)).toMatchObject({
      kind: 'DAMAGED',
      amount: 10,
      blocked: false,
    });
  });

  it('breaks a guard that runs out of stamina: full damage and a stagger', () => {
    const out = resolveHit(defender(blocking(20), { stamina: 5 }), 0, -1, ATTACK, config);
    expect(out).toMatchObject({
      kind: 'DAMAGED',
      amount: 10,
      blocked: false,
      guardBroken: true,
      staminaCost: 5,
      stagger: msToTicks(config.guardBreakStaggerMs),
    });
  });

  it('evades inside dodge i-frames, and not outside them', () => {
    const dodge = (elapsed: number): CombatMotion => ({
      ...idleCombat(),
      action: 'DODGE',
      elapsed,
      duration: 8,
    });
    expect(resolveHit(defender(dodge(2)), 0, -1, ATTACK, config)).toEqual({ kind: 'EVADED' });
    expect(resolveHit(defender(dodge(7)), 0, -1, ATTACK, config).kind).toBe('DAMAGED');
  });

  it('applies resistances by type, and armour to physical damage only, never below the floor', () => {
    const resist = { PHYSICAL: 0, FIRE: 0.5, LIGHT: -1 };
    expect(mitigate(10, 'FIRE', 100, resist, config)).toBe(5);
    expect(mitigate(10, 'LIGHT', 100, resist, config)).toBe(20);
    expect(mitigate(10, 'PHYSICAL', 3, resist, config)).toBe(7);
    expect(mitigate(10, 'PHYSICAL', 100, resist, config)).toBe(10 * config.minArmorFraction);
    expect(mitigate(10, 'PHYSICAL', -50, resist, config)).toBe(10);
  });
});

describe('strike geometry', () => {
  const origin = { x: 0, y: 1.26, z: 0 };
  const target = (x: number, z: number, y = 0, height = 1.8) => ({ x, y, z, radius: 0.35, height });
  const strike = { ...ATTACK, reach: 1, hitRadius: 0.2, active: 1, arc: 0 };

  it('measures segment distances', () => {
    const r = closestSegmentPoints(
      { x: 0, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
      { x: 1, y: -1, z: 1 },
      { x: 1, y: 1, z: 1 },
    );
    expect(r.s).toBeCloseTo(0.5);
    expect(r.t).toBeCloseTo(0.5);
    expect(r.dist2).toBeCloseTo(1);
  });

  it('reaches a target in front within reach plus both radii, not beyond or behind', () => {
    expect(sweepStrike(origin, strike, 0, 0, target(0, -1.5), config)).not.toBeNull();
    expect(sweepStrike(origin, strike, 0, 0, target(0, -1.6), config)).toBeNull();
    expect(sweepStrike(origin, strike, 0, 0, target(0, 1), config)).toBeNull();
  });

  it('sweeps its arc across the active ticks', () => {
    const swing = { ...strike, active: 2, arc: Math.PI / 2 };
    // 45° to the attacker's left (+yaw): reached on the first active tick only.
    const left = target(-Math.sin(Math.PI / 4) * 1.2, -Math.cos(Math.PI / 4) * 1.2);
    expect(sweepStrike(origin, swing, 0, 0, left, config)).not.toBeNull();
    expect(sweepStrike(origin, swing, 0, 1, left, config)).toBeNull();
    // A thrust (no arc) misses it.
    expect(sweepStrike(origin, strike, 0, 0, left, config)).toBeNull();
  });

  it('reports where the strike landed', () => {
    expect(sweepStrike(origin, strike, 0, 0, target(0, -1), config)?.location).toBe('TORSO');
    expect(sweepStrike(origin, strike, 0, 0, target(0, -1, 0.1, 1.3), config)?.location).toBe(
      'HEAD',
    );
    expect(sweepStrike(origin, strike, 0, 0, target(0, -1, 0.9), config)?.location).toBe('LEGS');
  });
});

describe('stat floors', () => {
  it('keeps the stats combat and movement read inside their limits', () => {
    const s = effectiveStats({
      ...baseStats(),
      MOVE_SPEED: 0,
      STAMINA_MAX: -40,
      ARMOR: -3,
      ATTACK_SPEED: 0,
      DAMAGE: -1,
      REACH: Number.NaN,
    });
    expect(s.MOVE_SPEED).toBe(STAT_LIMITS.MOVE_SPEED.min);
    expect(s.STAMINA_MAX).toBe(STAT_LIMITS.STAMINA_MAX.min);
    expect(s.ARMOR).toBe(0);
    expect(s.ATTACK_SPEED).toBe(STAT_LIMITS.ATTACK_SPEED.min);
    expect(s.DAMAGE).toBe(0);
    expect(s.REACH).toBe(STAT_LIMITS.REACH.min);
    // A near-zero attack speed slows attacks only so far.
    const slow = resolveAttack('LIGHT', weapons.forItem(undefined), {
      ...baseStats(),
      ATTACK_SPEED: 0,
    });
    expect(slow.windup).toBe(msToTicks(150 * 4));
  });
});
