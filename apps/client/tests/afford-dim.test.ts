import { describe, expect, it } from 'vitest';
import { INITIAL_GAME_STATE, type ClientGameState } from '../src/state/game-store';
import { CANT, selectUnaffordable } from '../src/ui/touch/touch-context';

/*
 * #296 round 7: one rule for dimming. Attack, Dodge and Block dim exactly when the player's
 * stamina can't pay for them (the sim's `affordableActions`), and never otherwise.
 */

const ME = 1;
function state(stamina: number | null, exhausted = false, mainHand?: string): ClientGameState {
  return {
    ...INITIAL_GAME_STATE,
    localEntityId: ME,
    exhausted,
    equipment: mainHand
      ? ({ MAIN_HAND: { itemId: mainHand } } as unknown as ClientGameState['equipment'])
      : INITIAL_GAME_STATE.equipment,
    entities: {
      [ME]: {
        kind: 'PLAYER',
        transform: { x: 0, y: 0, z: 0, yaw: 0 },
        ...(stamina === null ? {} : { player: { stamina } }),
      },
    } as unknown as ClientGameState['entities'],
  };
}

describe('dimming what the player cannot afford (#296 round 7)', () => {
  it('dims nothing when rested', () => {
    expect(selectUnaffordable(state(100))).toBe(0);
  });

  it('dims everything paid for while exhausted', () => {
    expect(selectUnaffordable(state(30, true))).toBe(CANT.ATTACK | CANT.DODGE | CANT.BLOCK);
  });

  it('dims only what costs more than is left', () => {
    // Unarmed: a punch costs 8, a dodge 20; a block needs only some stamina.
    expect(selectUnaffordable(state(10))).toBe(CANT.DODGE);
    expect(selectUnaffordable(state(5))).toBe(CANT.ATTACK | CANT.DODGE);
    expect(selectUnaffordable(state(0))).toBe(CANT.ATTACK | CANT.DODGE | CANT.BLOCK);
  });

  it("uses the weapon in hand's cost", () => {
    // The maul's light swing costs 18: 10 pays for a punch, not for it.
    expect(selectUnaffordable(state(10, false, 'item.splitting-maul')) & CANT.ATTACK).toBe(
      CANT.ATTACK,
    );
  });

  it('dims nothing before the player has a body', () => {
    expect(selectUnaffordable({ ...INITIAL_GAME_STATE, localEntityId: null })).toBe(0);
  });
});
