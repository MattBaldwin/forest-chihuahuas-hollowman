import { describe, expect, it, vi } from 'vitest';
import {
  AIM_CARD_GAP,
  FOE_MARK_DROP,
  aimDotWanted,
  foeHidesRing,
  foeMarkDrawn,
  foeMarkDrop,
  onACard,
  reticleDrawn,
} from '../src/ui/aim/aim-clear';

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

  it('the diamond in the open stays on its point', () => {
    expect(foeMarkDrop(at(113, 200, 9), [downedRow])).toBe(0);
  });

  it('a foe at arm’s length under the downed row is still marked, just below the row (frame 15)', () => {
    // The re-shoot's own numbers: the point at (167, 199), the downed row down to 188.
    const row15 = { left: 24, top: 148, right: 366, bottom: 188 };
    const drop = foeMarkDrop(at(167, 199, 13), [row15]);
    expect(drop).toBe(188 + AIM_CARD_GAP - (199 - 13));
    expect(onACard(at(167, 199 + drop!, 13), [row15])).toBe(false);
  });

  it('a diamond that would have to drop off its foe is not drawn', () => {
    expect(foeMarkDrop(at(113, 100, 9), [downedRow])).toBeNull();
    expect(foeMarkDrawn(at(113, 100, 9), [downedRow])).toBe(false);
    expect(FOE_MARK_DROP).toBeLessThan(40);
  });

  it('dropping below one card onto another, it drops below that one too', () => {
    const lower = { left: 16, top: 130, right: 244, bottom: 140 };
    expect(foeMarkDrop(at(113, 120, 9), [downedRow, lower])).toBe(140 + AIM_CARD_GAP - 111);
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

describe('the aim dot keeps off the world markers (#393 review: on YOUR PACK, frame 08)', () => {
  it('reads each drawn part of a marker, and leaves out a hidden one', async () => {
    const { markerParts } = await import('../src/ui/aim/hud-cards');
    const rect = (left: number, top: number, right: number, bottom: number) => ({
      getBoundingClientRect: () => ({
        left,
        top,
        right,
        bottom,
        width: right - left,
        height: bottom - top,
      }),
    });
    const parts = [
      rect(180, 280, 218, 318),
      rect(198, 318, 200, 352),
      rect(150, 250, 250, 272),
      rect(0, 0, 0, 0),
    ];
    let asked = '';
    vi.stubGlobal('document', {
      querySelectorAll: (q: string) => {
        asked = q;
        return parts;
      },
    });
    try {
      expect(markerParts()).toHaveLength(3);
      for (const p of ['badge', 'label', 'stem']) expect(asked).toContain(`[data-part="${p}"]`);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('the dot beside the pack marker’s stem (upright, the re-shoot’s own boxes) is not drawn', () => {
    // 8px apart by their boxes, touching on screen: the stem's shadow and the dot's ring.
    const stem = { left: 182, top: 341, right: 184, bottom: 400 };
    const dot = { left: 192, top: 361, right: 198, bottom: 366 };
    expect(reticleDrawn(dot, [], false, [stem])).toBe(false);
    // Kept to the cards' gap alone it would have been drawn.
    expect(reticleDrawn(dot, [stem], false)).toBe(true);
    // Well clear of the marker, it is drawn.
    expect(reticleDrawn(at(240, 361, 3), [], false, [stem])).toBe(true);
  });

  it('the dot on the pack marker’s disc (sideways) is not drawn', () => {
    const disc = { left: 403, top: 160, right: 441, bottom: 198 };
    expect(reticleDrawn(at(422, 186, 3), [], false, [disc])).toBe(false);
  });
});

describe('a marked foe and the aiming ring (#397 review of the fight films)', () => {
  it('unarmed, hides the ring only while the diamond is drawn', () => {
    expect(foeHidesRing(true, true, false)).toBe(true);
    expect(foeHidesRing(true, false, false)).toBe(false);
  });

  it('with a melee weapon in hand, hides it whenever a foe is marked, drawn or not', () => {
    expect(foeHidesRing(true, true, true)).toBe(true);
    // The diamond stepped off a card (the health number): the ring stays hidden too.
    expect(foeHidesRing(true, false, true)).toBe(true);
  });

  it('with no foe in reach, never', () => {
    for (const shown of [false, true])
      for (const armed of [false, true]) expect(foeHidesRing(false, shown, armed)).toBe(false);
  });

  it('draws the touch aim dot only while it shows something (#397: a double dot by a marker)', () => {
    // Empty hands, nothing to use, not aiming: nothing to show.
    expect(aimDotWanted(false, false, false)).toBe(false);
    expect(aimDotWanted(true, false, false)).toBe(true);
    expect(aimDotWanted(false, true, false)).toBe(true);
    expect(aimDotWanted(false, false, true)).toBe(true);
  });
});
