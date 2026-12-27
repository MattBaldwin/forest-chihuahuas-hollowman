import { describe, expect, it } from 'vitest';
import { slideAlongEdge } from '../src/comms/ping-markers';

/*
 * An edge marker's label (#393, the owner's play): upright, a disc on the right edge slid clear of
 * Light and Jump, but its label under it sat behind them; sideways, on the bottom edge, the label
 * under the disc was cut off. The slide now keeps the label clear too.
 */
describe('an edge marker keeps its label clear of the buttons', () => {
  const edge = { left: 44, right: 346, top: 44, bottom: 800 };
  const button = { left: 300, right: 360, top: 470, bottom: 530 };
  const label = (cx: number, cy: number) => ({
    left: cx - 60,
    right: cx + 6,
    top: cy + 25,
    bottom: cy + 47,
  });

  it('slides when only the label would cover a button', () => {
    // The disc at y 420 clears the button; its label (445..467 + ...) does not at y 440.
    const at = { x: edge.right, y: 440 };
    expect(slideAlongEdge(at.x, at.y, 26, edge, [button])).toEqual(at);
    const slid = slideAlongEdge(at.x, at.y, 26, edge, [button], label);
    const l = label(slid.x, slid.y);
    expect(l.bottom <= button.top || l.top >= button.bottom).toBe(true);
    expect(slid.x).toBe(edge.right);
  });

  it('keeps clear of markers already on the edge', () => {
    const first = { left: 320, right: 372, top: 600, bottom: 652 };
    const slid = slideAlongEdge(edge.right, 626, 26, edge, [first], label);
    expect(slid.y + 26 <= first.top || slid.y - 26 >= first.bottom).toBe(true);
  });
});
