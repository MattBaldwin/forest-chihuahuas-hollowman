import { describe, expect, it } from 'vitest';
import { createTagHold, holdTag, nameOnUseWithRing, TAG_HOLD_MS } from '../src/camera/tag-hold';
import type { TagSpot } from '../src/camera/tag-place';

/*
 * #296 round 4 review: walking past a pile, the name flickered between the tag and the Use
 * button frame by frame. The tag still hides at once (it never covers anything); it returns
 * only once a spot has held, and the name moves onto Use only once the tag has been gone a while.
 */

const SPOT: TagSpot = {
  kind: 'ABOVE',
  left: 100,
  top: 100,
  width: 90,
  height: 28,
  aimX: 145,
  aimY: 140,
  pointer: 'TAIL',
};

describe('the tag and the name on Use, held steady', () => {
  it('a new target shows its tag at once, or with no room its name on Use at once', () => {
    expect(holdTag(createTagHold(), SPOT, true, 0)).toEqual({ spot: SPOT, nameOnUse: false });
    expect(holdTag(createTagHold(), null, true, 0)).toEqual({ spot: null, nameOnUse: true });
  });

  it('walking past: a spot that comes and goes every frame neither flickers the tag nor Use', () => {
    const h = createTagHold();
    holdTag(h, SPOT, true, 0);
    const shown: string[] = [];
    // 60 fps, the clear spot there on two frames in three for a second.
    for (let f = 1; f <= 60; f++) {
      const r = holdTag(h, f % 3 === 0 ? null : SPOT, false, f * 16.7);
      shown.push(r.spot ? 'TAG' : r.nameOnUse ? 'USE' : '-');
    }
    // The tag goes at the first gap and stays gone; the name is on Use from that frame and stays
    // (#296 round 5 review: never a moment with the name nowhere).
    const changes = shown.filter((s, i) => i > 0 && s !== shown[i - 1]).length;
    expect(shown[0]).toBe('TAG');
    expect(shown.slice(2)).not.toContain('TAG');
    expect(shown).not.toContain('-');
    expect(changes).toBeLessThanOrEqual(1);
    expect(shown.at(-1)).toBe('USE');
  });

  it('comes back once a clear spot has held, and Use lets go of the name then', () => {
    const h = createTagHold();
    holdTag(h, SPOT, true, 0);
    // The name is on Use the moment the tag goes (no gap), and stays.
    expect(holdTag(h, null, false, 100)).toEqual({ spot: null, nameOnUse: true });
    expect(holdTag(h, null, false, 100 + TAG_HOLD_MS)).toEqual({ spot: null, nameOnUse: true });
    expect(holdTag(h, SPOT, false, 500).spot).toBeNull();
    expect(holdTag(h, SPOT, false, 500 + TAG_HOLD_MS - 1)).toEqual({ spot: null, nameOnUse: true });
    expect(holdTag(h, SPOT, false, 500 + TAG_HOLD_MS)).toEqual({ spot: SPOT, nameOnUse: false });
  });

  it('never shows the tag where there is no spot', () => {
    const h = createTagHold();
    holdTag(h, SPOT, true, 0);
    for (let t = 0; t < 2000; t += 16) expect(holdTag(h, null, false, t).spot).toBeNull();
  });
});

describe('the name on Use only with the ring on the thing (#397 blind review)', () => {
  it('names the thing beside Use while its ring is drawn, and not without it', () => {
    const h = createTagHold();
    // No spot for the tag (in a fight the scene places none) for longer than the hold.
    let held = holdTag(h, null, true, 0);
    for (let t = 50; t <= TAG_HOLD_MS * 3; t += 50) held = holdTag(h, null, false, t);
    expect(held.nameOnUse).toBe(true);
    // Quiet in a fight, or off screen: no ring, so no name ("Loose stones" beside Use, frame 10).
    expect(nameOnUseWithRing(held, false)).toBe(false);
    expect(nameOnUseWithRing(held, true)).toBe(true);
    // And never a name while the tag itself shows.
    const tagShown = { ...held, nameOnUse: false };
    expect(nameOnUseWithRing(tagShown, true)).toBe(false);
  });
});
