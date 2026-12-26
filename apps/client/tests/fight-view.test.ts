import { describe, expect, it } from 'vitest';
import { FIGHT_FAR, FIGHT_NEAR, FightView, Trading } from '../src/camera/fight-view';

const DT = 1 / 60;

describe('the fighting view (#310)', () => {
  it('comes as an enemy comes near, before any blow, and does not flicker at the edge', () => {
    const v = new FightView();
    v.update(FIGHT_NEAR + 0.1, false, false, false, DT);
    expect(v.fighting).toBe(false);
    v.update(FIGHT_NEAR - 0.1, false, false, false, DT);
    expect(v.fighting).toBe(true);
    v.update(FIGHT_NEAR + 0.1, false, false, false, DT);
    expect(v.fighting).toBe(true);
    v.update(FIGHT_FAR + 0.1, false, false, false, DT);
    expect(v.fighting).toBe(false);
  });

  it('never sets off inside a wind-up, at any frame rate', () => {
    for (const fps of [30, 60, 120]) {
      const v = new FightView();
      let went = Infinity;
      for (let i = 0; i < fps && went === Infinity; i++) {
        v.update(1.5, true, true, false, 1 / fps);
        if (v.fighting) went = (i + 1) / fps;
      }
      // The first blow is drawn landing at most 0.27 s after the tap.
      expect(went).toBeGreaterThan(0.27);
      expect(went).toBeLessThan(0.4);
    }
  });

  it('keeps the view it has through a swing', () => {
    const v = new FightView();
    v.update(3, false, false, false, DT);
    v.update(3, true, true, false, DT);
    expect(v.fighting).toBe(true);
  });

  it('comes back in from a dodge once the next blow has landed, not under it', () => {
    const v = new FightView();
    v.update(2, true, false, true, DT);
    expect(v.dodged).toBe(true);
    v.update(2, true, true, false, DT);
    expect(v.dodged).toBe(true);
    for (let i = 0; i < 20; i++) v.update(2, true, true, false, DT);
    expect(v.dodged).toBe(false);
  });
});

describe('whom the player trades blows with (#310)', () => {
  const pick = (off: Record<string, number>, now: string | null, order = Object.keys(off)) => {
    const t = new Trading<string>();
    t.begin();
    for (const id of order) t.see(id, off[id]!, 3, now);
    return t.with;
  };

  it('is the nearest, whatever order they are asked in', () => {
    const off = { a: 1.1, b: 1.8, c: 2.4 };
    expect(pick(off, null)).toBe('a');
    expect(pick(off, null, ['c', 'b', 'a'])).toBe('a');
    expect(pick({ a: 3.5 }, null)).toBeNull();
  });

  it('stays the same one until another is clearly nearer', () => {
    expect(pick({ a: 1.3, b: 1.1 }, 'a')).toBe('a');
    expect(pick({ a: 1.3, b: 1.1 }, 'a', ['b', 'a'])).toBe('a');
    expect(pick({ a: 1.8, b: 1.1 }, 'a')).toBe('b');
  });
});
