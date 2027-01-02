import { describe, expect, it } from 'vitest';
import { underCards } from '../src/ui/hide-under-cards';

describe('a name tag under a card hides (playable 16: Pip and Spike through the woke card)', () => {
  it('hides the tags a card lies over, and only those', () => {
    const woke = { left: 24, top: 146, right: 366, bottom: 260 };
    const pip = { left: 330, top: 150, right: 366, bottom: 178 };
    const spike = { left: 290, top: 150, right: 326, bottom: 178 };
    const clear = { left: 300, top: 300, right: 360, bottom: 328 };
    expect(underCards([pip, spike, clear], [woke])).toEqual([true, true, false]);
  });

  it('edges that only touch do not count; no cards, nothing hides', () => {
    const card = { left: 0, top: 0, right: 100, bottom: 100 };
    expect(underCards([{ left: 100, top: 10, right: 140, bottom: 30 }], [card])).toEqual([false]);
    expect(underCards([{ left: 10, top: 10, right: 40, bottom: 30 }], [])).toEqual([false]);
  });
});
