import { afterEach, describe, expect, it } from 'vitest';
import type { TagSpot } from '../src/camera/tag-place';
import { pinTagSpot, setTagSpot, tagStore } from '../src/state/tag-store';

const spot = (over: Partial<TagSpot> = {}): TagSpot => ({
  kind: 'ABOVE',
  left: 100,
  top: 200,
  width: 108,
  height: 44,
  aimX: 154,
  aimY: 258,
  pointer: 'TAIL',
  ...over,
});

afterEach(() => {
  pinTagSpot(null);
  setTagSpot(null);
});

describe('tag store (#296 round 8 review)', () => {
  it('a spot that changes only in height is drawn again', () => {
    setTagSpot(spot({ height: 250, width: 24 }));
    setTagSpot(spot({ height: 250 }));
    setTagSpot(spot());
    expect(tagStore.getState().spot?.height).toBe(44);
  });

  it('while pinned, the scene cannot move the tag; unpinned, it can', () => {
    pinTagSpot(spot({ left: 8 }));
    setTagSpot(spot({ left: 200 }));
    expect(tagStore.getState().spot?.left).toBe(8);
    pinTagSpot(null);
    setTagSpot(spot({ left: 200 }));
    expect(tagStore.getState().spot?.left).toBe(200);
  });
});
