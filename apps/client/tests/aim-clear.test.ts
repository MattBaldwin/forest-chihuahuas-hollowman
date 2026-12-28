import { describe, expect, it } from 'vitest';
import { AIM_CARD_GAP, foeMarkDrawn, onACard, reticleDrawn } from '../src/ui/aim/aim-clear';

// The frames the review named, in CSS px of a 390 × 844 phone.
const health = { left: 16, top: 16, right: 140, bottom: 46 };
const downedRow = { left: 16, top: 98, right: 244, bottom: 124 };
const at = (x: number, y: number, r = 7) => ({
  left: x - r,
  top: y - r,
  right: x + r,
  bottom: y + r,
});

describe('aim marks keep off the HUD cards (#393)', () => {
  it('the ring on the health card is not drawn (still 15)', () => {
    expect(reticleDrawn(at(131, 14), [health, downedRow], false)).toBe(false);
  });

  it('the ring touching the downed row is not drawn (still 10 upright)', () => {
    expect(reticleDrawn(at(130, 92), [health, downedRow], false)).toBe(false);
  });

  it('the ring in the open is drawn', () => {
    expect(reticleDrawn(at(195, 280), [health, downedRow], false)).toBe(true);
  });

  it('the ring is not drawn while the diamond marks a foe', () => {
    expect(reticleDrawn(at(195, 280), [health, downedRow], true)).toBe(false);
  });

  it('the diamond touching the downed row is not drawn (still 15); in the open it is', () => {
    expect(foeMarkDrawn(at(113, 132, 9), [downedRow])).toBe(false);
    expect(foeMarkDrawn(at(113, 200, 9), [downedRow])).toBe(true);
  });

  it('touching counts: within the gap is on the card, just past it is not', () => {
    const card = { left: 0, top: 0, right: 100, bottom: 50 };
    expect(onACard({ left: 0, top: 50 + AIM_CARD_GAP - 1, right: 10, bottom: 70 }, [card])).toBe(
      true,
    );
    expect(onACard({ left: 0, top: 50 + AIM_CARD_GAP + 1, right: 10, bottom: 70 }, [card])).toBe(
      false,
    );
  });
});
