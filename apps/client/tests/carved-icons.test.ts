import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { CARVED, CARVED_NAMES } from '../src/ui/icons/carved-icons';

/*
 * #336: one carved style for every button mark, from one source file. Owner: "generic iPhone
 * icons and not a custom game"; supervisor: two styles side by side is a fail by itself.
 */

const points = (d: string) =>
  [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1]!, +m[2]!]);

describe('the carved glyphs', () => {
  it('cover every touch button, Use face and top-row button', () => {
    expect([...CARVED_NAMES].sort()).toEqual(
      [
        'attack',
        'fist',
        'interact',
        'jump',
        'dodge',
        'block',
        'crouch',
        'flashlight',
        'gather',
        'search',
        'pickUp',
        'feed',
        'strip',
        'chop',
        'chat',
        'map',
        'pack',
        'stamina',
        'share',
      ].sort(),
    );
    for (const n of CARVED_NAMES) expect(CARVED[n].length, n).toBeGreaterThan(200);
  });

  it('are filled shapes only, inside the drawn box (0.5 to 23.5)', () => {
    for (const n of CARVED_NAMES) {
      // Straight facets only: no curves, arcs or strokes anywhere.
      expect(CARVED[n], n).toMatch(/^(M[^MZ]+Z)+$/);
      expect(CARVED[n], n).not.toMatch(/[ACQSTachv]/);
      for (const [x, y] of points(CARVED[n])) {
        expect(x, `${n} x`).toBeGreaterThanOrEqual(0.4);
        expect(x, `${n} x`).toBeLessThanOrEqual(23.6);
        expect(y, `${n} y`).toBeGreaterThanOrEqual(0.4);
        expect(y, `${n} y`).toBeLessThanOrEqual(23.6);
      }
    }
  });

  it('Crouch is a person crouching, not crawling: taller than wide, head on top (#296 round 10)', () => {
    const pts = points(CARVED.crouch);
    const xs = pts.map((p) => p[0]!);
    const ys = pts.map((p) => p[1]!);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    expect(h).toBeGreaterThan(w);
    // The top quarter holds only the head: a narrow cap, not a level back.
    const top = Math.min(...ys);
    const cap = pts.filter((p) => p[1]! < top + h / 4).map((p) => p[0]!);
    expect(Math.max(...cap) - Math.min(...cap)).toBeLessThan(w / 2);
  });

  it('are the same every time (a fixed hash, never Math.random)', async () => {
    const src = readFileSync(
      fileURLToPath(new URL('../src/ui/icons/carved-icons.ts', import.meta.url)),
      'utf8',
    );
    expect(src).not.toMatch(/Math\.random/);
    vi.resetModules();
    const again = await import('../src/ui/icons/carved-icons');
    expect(again.CARVED).toEqual(CARVED);
  });

  it('the touch, comms and pack buttons draw from this one source', () => {
    const read = (p: string) =>
      readFileSync(fileURLToPath(new URL(`../src/${p}`, import.meta.url)), 'utf8');
    for (const f of ['ui/touch/touch-icons.tsx', 'ui/screens/comms/comms-icons.tsx'])
      expect(read(f), f).toMatch(/CarvedIcon/);
    expect(read('ui/screens/GameHud.tsx')).toMatch(/<CarvedIcon name="pack"/);
    expect(read('ui/touch/touch-icons.tsx')).not.toMatch(/stroke/);
  });
});

describe('Attack with nothing in the main hand shows a fist (#397)', () => {
  it('a fist from the slot, the club with anything held; other glyphs unchanged', async () => {
    const { handIcon } = await import('../src/input/touch/touch-layout');
    const { CARVED, CARVED_NAMES } = await import('../src/ui/icons/carved-icons');
    expect(handIcon('attack', false)).toBe('fist');
    expect(handIcon('attack', true)).toBe('attack');
    for (const other of ['jump', 'interact', 'gather', 'dodge'] as const) {
      expect(handIcon(other, false)).toBe(other);
    }
    expect(CARVED_NAMES).toContain('fist');
    expect(CARVED.fist.length).toBeGreaterThan(100);
    expect(CARVED.fist).not.toBe(CARVED.attack);
  });
});
