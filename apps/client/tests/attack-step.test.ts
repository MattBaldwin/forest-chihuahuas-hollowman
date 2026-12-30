import { emptyInput, INPUT_BUTTON } from '@fch/protocol';
import {
  DEFAULT_CHARACTER,
  DEFAULT_CRAFTING,
  DEFAULT_STASH,
  type PlayerMotionState,
  type ResolvedAttack,
} from '@fch/sim';
import { describe, expect, it } from 'vitest';
import { AT_CAMP, attackStep, type Foe } from '../src/net/attack-step';

/** #310: which attacks ask to step in, and towards whom. How far is the sim's (`step-in.test.ts`). */
const attack = { windup: 6, reach: 1.1, hitRadius: 0.2, stepIn: 1.1 } as ResolvedAttack;

const standing = (over: { stepIn?: number; stepAlone?: number; swingAhead?: boolean } = {}) => ({
  state: { x: 0, z: 0, combat: { attack: null, elapsed: 0 } } as PlayerMotionState,
  swingAhead: over.swingAhead ?? false,
  previewAttack: () => ({
    ...attack,
    stepIn: over.stepIn ?? 1.1,
    stepAlone: over.stepAlone ?? 0,
  }),
});
const press = { ...emptyInput(1, 1), buttons: INPUT_BUTTON.ATTACK_LIGHT };
/** Yaw 0 looks along -Z. */
const ahead: Foe = { x: 0, z: -2.6 };

describe('attackStep (#310)', () => {
  it('asks for a step towards someone out of reach in front', () => {
    expect(attackStep(standing(), press, [ahead])).toBeGreaterThan(0);
  });

  it('with nobody in reach it asks for the short step of its own, unless the player is walking', () => {
    const alone = attackStep(standing({ stepAlone: 0.5 }), press, []);
    expect(alone * attack.windup).toBeCloseTo(0.5);
    expect(attackStep(standing({ stepAlone: 0.5 }), press, [{ x: 0, z: 1 }])).toBe(alone);
    expect(attackStep(standing({ stepAlone: 0.5 }), { ...press, moveY: 1 }, [])).toBe(0);
  });

  it('asks for none without an attack, or for a weapon that has no step', () => {
    expect(attackStep(standing(), emptyInput(1, 1), [ahead])).toBe(0);
    expect(attackStep(standing(), press, [])).toBe(0);
    expect(attackStep(standing({ stepIn: 0 }), press, [ahead])).toBe(0);
  });

  it('steps only towards who is aimed at', () => {
    expect(attackStep(standing(), press, [{ x: 2.6, z: 0 }])).toBe(0);
    expect(attackStep(standing(), press, [{ x: 0, z: 2.6 }])).toBe(0);
  });

  it('a buffered attack steps too, with the button already up', () => {
    expect(attackStep(standing({ swingAhead: true }), emptyInput(1, 1), [ahead])).toBeGreaterThan(
      0,
    );
  });

  it('never ends in the fire or the stash, which the sim lets a body through', () => {
    expect(AT_CAMP).toEqual([DEFAULT_CRAFTING.campfire, DEFAULT_STASH]);
    const step = (x: number, z: number) =>
      attackStep(standing(), press, [ahead], null, [{ x, z, radius: 0.9 }]);
    const wish = step(0, 9);
    const touches = 0.9 + DEFAULT_CHARACTER.radius;
    expect(step(0, -touches - 0.05)).toBeCloseTo(0.05);
    expect(step(0, -touches)).toBeCloseTo(0);
    expect(step(0.5, -0.6)).toBe(0);
    // Past it, or away from it: as ever.
    expect(step(touches + 0.05, -1)).toBe(wish);
    expect(step(0, 0.5)).toBe(wish);
  });

  describe('in the light of a burning fire', () => {
    const wish = attackStep(standing(), press, [ahead]);
    /** The player is at the origin; the fire behind them, its light ending `left` m ahead of them. */
    const fire = (left: number) => ({ x: 0, z: 6 - left, safeRadius: 6 });
    const step = (left: number, over: Partial<typeof press> = {}) =>
      attackStep(standing(), { ...press, ...over }, [ahead], fire(left));

    it('it goes no further than the light', () => {
      expect(step(5)).toBe(wish);
      expect(step(DEFAULT_CHARACTER.radius + 0.05)).toBeCloseTo(0.05);
      expect(step(DEFAULT_CHARACTER.radius)).toBeCloseTo(0);
      expect(step(0.1)).toBe(0);
    });

    it('towards the fire, from outside its light, or with it out: as ever', () => {
      const across = { x: 0, z: -5.9, safeRadius: 6 };
      expect(attackStep(standing(), press, [ahead], across)).toBe(wish);
      expect(step(-1)).toBe(wish);
      expect(attackStep(standing(), press, [ahead], null)).toBe(wish);
    });

    it('a stick pushed out of it is the player’s own choice', () => {
      expect(step(0.1, { moveY: 1 })).toBeGreaterThan(0);
      expect(step(0.1, { moveY: -1 })).toBe(0);
    });
  });
});
