import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOTTOM_EDGE_CLEAR, slideAlongEdge } from '../src/comms/ping-markers';
import { COUNTER_HEIGHT, COUNTER_LIFT, COUNTER_Z } from '../src/engine/perf/perf-overlay';

/**
 * #393 review, (b): the preview's frame counter at the bottom centre must not change where the
 * game's markers go. A target behind the player keeps its bottom-edge marker with the counter on,
 * upright on the iPhone 13 and on the smallest phone we support, with and without a home bar.
 */
describe('the bottom counter and a marker on the bottom edge', () => {
  const EDGE = 44;
  const HALF = 19 + 8;
  const phones = [
    { name: 'iPhone 13', width: 390, height: 844 },
    { name: 'smallest (iPhone SE)', width: 375, height: 667 },
  ];
  for (const phone of phones)
    for (const homeBar of [0, 34])
      it(`${phone.name} upright, home bar ${homeBar}px: every spot on the bottom edge stays`, () => {
        const { width, height } = phone;
        const edge = {
          left: EDGE,
          top: EDGE,
          right: width - EDGE,
          bottom: height - homeBar - EDGE,
        };
        // The counter as drawn: its widest line ("60 fps MEDIUM · scale 1.00") is under 200 px.
        const counter = {
          left: width / 2 - 100,
          right: width / 2 + 100,
          bottom: height - homeBar - COUNTER_LIFT,
          top: height - homeBar - COUNTER_LIFT - COUNTER_HEIGHT,
        };
        // Above the home bar, and readable.
        expect(counter.bottom).toBeLessThanOrEqual(height - homeBar);
        expect(COUNTER_HEIGHT).toBeGreaterThanOrEqual(13);
        for (let x = edge.left; x <= edge.right; x += 2) {
          const spot = slideAlongEdge(x, edge.bottom, HALF, edge, [counter]);
          expect(spot, `x ${x}`).toEqual({ x, y: edge.bottom });
        }
      });

  it('the counter is lower than a bottom-edge marker reaches', () => {
    expect(COUNTER_LIFT + COUNTER_HEIGHT).toBeLessThan(BOTTOM_EDGE_CLEAR);
  });

  it('a bottom marker’s arrow is drawn over the counter: the counter is under the markers', () => {
    const css = readFileSync(
      new URL('../src/comms/ping-markers.module.css', import.meta.url),
      'utf8',
    );
    const layer = /\.layer\s*\{[^}]*z-index:\s*(\d+)/.exec(css);
    expect(layer, 'the markers’ layer has a z-index').not.toBeNull();
    expect(COUNTER_Z).toBeLessThan(Number(layer![1]));
    expect(COUNTER_Z).toBeGreaterThan(0);
  });
});
