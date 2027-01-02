import { describe, expect, it } from 'vitest';
import {
  chooseForm,
  type Box,
  type Form,
  type FormInput,
  NEAR_M,
  BESIDE_DROP_MAX,
  CLEAR_GAP,
  STEM_MAX,
  MOVED_STEM_MAX,
  DOT_RADIUS,
  UNDER_CARD_EXIT,
} from '../src/comms/marker-form';

/*
 * #397, the supervisor's simplification of the marker layer: three forms, nothing else.
 * FORM 1 (pin) over a thing in the free picture; FORM 2 (side) at the free picture's left or
 * right side, always with its label; NEAR: no disc.
 */

const PHONES = {
  upright: { width: 390, height: 844, insets: { top: 47, right: 0, bottom: 34, left: 0 } },
  sideways: { width: 844, height: 390, insets: { top: 0, right: 47, bottom: 21, left: 47 } },
};

/** Roughly the HUD of an iPhone 13: cards at the top, the stick and buttons low. */
function hud(p: (typeof PHONES)[keyof typeof PHONES]): { cards: Box[]; controls: Box[] } {
  const l = p.insets.left;
  const r = p.width - p.insets.right;
  const t = p.insets.top;
  const b = p.height - p.insets.bottom;
  return {
    cards: [
      { left: l + 16, top: t + 16, right: l + 180, bottom: t + 76 },
      { left: r - 160, top: t + 16, right: r - 16, bottom: t + 76 },
      { left: r - 140, top: t + 84, right: r - 16, bottom: t + 126 },
    ],
    controls: [
      { left: l + 20, top: b - 190, right: l + 160, bottom: b - 50 },
      { left: r - 90, top: b - 110, right: r - 14, bottom: b - 34 },
      { left: r - 70, top: b - 190, right: r - 20, bottom: b - 140 },
      { left: r - 70, top: b - 270, right: r - 20, bottom: b - 220 },
    ],
  };
}

function input(
  p: (typeof PHONES)[keyof typeof PHONES],
  at: { x: number; y: number },
  over: Partial<FormInput> = {},
): FormInput {
  const { cards, controls } = hud(p);
  return {
    width: p.width,
    height: p.height,
    insets: p.insets,
    metres: 20,
    behind: false,
    top: { x: at.x, y: at.y - 30 },
    foot: at,
    disc: 19,
    label: { w: 150, h: 22 },
    controls,
    cards,
    others: [],
    ...over,
  };
}

const hit = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const discOf = (f: Exclude<Form, { kind: 'near' }>): Box => ({
  left: f.disc.x - 19,
  right: f.disc.x + 19,
  top: f.disc.y - 19,
  bottom: f.disc.y + 19,
});

describe('the three forms (#397)', () => {
  for (const [name, p] of Object.entries(PHONES)) {
    const mid = { x: p.width / 2, y: p.height / 2 + 20 };

    it(`${name}: a thing in the free picture: disc above with a short stem, label above it`, () => {
      const f = chooseForm(input(p, mid));
      expect(f.kind).toBe('pin');
      if (f.kind !== 'pin') return;
      expect(f.spot).toBe('above');
      expect(f.disc.x).toBe(mid.x);
      expect(f.label.bottom).toBeLessThanOrEqual(f.disc.y - 19);
      // The dot just above the thing's top, never on it.
      expect(f.dot.y).toBeLessThan(mid.y - 30);
      expect(f.disc.y + 19 - f.dot.y).toBeLessThanOrEqual(0);
      expect(f.dot.y - (f.disc.y + 19)).toBeLessThanOrEqual(STEM_MAX);
    });

    it(`${name}: the spot above taken: beside or below, never a stem over ${STEM_MAX} px`, () => {
      const i = input(p, mid);
      const block = { left: mid.x - 120, right: mid.x + 120, top: 0, bottom: mid.y - 32 };
      const f = chooseForm({ ...i, others: [block] });
      expect(f.kind).toBe('pin');
      if (f.kind !== 'pin') return;
      expect(f.spot).not.toBe('above');
      const stem = Math.hypot(f.disc.x - f.dot.x, f.disc.y - f.dot.y) - 19;
      expect(stem).toBeLessThanOrEqual(STEM_MAX + 0.5);
      expect(hit(discOf(f), block)).toBe(false);
      expect(hit(f.label, block)).toBe(false);
    });

    it(`${name}: behind the camera: at the left or right side, label always, arrow outward`, () => {
      for (const x of [p.width * 0.1, p.width * 0.5, p.width * 0.9]) {
        const f = chooseForm(input(p, { x, y: p.height * 0.6 }, { behind: true }));
        expect(f.kind).toBe('side');
        if (f.kind !== 'side') continue;
        const cos = Math.cos(f.angle);
        expect(f.edge === 'right' ? cos : -cos).toBeGreaterThan(0.45);
        const { cards, controls } = hud(p);
        for (const b of [...cards, ...controls]) {
          expect(hit(discOf(f), b)).toBe(false);
          expect(hit(f.label, b)).toBe(false);
        }
      }
    });

    it(`${name}: wholly under a card or a control: the side form, never on or under a card (#397 D)`, () => {
      const { cards, controls } = hud(p);
      for (const b of [...cards, ...controls]) {
        const at = { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
        const f = chooseForm(input(p, at, { top: at }));
        expect(f.kind).toBe('side');
        if (f.kind === 'near') continue;
        for (const c of [...cards, ...controls]) {
          expect(hit(discOf(f), c)).toBe(false);
          expect(hit(f.label, c)).toBe(false);
        }
        expect(Math.abs(f.disc.x - p.width / 2)).toBeGreaterThan(p.width * 0.05);
      }
    });

    it(`${name}: partly under a control, in view: the disc moved off, its stem ending on the part that shows (#397 D)`, () => {
      const { cards, controls } = hud(p);
      let pins = 0;
      for (const b of controls) {
        // The foot under the control, the top 40 px above its upper edge, in the picture.
        const foot = { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
        const top = { x: foot.x, y: b.top - 40 };
        const f = chooseForm(input(p, foot, { top }));
        expect(f.kind).not.toBe('near');
        if (f.kind !== 'pin') continue;
        pins++;
        for (const c of [...cards, ...controls]) {
          expect(hit(discOf(f), c)).toBe(false);
          expect(hit(f.label, c)).toBe(false);
          const inside =
            f.dot.x > c.left && f.dot.x < c.right && f.dot.y > c.top && f.dot.y < c.bottom;
          expect(inside).toBe(false);
        }
        // On the thing (its top, side or foot), never past it.
        expect(Math.abs(f.dot.x - top.x)).toBeLessThan(2);
        expect(f.dot.y).toBeGreaterThanOrEqual(top.y - 10);
        expect(f.dot.y).toBeLessThanOrEqual(foot.y + 10);
        expect(Math.hypot(f.disc.x - f.dot.x, f.disc.y - f.dot.y) - 19).toBeLessThanOrEqual(
          MOVED_STEM_MAX + 1,
        );
      }
      expect(pins).toBeGreaterThan(0);
    });

    it(`${name}: a thing in view beside the buttons gets the in-view marker, not an outward arrow (#397 D, 20 sideways)`, () => {
      const { controls } = hud(p);
      // Just left of the lowest right-hand button, in the picture.
      const b = controls[1]!;
      const at = { x: b.left - 12, y: (b.top + b.bottom) / 2 };
      const f = chooseForm(input(p, at));
      expect(f.kind).toBe('pin');
    });

    it(`${name}: a side label is always whole on screen, with long names too`, () => {
      for (const w of [60, 150, 260])
        for (const x of [0, p.width])
          for (const y of [0, p.height * 0.3, p.height * 0.7, p.height]) {
            const f = chooseForm(
              input(p, { x: x === 0 ? -50 : p.width + 50, y }, { label: { w, h: 22 } }),
            );
            expect(f.kind).toBe('side');
            if (f.kind !== 'side') continue;
            expect(f.label.left).toBeGreaterThanOrEqual(p.insets.left + 8);
            expect(f.label.right).toBeLessThanOrEqual(p.width - p.insets.right - 8);
          }
    });

    it(`${name}: within ${NEAR_M} m in the picture: no disc; outside it: the side form without a distance`, () => {
      expect(chooseForm(input(p, mid, { metres: 2 })).kind).toBe('near');
      const out = chooseForm(input(p, mid, { metres: 2, behind: true }));
      expect(out.kind).toBe('side');
      if (out.kind === 'side') expect(out.noDistance).toBe(true);
    });

    it(`${name}: the spot above taken, the disc beside its dot and level with it, not under`, () => {
      // A card right over the thing (26: the crate under the guide card).
      const at = { x: p.width / 2 - 40, y: p.height / 2 };
      const over: Box = { left: 0, right: p.width, top: at.y - 240, bottom: at.y - 70 };
      const f = chooseForm(
        input(p, at, { cards: [...hud(p).cards, over], label: { w: 100, h: 22 } }),
      );
      expect(f.kind).toBe('pin');
      if (f.kind !== 'pin') return;
      expect(['right', 'left']).toContain(f.spot);
      expect(f.disc.y).toBe(f.dot.y);
      // A label too wide to go outward (26 upright): beside all the same, the label under it.
      const wide = chooseForm(
        input(p, at, { cards: [...hud(p).cards, over], label: { w: 150, h: 22 } }),
      );
      expect(wide.kind).toBe('pin');
      if (wide.kind === 'pin') {
        expect(['right', 'left']).toContain(wide.spot);
        expect(wide.disc.y).toBe(wide.dot.y);
      }
      // The label outward of the disc, level with it.
      const outward = f.spot === 'right' ? f.label.left >= f.disc.x : f.label.right <= f.disc.x;
      expect(outward).toBe(true);
      expect(Math.abs((f.label.top + f.label.bottom) / 2 - f.disc.y)).toBeLessThan(1);
    });

    it(`${name}: a far thing just under a card: beside, a gentle slope, never a pin hanging down`, () => {
      // 26 upright on e6db853a: the crate 101 m off, a few px tall, 14 px under the guide card.
      for (const x of [p.width * 0.3, p.width / 2, p.width * 0.7]) {
        const foot = { x, y: p.height * 0.3 };
        const top = { x, y: foot.y - 6 };
        const card: Box = { left: 0, right: p.width, top: top.y - 50, bottom: top.y - 14 };
        for (const w of [100, 150]) {
          const f = chooseForm(
            input(p, foot, { top, cards: [...hud(p).cards, card], label: { w, h: 22 } }),
          );
          expect(f.kind).toBe('pin');
          if (f.kind !== 'pin') continue;
          expect(['right', 'left']).toContain(f.spot);
          // Sideways from its dot, never straight down from it.
          const run = Math.abs(f.disc.x - f.dot.x);
          const fall = f.disc.y - f.dot.y;
          expect(run).toBeGreaterThan(0);
          expect(fall).toBeLessThanOrEqual(run * BESIDE_DROP_MAX);
          expect(f.disc.y - 19).toBeGreaterThanOrEqual(card.bottom + CLEAR_GAP);
        }
      }
    });

    it(`${name}: in the side form the label is always on the inner side, level with the disc`, () => {
      for (const y of [p.height * 0.2, p.height * 0.5, p.height * 0.8])
        for (const x of [-200, p.width + 200]) {
          const f = chooseForm(input(p, { x, y }));
          expect(f.kind).toBe('side');
          if (f.kind !== 'side') continue;
          const inner = f.edge === 'right' ? f.label.right <= f.disc.x : f.label.left >= f.disc.x;
          expect(inner).toBe(true);
          expect(Math.abs((f.label.top + f.label.bottom) / 2 - f.disc.y)).toBeLessThan(1);
        }
    });

    it(`${name}: never on what Use names or on a person standing there (the others boxes)`, () => {
      // The layer passes the Use thing's clear box and every standing body as `others`.
      for (const at of [mid, { x: p.width + 300, y: mid.y }]) {
        const first = chooseForm(input(p, at));
        if (first.kind === 'near') continue;
        const taken = discOf(first);
        const f = chooseForm(input(p, at, { others: [taken, first.label] }));
        expect(f.kind).not.toBe('near');
        if (f.kind === 'near') continue;
        for (const part of [discOf(f), f.label])
          for (const o of [taken, first.label]) expect(hit(part, o)).toBe(false);
      }
    });
  }
});

describe('the dot keeps the same gap from a card as the disc (#397 blind review of 8bf8fb88, should 7)', () => {
  it('26 sideways: a crate just left of the day card, its dot not 14 device px from the corner', () => {
    const p = PHONES.sideways;
    const day = hud(p).cards[1]!;
    // The crate's top just outside the card's keep-clear box, beside its left edge.
    for (const dy of [4, 10, 20, 40]) {
      const top = { x: day.left - CLEAR_GAP - 4, y: day.top + dy };
      // Its foot below the card, as the crate's stood under the trees.
      const f = chooseForm(input(p, { x: top.x, y: day.bottom + 40 }, { top }));
      expect(f.kind, `dy ${dy}`).not.toBe('near');
      if (f.kind !== 'pin') continue;
      const dot: Box = {
        left: f.dot.x - DOT_RADIUS - CLEAR_GAP,
        right: f.dot.x + DOT_RADIUS + CLEAR_GAP,
        top: f.dot.y - DOT_RADIUS - CLEAR_GAP,
        bottom: f.dot.y + DOT_RADIUS + CLEAR_GAP,
      };
      for (const c of hud(p).cards)
        expect(hit(dot, c), `dy ${dy}: dot ${JSON.stringify(f.dot)}`).toBe(false);
    }
  });
});

describe('a thing that close to a card counts as under it (#397 follow-up 5, the supervisor: (a))', () => {
  for (const [name, p] of Object.entries(PHONES)) {
    const day = hud(p).cards[1]!;
    const x = (day.left + day.right) / 2;
    it(`${name}: the crate 4 px under the day card: no pin, the side form points at it`, () => {
      const top = { x, y: day.bottom + 4 };
      const f = chooseForm(input(p, { x, y: top.y + 6 }, { top, metres: 94 }));
      expect(f.kind).toBe('side');
      if (f.kind === 'side') expect(f.underCard).toBe(true);
    });
    it(`${name}: well clear of the card, a pin as before, whatever it was last frame`, () => {
      const at = { x, y: day.bottom + 160 };
      for (const underCard of [false, true]) {
        const f = chooseForm(input(p, at, { metres: 94, underCard }));
        expect(f.kind, `underCard ${underCard}`).toBe('pin');
      }
    });
    it(`${name}: hysteresis: just clear comes back to a pin only if it was not under last frame`, () => {
      // Under the left card (nothing below it). A flat thing (its top at its foot), its dot just
      // CLEAR_GAP + 3 px clear of the card.
      const left = hud(p).cards[0]!;
      const x = (left.left + left.right) / 2;
      const y = left.bottom + DOT_RADIUS + CLEAR_GAP + 3;
      const at = { x, y };
      const before = chooseForm(input(p, at, { top: at, metres: 94 }));
      expect(before.kind).toBe('pin');
      const held = chooseForm(input(p, at, { top: at, metres: 94, underCard: true }));
      expect(held.kind).toBe('side');
      // Past the exit margin it comes back.
      const out = { x, y: y + UNDER_CARD_EXIT };
      expect(chooseForm(input(p, out, { top: out, metres: 94, underCard: true })).kind).toBe('pin');
    });
  }
});
