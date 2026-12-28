import { describe, expect, it } from 'vitest';
import { tagPath, TAIL_HALF, TAIL_MAX } from '../src/camera/tag-place';
import {
  carvedRoundRect,
  carvedRoundRectKept,
  CARVE_STEP,
  PANEL_CHISEL,
  TAG_CHISEL,
} from '../src/ui/carved/carved-edge';

const pts = (d: string) =>
  [...d.matchAll(/[MLQ]\s*(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1]!, +m[2]!] as const);

describe('carved panel edges (#296 round 6)', () => {
  const cut = { seed: 3, chisel: PANEL_CHISEL };

  it('wanders off the straight edges by at most the chisel, and never past the box much', () => {
    const d = carvedRoundRect(172, 62, 12, cut);
    const p = pts(d);
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    for (const [x, y] of p) {
      expect(x).toBeGreaterThanOrEqual(-PANEL_CHISEL - 0.01);
      expect(x).toBeLessThanOrEqual(172 + PANEL_CHISEL + 0.01);
      expect(y).toBeGreaterThanOrEqual(-PANEL_CHISEL - 0.01);
      expect(y).toBeLessThanOrEqual(62 + PANEL_CHISEL + 0.01);
    }
    // The top edge really is cut: its points are not all on y = 0.
    const top = p.filter(([x, y]) => x > 14 && x < 158 && Math.abs(y) < 1);
    expect(top.length).toBeGreaterThanOrEqual(Math.floor(144 / CARVE_STEP) - 2);
    expect(top.some(([, y]) => Math.abs(y) > 0.1)).toBe(true);
  });

  it('is the same every time, and different per card', () => {
    expect(carvedRoundRect(120, 40, 10, cut)).toBe(carvedRoundRect(120, 40, 10, cut));
    expect(carvedRoundRect(120, 40, 10, cut)).not.toBe(
      carvedRoundRect(120, 40, 10, { ...cut, seed: 4 }),
    );
  });

  it('cuts the item tag at half the wander, and keeps its larger tail exact', () => {
    const spot = {
      kind: 'ABOVE' as const,
      left: 100,
      top: 100,
      width: 120,
      height: 30,
      aimX: 160,
      aimY: 150,
      pointer: 'TAIL' as const,
    };
    const plain = pts(tagPath(spot));
    const carved = pts(tagPath(spot, 6, { seed: 20, chisel: TAG_CHISEL }));
    expect(carved.length).toBeGreaterThan(plain.length);
    // The tip and the tail's roots are where they are without the carving.
    const tip = (p: readonly (readonly [number, number])[]) =>
      p.reduce((a, b) => (b[1] > a[1] ? b : a));
    expect(tip(carved)).toEqual(tip(plain));
    expect(tip(carved)[1]).toBeLessThanOrEqual(130 + TAIL_MAX);
    const roots = carved.filter(([, y]) => y === 130).map(([x]) => x);
    expect(roots).toContain(160 + TAIL_HALF);
    expect(roots).toContain(160 - TAIL_HALF);
    for (const [, y] of carved.filter(([x]) => x > 112 && x < 208)) {
      if (y < 115) expect(Math.abs(y - 100)).toBeLessThanOrEqual(TAG_CHISEL + 0.06);
    }
  });

  it('keeps each outline it carved: the same outline, not carved again (#412)', () => {
    const cuts = [
      { seed: 3, chisel: PANEL_CHISEL },
      { seed: 4, chisel: PANEL_CHISEL },
      { seed: 3, chisel: TAG_CHISEL },
      { seed: 3, chisel: PANEL_CHISEL, step: 9 },
    ];
    for (const [w, h, r] of [
      [120, 40, 8],
      [121, 40, 8],
      [120, 40, 7.5],
    ] as const)
      for (const cut of cuts) {
        const first = carvedRoundRectKept(w, h, r, cut);
        expect(first).toBe(carvedRoundRect(w, h, r, cut));
        expect(carvedRoundRectKept(w, h, r, { ...cut })).toBe(first);
      }
    // Every size a card took while it grew: kept within bounds, each still right.
    for (let w = 0; w < 600; w++)
      expect(carvedRoundRectKept(w, 30, 6, cuts[0]!)).toBe(carvedRoundRect(w, 30, 6, cuts[0]!));
  });
});
