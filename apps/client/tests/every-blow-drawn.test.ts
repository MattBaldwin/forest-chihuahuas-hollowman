/**
 * Every blow a player can strike is the whole body's (#310): with each thing that goes in the hand
 * that strikes, and with nothing in it. One that content gives no `motion` for falls back to a stock
 * clip that has neither a wind-up nor a hit. (The fists did, and no film showed it: they all had the stick.)
 */
import { ItemType, movesetMove, MovesetType } from '@fch/content';
import { DEFAULT_COMBAT } from '@fch/sim';
import { describe, expect, it } from 'vitest';
import { BlowBody } from '../src/characters/blow-body';
import { gameContent } from '../src/content';

const content = gameContent();
const held = content
  .all(ItemType)
  .filter((i) => i.equipSlot === 'MAIN_HAND')
  .map((i) => [i.id, i.moveset ?? DEFAULT_COMBAT.unarmedMoveset] as const);

describe('every blow a player can strike', () => {
  it('knows what goes in the hand', () => {
    expect(held.length).toBeGreaterThan(2);
  });
  it.each([['nothing', DEFAULT_COMBAT.bareHandsMoveset] as const, ...held])(
    'is drawn from the feet with %s',
    (_, id) => {
      const def = content.require(MovesetType, id);
      const moves = [
        ...[def.light, ...def.chain].map((_, i) => [`light ${i + 1}`, 'LIGHT', i] as const),
        ['heavy', 'HEAVY', 0] as const,
      ];
      const old = moves.flatMap(([name, kind, i]) => {
        const { motion } = movesetMove(def, kind, i);
        return motion !== undefined && BlowBody.knows(motion) ? [] : [name];
      });
      expect(old).toEqual([]);
    },
  );
});
