import { loadGameContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { blowFor, seversWith, swingFor } from '../src/combat-fx/swing-for';

describe('swingFor (#310)', () => {
  const content = loadGameContent();

  it('finds each swing of a chain from the move and step an attack announces', () => {
    const chain = [0, 1, 2].map((step) => swingFor(content, 'moveset.club:LIGHT', step));
    expect(chain.map((c) => c?.motion)).toEqual(['forehand', 'backhand', 'overhead']);
    expect(chain.some((c) => c?.flat)).toBe(false);
  });

  it('names none for a move without a swing, an unknown moveset, or no move', () => {
    expect(swingFor(content, 'moveset.heavy-two-handed:HEAVY', 0)).toBeUndefined();
    expect(swingFor(content, 'moveset.nope:LIGHT', 0)).toBeUndefined();
    expect(swingFor(content, undefined, 0)).toBeUndefined();
  });

  it('tells a bare hand, which takes nothing off, from what does', () => {
    expect(seversWith(content, 'moveset.fists:HEAVY')).toBe(false);
    expect(seversWith(content, 'moveset.unarmed:LIGHT')).toBe(false);
    expect(seversWith(content, 'moveset.heavy-two-handed:LIGHT')).toBe(true);
    expect(seversWith(content, 'moveset.claws:LIGHT')).toBe(true);
    expect(seversWith(content, undefined)).toBe(true);
  });

  it('tells what strikes, and how hard, from what an attack announces (#487)', () => {
    const chain = [0, 1, 2].map((step) => blowFor(content, 'moveset.club:LIGHT', step)?.strength);
    expect(chain).toEqual(['light', 'light', 'chain']);
    expect(blowFor(content, 'moveset.club:HEAVY')).toEqual({ strikes: 'WOOD', strength: 'heavy' });
    // Without a chain every light blow is one.
    expect(blowFor(content, 'moveset.claws:LIGHT')).toEqual({
      strikes: 'CLAWS',
      strength: 'light',
    });
    expect(blowFor(content, 'moveset.unarmed:LIGHT')?.strikes).toBeUndefined();
    expect(blowFor(content, 'moveset.nope:LIGHT')).toBeUndefined();
  });
});
