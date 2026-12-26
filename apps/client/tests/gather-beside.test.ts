import { describe, expect, it } from 'vitest';
import {
  GATHER_BESIDE_MIN,
  GatherBeside,
  placeButtons,
  SLOT_SWAP_LOCKOUT_MS,
  TOUCH_LAYOUTS,
  wantsGatherBeside,
  type Orientation,
  type Viewport,
} from '../src/input/touch/touch-layout';

/*
 * #296 round 7: armed, Gather stands next to Attack, 56 pt or more, in the space Block uses in a
 * fight. With an enemy near and an item too, Block keeps its place and Gather goes to its own.
 */

const PHONES: Record<Orientation, Viewport[]> = {
  PORTRAIT: [
    { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } },
    { width: 375, height: 667, safe: { top: 20, right: 0, bottom: 0, left: 0 } },
  ],
  LANDSCAPE: [
    { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
    { width: 667, height: 375, safe: { top: 0, right: 0, bottom: 0, left: 0 } },
  ],
};
const cases = (Object.keys(PHONES) as Orientation[]).flatMap((o) =>
  PHONES[o].flatMap((vp) => [false, true].map((mirror) => ({ o, vp, mirror }))),
);
const at = (placed: ReturnType<typeof placeButtons>, id: string) =>
  placed.find((b) => b.def.id === id)!;

describe('Gather next to Attack (#296 round 7)', () => {
  it('goes there armed with nothing hostile near, and not in a fight or unarmed', () => {
    expect(wantsGatherBeside({ armed: true, threat: false, interact: true })).toBe(true);
    // An enemy near and an item too: Block keeps its place.
    expect(wantsGatherBeside({ armed: true, threat: true, interact: true })).toBe(false);
    // Unarmed, Use has the corner.
    expect(wantsGatherBeside({ armed: false, threat: false, interact: true })).toBe(false);
  });

  it.each(cases)('$o $vp.width×$vp.height mirror=$mirror: in Block’s space, 56 pt', (c) => {
    const layout = TOUCH_LAYOUTS[c.o];
    const fight = placeButtons(layout, c.vp, c.mirror, { swapped: false });
    const calm = placeButtons(layout, c.vp, c.mirror, { swapped: false, gatherBeside: true });
    const use = at(calm, 'interact');
    const block = at(fight, 'block');
    expect([use.x, use.y]).toEqual([block.x, block.y]);
    expect(use.size).toBeGreaterThanOrEqual(GATHER_BESIDE_MIN);
    expect(use.secondary).toBe(false);
    // In a fight Use is in its own place, Block in its.
    const own = at(fight, 'interact');
    expect(Math.hypot(own.x - block.x, own.y - block.y)).toBeGreaterThan(40);
    // Nothing else moves.
    for (const b of fight) {
      if (b.def.id === 'interact' || b.def.id === 'block') continue;
      const o = at(calm, b.def.id);
      expect([o.x, o.y, o.size], b.def.id).toEqual([b.x, b.y, b.size]);
    }
  });

  it.each(cases)('$o $vp.width×$vp.height mirror=$mirror: 8 pt from every button', (c) => {
    const layout = TOUCH_LAYOUTS[c.o];
    const calm = placeButtons(layout, c.vp, c.mirror, { swapped: false, gatherBeside: true });
    const use = at(calm, 'interact');
    // Block is hidden then (no threat) and takes no press: it is left out.
    for (const b of calm) {
      if (b === use || b.def.id === 'block') continue;
      const gap = Math.hypot(b.x - use.x, b.y - use.y) - (b.size + use.size) / 2;
      expect(gap, b.def.id).toBeGreaterThanOrEqual(8);
    }
    expect(use.x - use.size / 2).toBeGreaterThanOrEqual(c.vp.safe.left + 12);
    expect(use.x + use.size / 2).toBeLessThanOrEqual(c.vp.width - c.vp.safe.right - 12);
    expect(use.y + use.size / 2).toBeLessThanOrEqual(c.vp.height - c.vp.safe.bottom - 12);
  });

  it('unarmed (Use in the corner) the option changes nothing', () => {
    const vp = PHONES.LANDSCAPE[0]!;
    const a = placeButtons(TOUCH_LAYOUTS.LANDSCAPE, vp, false, { swapped: true });
    const b = placeButtons(TOUCH_LAYOUTS.LANDSCAPE, vp, false, {
      swapped: true,
      gatherBeside: true,
    });
    expect(b).toEqual(a);
  });

  it('never moves under a finger, and ignores presses on Use and Block just after a move', () => {
    const g = new GatherBeside(true);
    // An enemy comes while a finger is on Gather: it stays.
    expect(g.update(false, true, 1000)).toBe(false);
    expect(g.on).toBe(true);
    // The finger lifts: it goes back to its own place.
    expect(g.update(false, false, 1100)).toBe(true);
    expect(g.on).toBe(false);
    expect(g.accepts('interact', 1100 + SLOT_SWAP_LOCKOUT_MS - 1)).toBe(false);
    expect(g.accepts('block', 1100 + SLOT_SWAP_LOCKOUT_MS - 1)).toBe(false);
    expect(g.accepts('attack', 1101)).toBe(true);
    expect(g.accepts('interact', 1100 + SLOT_SWAP_LOCKOUT_MS)).toBe(true);
  });
});
