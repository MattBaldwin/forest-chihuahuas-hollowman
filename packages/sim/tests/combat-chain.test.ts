import { MovesetType } from '@fch/content';
import { INPUT_BUTTON, type AttackKind } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  combatPhase,
  awaitsStamina,
  idleCombat,
  msToTicks,
  stagger,
  stepCombat,
  type StaminaState,
} from '../src/combat/combat';
import { DEFAULT_COMBAT } from '../src/combat/config';
import { sweepStrike } from '../src/combat/hits';
import { createWeaponLookup, resolveAttack } from '../src/combat/weapons';
import { defaultContent } from '../src/content';
import { DEFAULT_STAT_RULES, type CharacterStats } from '../src/equipment/stats';

/* Light chains, cancel windows and presses that must not get lost (#310, #320). */

const config = DEFAULT_COMBAT;
const { ATTACK_LIGHT: LIGHT, ATTACK_HEAVY: HEAVY, DODGE, BLOCK } = INPUT_BUTTON;
const content = defaultContent();
const weapons = createWeaponLookup(
  content,
  config.unarmedMoveset,
  DEFAULT_STAT_RULES.ATTACK_SPEED.base,
);
const stick = weapons.forItem('item.stick');
const club = content.require(MovesetType, 'moveset.club');
const stats = Object.fromEntries(
  Object.entries(DEFAULT_STAT_RULES).map(([k, r]) => [k, r.base]),
) as unknown as CharacterStats;
stats.ATTACK_SPEED = stick.attackSpeed;

function fighter() {
  const combat = idleCombat();
  const stamina: StaminaState = { current: 100, exhausted: false, sinceDrain: 5 };
  const step = (buttons = 0, moveY = 0) =>
    stepCombat(
      combat,
      { buttons, moveX: 0, moveY, yaw: 0, grounded: true },
      stamina,
      (kind: AttackKind, n: number) => resolveAttack(kind, stick, stats, n),
      config,
    ).started;
  /** Steps with `buttons` until something starts; the ticks it took. */
  const until = (buttons: number, max = 200) => {
    for (let t = 1; t <= max; t++) if (step(buttons) !== null) return t;
    return Infinity;
  };
  return { combat, stamina, step, until };
}

describe('a light chain', () => {
  it('goes through its swings in order and round again, from taps made during each swing', () => {
    const { combat, stamina, step, until } = fighter();
    const seen: (string | undefined)[] = [];
    step(LIGHT);
    for (let n = 0; n < 4; n++) {
      stamina.current = 100;
      const a = combat.attack!;
      seen.push(a.motion);
      step(0);
      step(LIGHT); // early in the wind-up: kept, however long the swing
      const waited = until(0);
      expect(waited + 2).toBe(a.windup + a.active + a.chainAfter!);
    }
    expect(seen).toEqual(['forehand', 'backhand', 'overhead', 'forehand']);
  });

  it('never cuts a strike short', () => {
    const { combat, step } = fighter();
    step(LIGHT);
    const phases = new Set<string>();
    for (let t = 0; combat.attack!.step === 0; t++) {
      phases.add(combatPhase(combat));
      step(t % 2 === 0 ? LIGHT : 0);
    }
    expect([...phases]).toEqual(['WINDUP', 'ACTIVE', 'RECOVERY']);
  });

  it('carries on within the grace after a swing ends, and starts over after it', () => {
    const total = (a: { windup: number; active: number; recovery: number }) =>
      a.windup + a.active + a.recovery;
    for (const [wait, motion] of [
      [msToTicks(config.chainGraceMs) - 2, 'backhand'],
      [msToTicks(config.chainGraceMs) + 2, 'forehand'],
    ] as const) {
      const { combat, step } = fighter();
      step(LIGHT);
      for (let t = total(combat.attack!) + wait; t > 0; t--) step(0);
      expect(combat.action).toBe('NONE');
      step(LIGHT);
      expect(combat.attack!.motion).toBe(motion);
    }
  });

  it('starts over after a heavy, a dodge or a stagger', () => {
    for (const interrupt of ['HEAVY', 'DODGE', 'STAGGER'] as const) {
      const { combat, stamina, step, until } = fighter();
      step(LIGHT);
      if (interrupt === 'STAGGER') stagger(combat, 2);
      else {
        step(interrupt === 'HEAVY' ? HEAVY : DODGE);
        until(0);
        stamina.current = 100;
      }
      for (let t = 0; t < 60 && combat.action !== 'NONE'; t++) step(0);
      step(LIGHT);
      expect(combat.attack!.step, interrupt).toBe(0);
    }
  });

  it('lets a held block and a dodge cut in at the moments the move names', () => {
    const third = resolveAttack('LIGHT', stick, stats, 2);
    for (const [button, after, action] of [
      [BLOCK, third.blockAfter!, 'BLOCK'],
      [DODGE, third.dodgeAfter!, 'DODGE'],
    ] as const) {
      const { combat, step } = fighter();
      combat.chainNext = 2;
      combat.chainLeft = 5;
      step(LIGHT);
      expect(combat.attack!.motion).toBe('overhead');
      let ticks = 0;
      while (combat.action === 'LIGHT_ATTACK') {
        step(button);
        ticks++;
      }
      expect(combat.action).toBe(action);
      expect(ticks).toBe(third.windup + third.active + after);
    }
  });

  it('lets a step away end a recovery, but never brings the next attack forward', () => {
    const third = resolveAttack('LIGHT', stick, stats, 2);
    /** Ticks until the finisher gives way, holding the stick and pressing `buttons`. */
    const cut = (moveY: number, buttons: number) => {
      const { combat, step } = fighter();
      combat.chainNext = 2;
      combat.chainLeft = 5;
      step(LIGHT);
      step(0, moveY);
      step(buttons, moveY);
      let ticks = 2;
      while (combat.attack?.motion === 'overhead') {
        step(buttons, moveY);
        ticks++;
      }
      return { ticks, next: combat.action };
    };
    const struck = third.windup + third.active;
    expect(cut(1, 0)).toEqual({ ticks: struck + third.moveAfter!, next: 'NONE' });
    expect(cut(0.1, 0).ticks).toBe(struck + third.recovery);
    // The same tick with the stick held as without it: moving adds no damage per second.
    expect(cut(1, LIGHT)).toEqual({ ...cut(0, LIGHT), next: 'LIGHT_ATTACK' });
  });

  it('falls back to the first swing of a weapon with a shorter chain', () => {
    expect(resolveAttack('LIGHT', weapons.forItem('item.rock'), stats, 2).step).toBe(0);
  });
});

describe('a press is never lost while its button is held (#320)', () => {
  it('attacks as soon as the stamina is back', () => {
    const { stamina, step } = fighter();
    stamina.current = 3;
    for (let t = 0; t < 40; t++) expect(step(HEAVY)).toBeNull();
    stamina.current = club.heavy.staminaCost;
    expect(step(HEAVY)).toBe('HEAVY');
    // One press, one attack: holding on does not repeat it.
    stamina.current = 100;
    for (let t = 0; t < 60; t++) expect(step(HEAVY)).toBeNull();
  });

  it('attacks as soon as a stagger ends, but a tap during it is gone', () => {
    const held = fighter();
    stagger(held.combat, 12);
    for (let t = 1; t < 12; t++) expect(held.step(LIGHT)).toBeNull();
    expect(held.step(LIGHT)).toBe('LIGHT');
    const tapped = fighter();
    stagger(tapped.combat, 6);
    tapped.step(LIGHT);
    expect(tapped.until(0, 30)).toBe(Infinity);
  });

  it('says while it waits for stamina, and only then', () => {
    const { combat, step } = fighter();
    step(LIGHT);
    step(0);
    // Asked for during a swing: waiting for the swing, not for stamina.
    step(LIGHT);
    expect(combat.buffered).toBe('LIGHT');
    expect(awaitsStamina(combat)).toBe(false);

    const poor = fighter();
    expect(awaitsStamina(poor.combat)).toBe(false);
    poor.stamina.current = 3;
    poor.step(HEAVY);
    expect(awaitsStamina(poor.combat)).toBe(true);
    poor.stamina.current = 100;
    expect(poor.step(HEAVY)).toBe('HEAVY');
    expect(awaitsStamina(poor.combat)).toBe(false);
  });

  it('still forgets a tap it could not pay for', () => {
    const { stamina, step, until } = fighter();
    stamina.current = 3;
    step(HEAVY);
    for (let t = 0; t < msToTicks(config.inputBufferMs); t++) step(0);
    stamina.current = 100;
    expect(until(0, 30)).toBe(Infinity);
  });
});

describe('sweep direction', () => {
  it('a right-to-left swing reaches the right side first', () => {
    const at = (x: number) => ({ x, y: 0, z: -1, radius: 0.1, height: 1.8 });
    const origin = { x: 0, y: 1.2, z: 0 };
    const swing = (step: number, active: number, x: number) => {
      const a = { ...resolveAttack('LIGHT', stick, stats, step), active: 2, reach: 1.4 };
      return sweepStrike(origin, a, 0, active, at(x), config) !== null;
    };
    // Yaw 0 faces -z, with +x to the right.
    expect([swing(0, 0, 0.8), swing(0, 1, 0.8)]).toEqual([true, false]);
    expect([swing(1, 0, 0.8), swing(1, 1, 0.8)]).toEqual([false, true]);
  });
});
