import { describe, expect, it } from 'vitest';
import {
  movedOnSwap,
  nameBesideUseWidth,
  placeButtons,
  stickHome,
  TOUCH_LAYOUTS,
  USE_NAME_GAP,
  USE_NAME_MAX,
  USE_NAME_RING_GAP,
  type Orientation,
  type Viewport,
} from '../src/input/touch/touch-layout';

/*
 * #296 round 6 review: Jump and the light have one place each in every state, armed or not,
 * upright and sideways, either hand; nothing but Use and Attack trades places. And the name
 * beside Use is given only the room left clear of the stick's ring.
 */

const PHONES: Record<Orientation, Viewport[]> = {
  PORTRAIT: [
    { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } },
    { width: 375, height: 667, safe: { top: 20, right: 0, bottom: 0, left: 0 } },
    { width: 430, height: 932, safe: { top: 59, right: 0, bottom: 34, left: 0 } },
  ],
  LANDSCAPE: [
    { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
    { width: 667, height: 375, safe: { top: 0, right: 0, bottom: 0, left: 0 } },
    { width: 932, height: 430, safe: { top: 0, right: 59, bottom: 21, left: 59 } },
  ],
};
const cases = (Object.keys(PHONES) as Orientation[]).flatMap((o) =>
  PHONES[o].flatMap((vp) => [false, true].map((mirror) => ({ o, vp, mirror }))),
);

describe('fixed places (#296 round 6)', () => {
  it.each(cases)('$o $vp.width×$vp.height mirror=$mirror: Jump and the light never move', (c) => {
    const layout = TOUCH_LAYOUTS[c.o];
    const at = (swapped: boolean, id: string) =>
      placeButtons(layout, c.vp, c.mirror, { swapped }).find((b) => b.def.id === id)!;
    for (const id of ['jump', 'flashlight']) {
      const armed = at(false, id);
      const unarmed = at(true, id);
      expect([unarmed.x, unarmed.y, unarmed.size]).toEqual([armed.x, armed.y, armed.size]);
    }
    // Only the shared pair trades places.
    expect(movedOnSwap(layout, c.vp, c.mirror).sort()).toEqual(['attack', 'interact']);
  });

  it.each(cases)('$o $vp.width×$vp.height mirror=$mirror: no button lands near Jump', (c) => {
    // Whatever shows, armed or not, nothing else sits within a button's width of Jump's place.
    const layout = TOUCH_LAYOUTS[c.o];
    for (const swapped of [false, true]) {
      const placed = placeButtons(layout, c.vp, c.mirror, { swapped });
      const jump = placed.find((b) => b.def.id === 'jump')!;
      for (const b of placed) {
        if (b === jump) continue;
        const d = Math.hypot(b.x - jump.x, b.y - jump.y) - b.size / 2 - jump.size / 2;
        expect(d, `${b.def.id} from Jump`).toBeGreaterThanOrEqual(8);
      }
    }
  });
});

describe('the name beside Use (#296 round 6)', () => {
  it.each(cases)('$o $vp.width×$vp.height mirror=$mirror: room only clear of the ring', (c) => {
    const layout = TOUCH_LAYOUTS[c.o];
    for (const swapped of [false, true]) {
      const use = placeButtons(layout, c.vp, c.mirror, { swapped }).find(
        (b) => b.def.id === 'interact',
      )!;
      const w = nameBesideUseWidth(layout, c.vp, c.mirror, use, 1, c.o);
      expect(w).toBeLessThanOrEqual(USE_NAME_MAX);
      if (c.o === 'LANDSCAPE') continue;
      // Upright the name's far edge stops a gap short of the ring.
      const home = stickHome(layout, c.vp, c.mirror);
      const far = c.mirror
        ? use.x + use.size / 2 + USE_NAME_GAP + w
        : use.x - use.size / 2 - USE_NAME_GAP - w;
      const ringEdge = c.mirror ? home.x - layout.stickRadius : home.x + layout.stickRadius;
      expect(c.mirror ? ringEdge - far : far - ringEdge).toBeGreaterThanOrEqual(USE_NAME_RING_GAP);
      // And it is wide enough for two lines of a long name (about 14 characters each).
      if (swapped) expect(w).toBeGreaterThanOrEqual(100);
    }
  });
});
