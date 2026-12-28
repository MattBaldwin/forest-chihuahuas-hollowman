import { PoiPartType } from '@fch/content';
import type { Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { buildPlaceholderGeometry } from '../src/scenes/flora/prop-geometry';

/** Shapes this close (metres) hold each other up. */
const TOUCH = 0.03;

/** The shapes of a model that hang in the air: joined to nothing that reaches the ground. */
function floating(shapes: Parameters<typeof buildPlaceholderGeometry>[0]): number[] {
  const boxes = shapes.map((s) => {
    const g = buildPlaceholderGeometry([s]);
    g.computeBoundingBox();
    return (g.boundingBox as Box3).clone().expandByScalar(TOUCH);
  });
  const held = new Set(boxes.flatMap((b, i) => (b.min.y <= 0.03 ? [i] : [])));
  for (let before = -1; before !== held.size;) {
    before = held.size;
    boxes.forEach((b, i) => {
      if (!held.has(i) && [...held].some((h) => b.intersectsBox(boxes[h]!))) held.add(i);
    });
  }
  return shapes.flatMap((_, i) => (held.has(i) ? [] : [i]));
}

describe('site props (#259)', () => {
  it.each(
    gameContent()
      .all(PoiPartType)
      .map((d) => [d.id, d] as const),
  )('%s: nothing floats', (_, d) => {
    expect(floating(d.placeholder)).toEqual([]);
  });

  it('would catch a table top without legs', () => {
    expect(
      floating([{ shape: 'BOX', size: [2, 0.08, 0.8], at: [0, 0.75, 0], color: '#3b3024' }]),
    ).toEqual([0]);
  });
});
