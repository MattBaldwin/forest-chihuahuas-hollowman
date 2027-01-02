import { describe, expect, it } from 'vitest';
import {
  FIT_GAP,
  fitBetween,
  settleTop,
  type Box,
  underCards,
  UNDER_CARDS_CHECK_MS,
  UNDER_CARDS_UP_MS,
  underCardsFitter,
} from '../src/ui/screens/downed/fit-between';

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

  it('upright, a line across the middle (the guide) is not beside it: never off the left edge (#393)', () => {
    // The woke card under the top bar, 350 px wide; the guide line level with it, 20..370.
    const woke: Box = { left: 20, top: 179, right: 370, bottom: 305 };
    const guide: Box = { left: 20, top: 170, right: 370, bottom: 210 };
    expect(fitBetween(woke, [guide], 390)).toBeNull();
  });

  it('is always on screen, however little room the cards beside it leave', () => {
    const woke: Box = { left: 20, top: 179, right: 370, bottom: 305 };
    const right: Box = { left: 200, top: 170, right: 380, bottom: 210 };
    const spot = fitBetween(woke, [right], 390)!;
    expect(spot.left).toBeGreaterThanOrEqual(FIT_GAP);
    expect(spot.left + spot.width).toBeLessThanOrEqual(390 - FIT_GAP);
  });
});

describe('underCards: the guide card at the left, under what it would cover (#397 blind review)', () => {
  const card = { left: 24, top: 20, right: 420, bottom: 64 };
  it('stays where it is while it covers nothing', () => {
    expect(underCards(card, [{ left: 680, top: 20, right: 820, bottom: 90 }])).toBeNull();
  });
  it('steps down under the health card, keeping its left edge', () => {
    expect(underCards(card, [{ left: 40, top: 16, right: 300, bottom: 92 }])).toBe(92 + FIT_GAP);
  });
  it('and under each card or button it would then cover', () => {
    const health = { left: 40, top: 16, right: 300, bottom: 92 };
    const chip = { left: 40, top: 96, right: 200, bottom: 130 };
    expect(underCards(card, [health, chip])).toBe(130 + FIT_GAP);
  });
});

describe('fitBetween: even gaps beside a card that nearly touches (#397 blind review)', () => {
  it('centres the teammate row between the health card and the clock (10 sideways)', () => {
    const row = { left: 212, top: 20, right: 632, bottom: 64 };
    const health = { left: 25, top: 24, right: 211, bottom: 66 };
    const clock = { left: 677, top: 24, right: 820, bottom: 86 };
    const spot = fitBetween(row, [health, clock], 844)!;
    expect(spot).not.toBeNull();
    const leftGap = spot.left - health.right;
    const rightGap = clock.left - (spot.left + spot.width);
    expect(leftGap).toBeGreaterThanOrEqual(FIT_GAP);
    expect(Math.abs(leftGap - rightGap)).toBeLessThan(1);
  });
});

describe('settleTop: down at once, up only once the spot stays free (#397, guide × chat line)', () => {
  it('steps down at once, waits before going up, and restarts the wait if the spot changes', () => {
    let s = settleTop({ top: null, up: null }, 148, 148, 0);
    expect(s.top).toBe(148);
    // The chat line comes in under it: down at once.
    s = settleTop(s, 148, 257, 100);
    expect(s.top).toBe(257);
    // The XP card sleeps: the spot above is free, but it waits.
    s = settleTop(s, 148, 148, 200);
    expect(s.top).toBe(257);
    s = settleTop(s, 148, 148, 200 + UNDER_CARDS_UP_MS - 1);
    expect(s.top).toBe(257);
    // The chat line moves up into part of it: a different spot, the wait starts again.
    s = settleTop(s, 148, 197, 700);
    expect(s.top).toBe(257);
    s = settleTop(s, 148, 197, 700 + UNDER_CARDS_UP_MS);
    expect(s.top).toBe(197);
    // The chat line fades: free again, and after the wait, back to its own place.
    s = settleTop(s, 148, 148, 1400);
    expect(s.top).toBe(197);
    s = settleTop(s, 148, 148, 1400 + UNDER_CARDS_UP_MS);
    expect(s.top).toBe(148);
  });
});

describe('a new guide step is fitted too (#397 and playable 13, the supervisor)', () => {
  // Sideways 844 x 390: the health card at the top left, the guide card's own place on it.
  const health: Box = { left: 47, top: 16, right: 260, bottom: 92 };
  const fake = (top: number) => {
    const style = {
      top: '',
      removeProperty(n: string) {
        if (n === 'top') style.top = '';
      },
    };
    return {
      style,
      getBoundingClientRect: () => {
        const t = style.top ? Number.parseFloat(style.top) : top;
        return { left: 47, top: t, right: 420, bottom: t + 40 };
      },
    };
  };

  it('the card that replaces the first (keyed by its step) steps under the health card', () => {
    let el = fake(16);
    const fit = underCardsFitter(
      () => el,
      () => [health],
      () => 0,
    );
    fit();
    expect(el.getBoundingClientRect().top).toBe(health.bottom + FIT_GAP);
    // "Fire out, embers still warm…": a new element at its own place, over the health card.
    el = fake(16);
    fit();
    expect(el.getBoundingClientRect().top).toBe(health.bottom + FIT_GAP);
  });
});

describe('no two cards overlap, in any combination (playable 13, the supervisor)', () => {
  // Sideways phones, the cards' column at the top left and the top row: the health card full
  // (stamina filling) or hurt (a taller card), the downed teammate's card, the XP card, chat.
  const PHONES = [
    { name: '844x390', width: 844, height: 390 },
    { name: '667x375', width: 667, height: 375 },
  ] as const;
  const overlap = (a: Box, b: Box) =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const fake = (left: number, width: number, top: number) => {
    const style = {
      top: '',
      removeProperty(n: string) {
        if (n === 'top') style.top = '';
      },
    };
    return {
      style,
      getBoundingClientRect: () => {
        const t = style.top ? Number.parseFloat(style.top) : top;
        return { left, top: t, right: left + width, bottom: t + 40 };
      },
    };
  };

  for (const p of PHONES) {
    const cards: Record<string, Box> = {
      healthFull: { left: 24, top: 24, right: 212, bottom: 66 },
      healthHurt: { left: 24, top: 24, right: 212, bottom: 87 },
      teammate: { left: 235, top: 24, right: p.width - 190, bottom: 66 },
      xp: { left: 24, top: 96, right: 200, bottom: 128 },
      chat: { left: 24, top: 140, right: 300, bottom: 176 },
    };
    const names = Object.keys(cards).filter((n) => n !== 'healthHurt');
    it(`${p.name}: the guide card, fitted, lies on none of them, whichever are shown, as they come and go`, () => {
      const wrong: string[] = [];
      for (let mask = 0; mask < 1 << names.length; mask++)
        for (const hurt of [false, true]) {
          const shown = names
            .filter((_, k) => mask & (1 << k))
            .map((n) => (n === 'healthFull' && hurt ? 'healthHurt' : n));
          // A new step (a new element) at its own place, then a card shown again: refit each time.
          const el = fake(24, Math.min(374, p.width - 48), 24);
          let now = 0;
          let on: string[] = shown.filter((n) => !n.startsWith('health'));
          const fit = underCardsFitter(
            () => el,
            () => on.map((n) => cards[n]!),
            () => now,
          );
          fit();
          on = shown;
          now += UNDER_CARDS_CHECK_MS;
          fit();
          const g = el.getBoundingClientRect();
          for (const n of on) if (overlap(g, cards[n]!)) wrong.push(`${shown.join('+')}: on ${n}`);
          // And the other cards among themselves.
          for (const a of on)
            for (const b of on)
              if (a < b && overlap(cards[a]!, cards[b]!)) wrong.push(`${a} on ${b}`);
        }
      expect([...new Set(wrong)]).toEqual([]);
    });
  }
});
