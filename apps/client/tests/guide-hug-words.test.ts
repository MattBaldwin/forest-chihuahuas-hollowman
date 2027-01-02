import { describe, expect, it } from 'vitest';
import { FIT_SLACK, hugWidth, lineCount } from '../src/ui/guide/hug-words';

/*
 * #397 blind review, rule 6: the one-line upright guide card had 36 image px of side space on the
 * left and 72-76 on the right. Its width is measured from the card's inner right edge to the end
 * of its longest line, so one line and two lines both end at their words.
 */
const CARD = { width: 342, right: 366 };
const PAD = 12;

describe('the guide card ends at its words (#397 blind review, rule 6)', () => {
  it('one line: narrowed to it (the text box being only as wide as the words did not)', () => {
    // "Gather 3 wood from deadfall": one line ending at 222.5.
    const w = hugWidth(CARD, PAD, [{ right: 222.5, width: 168 }]);
    expect(w).toBe(Math.ceil(342 - (366 - 12 - 222.5) + FIT_SLACK));
    // Then its right padding is the padding alone.
    expect(CARD.right - (CARD.width - w!) - PAD - 222.5).toBeLessThanOrEqual(FIT_SLACK + 1);
  });
  it('two lines: to the longer one', () => {
    const w = hugWidth(CARD, PAD, [
      { right: 300, width: 250 },
      { right: 260, width: 210 },
    ]);
    expect(w).toBe(Math.ceil(342 - (366 - 12 - 300) + FIT_SLACK));
  });
  it('already fitting, or nothing laid out: left as it is', () => {
    expect(hugWidth(CARD, PAD, [{ right: 353.5, width: 300 }])).toBeNull();
    expect(hugWidth(CARD, PAD, [])).toBeNull();
    expect(hugWidth({ width: 0, right: 0 }, PAD, [{ right: 10, width: 10 }])).toBeNull();
  });
});

describe('lineCount', () => {
  it('counts the lines the rects lie on (one rect per inline piece, same top on one line)', () => {
    expect(lineCount([])).toBe(0);
    expect(
      lineCount([
        { top: 10, width: 40 },
        { top: 10.5, width: 20 },
      ]),
    ).toBe(1);
    expect(
      lineCount([
        { top: 10, width: 40 },
        { top: 28, width: 30 },
        { top: 28, width: 0 },
      ]),
    ).toBe(2);
  });
});
