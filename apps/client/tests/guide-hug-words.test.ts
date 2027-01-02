import { describe, expect, it } from 'vitest';
import { FIT_SLACK, hugWidth, lineCount, overhang } from '../src/ui/guide/hug-words';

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

describe('no line of the guide ends past its card (#397 follow-up, on an iPhone)', () => {
  it('measures how far the longest line ends past the inner edge', () => {
    // Inner edge at 366 - 12 = 354.
    expect(overhang(CARD, PAD, [{ right: 300, width: 200 }])).toBe(-54);
    expect(
      overhang(CARD, PAD, [
        { right: 300, width: 200 },
        { right: 361, width: 90 },
      ]),
    ).toBe(7);
  });

  it('fits while nothing is laid out', () => {
    expect(overhang(CARD, PAD, [])).toBe(0);
    expect(overhang(CARD, PAD, [{ right: 900, width: 0 }])).toBe(0);
  });

  it('a card narrowed for longer lines than the new words have would leave the last word out', () => {
    // "Go to the backpack to search it" narrowed the card; "Search the backpack: press Search"
    // laid out in that width without re-wrapping ends 9 px past it.
    const narrowed = { width: 250, right: 274 };
    expect(
      overhang(narrowed, PAD, [
        { right: 240, width: 200 },
        { right: 271, width: 180 },
      ]),
    ).toBe(9);
  });
});
