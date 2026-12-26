import { emptyInput, INPUT_BUTTON } from '@fch/protocol';
import type { PlayerMotionState, ResolvedAttack } from '@fch/sim';
import { describe, expect, it } from 'vitest';
import { attackStep, type Foe } from '../src/net/attack-step';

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
});
