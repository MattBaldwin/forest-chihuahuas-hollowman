import { describe, expect, it } from 'vitest';
import { FIT_GAP, fitBetween, type Box } from '../src/ui/screens/downed/fit-between';

describe('"You\'re down" keeps clear of the cards beside it (#296 round 9)', () => {
  // Safari's iPhone 13 sideways, 750 x 342: the card centred at 420 wide reached the clock.
  const card: Box = { left: 165, top: 72, right: 585.2, bottom: 164 };
  const health: Box = { left: 24, top: 24, right: 212, bottom: 66 };
  const clock: Box = { left: 584.8, top: 24, right: 726, bottom: 86 };
  const buttons: Box = { left: 584.8, top: 94, right: 726, bottom: 138 };

  it('as it is when nothing beside it is in the way', () => {
    expect(
      fitBetween(card, [health, { ...clock, left: 600 }, { ...buttons, left: 600 }], 750),
    ).toBeNull();
  });

  it('narrows and centres between the cards level with it, a gap kept', () => {
    const spot = fitBetween(card, [health, clock, buttons], 750)!;
    expect(spot.left + spot.width).toBeLessThanOrEqual(clock.left - FIT_GAP);
    // The health card ends above it, so the room runs to the screen's left edge.
    expect(spot.left).toBeGreaterThanOrEqual(0);
    // Its own width fits in that room, so it keeps it.
    expect(spot.width).toBeCloseTo(420.2);
  });

  it('keeps its own width when the room is wider', () => {
    const narrow: Box = { ...card, left: 300, right: 600 };
    const spot = fitBetween(narrow, [clock], 750)!;
    expect(spot.width).toBeCloseTo(300);
    expect(spot.left + spot.width).toBeLessThanOrEqual(clock.left - FIT_GAP);
  });

  it('between cards on both sides', () => {
    const left: Box = { left: 0, top: 80, right: 150, bottom: 120 };
    const spot = fitBetween(card, [left, clock, buttons], 750)!;
    expect(spot.left).toBeGreaterThanOrEqual(150 + FIT_GAP);
    expect(spot.left + spot.width).toBeLessThanOrEqual(clock.left - FIT_GAP);
  });
});
