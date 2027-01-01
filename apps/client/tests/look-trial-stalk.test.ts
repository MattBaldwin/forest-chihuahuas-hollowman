import { describe, expect, it } from 'vitest';
import { STALK } from '../src/scenes/look-trial/builder';
import { isSolid, spike } from '../src/scenes/look-trial/plants';

const LEAF = { dark: '#1d3b22', mid: '#3f7a3a', light: '#9cc25a' };

describe('look trial: a foxglove right before the lens (#412)', () => {
  it('knows its height at every corner, near model and far, and stays a solid shape', () => {
    for (const detail of [0, 1] as const) {
      const g = spike('one', 1.05, '#a85a9c', LEAF, detail);
      const card = g.getAttribute('aCard');
      for (let i = 0; i < card.count; i++) {
        expect(card.getX(i)).toBeCloseTo(1.05, 5);
        expect(card.getY(i)).toBe(STALK);
      }
      expect(isSolid(g)).toBe(true);
    }
  });
});
