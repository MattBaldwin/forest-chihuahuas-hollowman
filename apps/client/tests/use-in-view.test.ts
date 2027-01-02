import { describe, expect, it } from 'vitest';
import {
  fuelAction,
  inFreeView,
  USE_VIEW_HOLD_MS,
  USE_VIEW_MARGIN,
  UseViewHold,
  useOffered,
} from '../src/camera/use-in-view';

/*
 * #397 blind review, rule 1: in a fight Use is offered only while the thing it acts on is in the
 * free part of the picture (in the safe area, under no control or card, not hidden: the scene's
 * sight test), and then the thing gets a quiet ring and no name.
 */
const SAFE = { top: 47, right: 0, bottom: 34, left: 0 };
const W = 390;
const H = 844;
const box = (x: number, y: number, r = 20) => ({
  left: x - r,
  right: x + r,
  top: y - r,
  bottom: y + r,
});
const USE_BUTTON = box(340, 760, 40);
const CLOCK = { left: 222, top: 71, right: 366, bottom: 133 };

describe('the thing Use acts on, in the free part of the picture (#397 rule 1)', () => {
  it('in the middle of the picture: in view', () => {
    expect(inFreeView(box(195, 420), [USE_BUTTON, CLOCK], SAFE, W, H)).toBe(true);
  });
  it('not on screen at all (behind the camera, or not projected): out', () => {
    expect(inFreeView(null, [], SAFE, W, H)).toBe(false);
  });
  it('off the side, or above the safe area: out', () => {
    expect(inFreeView(box(-30, 420), [], SAFE, W, H)).toBe(false);
    expect(inFreeView(box(195, 30), [], SAFE, W, H)).toBe(false);
    expect(inFreeView(box(195, 830), [], SAFE, W, H)).toBe(false);
  });
  it('its middle under a button or a card: out; only its edge under one: in', () => {
    expect(inFreeView(box(340, 760), [USE_BUTTON], SAFE, W, H)).toBe(false);
    expect(inFreeView(box(300, 100), [CLOCK], SAFE, W, H)).toBe(false);
    expect(inFreeView(box(285, 700, 30), [USE_BUTTON], SAFE, W, H)).toBe(true);
  });
});

describe('Use offered (#397 rule 1)', () => {
  it('out of a fight: whenever something is in reach, in view or not', () => {
    expect(useOffered(true, false, true, false)).toBe(true);
    expect(useOffered(true, false, false, false)).toBe(true);
    expect(useOffered(false, false, false, false)).toBe(false);
  });
  it('in a fight: only while its thing is in view', () => {
    expect(useOffered(true, true, false, false)).toBe(true);
    expect(useOffered(true, true, true, false)).toBe(false);
  });
  it('a downed teammate in a fight: always (reviving is what a fight is for)', () => {
    expect(useOffered(true, true, true, true)).toBe(true);
  });
});

describe('the fire’s fuel stays on Use in a fight, in view or not (#397 rule 1, the supervisor)', () => {
  it('by the kind of action: feeding or lighting a fire', () => {
    expect(fuelAction({ intent: { type: 'ADD_FUEL' } })).toBe(true);
    expect(fuelAction({ intent: { type: 'RELIGHT_FIRE' } })).toBe(true);
  });
  it('not anything else: gathering, searching, a refusal, nothing', () => {
    expect(fuelAction(undefined)).toBe(false);
    expect(fuelAction({ intent: { type: 'PICK_UP' } })).toBe(false);
    expect(fuelAction({ refuse: 'Nothing to burn' })).toBe(false);
  });
  it('Feed in a fight with the fire behind the player: offered', () => {
    const fuel = fuelAction({ intent: { type: 'ADD_FUEL' } });
    expect(useOffered(true, true, true, fuel)).toBe(true);
    // A stack of reeds out of view in the same fight: not.
    expect(useOffered(true, true, true, fuelAction(undefined))).toBe(false);
  });
});

describe('Use never flickers at a button’s edge in a fight (the supervisor, after ffd741f2)', () => {
  const W = 390;
  const H = 844;
  const safe = { top: 47, right: 0, bottom: 34, left: 0 };
  const button = { left: 300, top: 600, right: 360, bottom: 660 };
  // A thing 20 px tall whose centre sways across the button's left edge by a few px each frame.
  const at = (x: number) => ({ left: x - 10, right: x + 10, top: 620, bottom: 640 });

  it('a centre swaying ±6 px across the edge keeps one answer, frame after frame', () => {
    const hold = new UseViewHold();
    const seen = new Set<boolean>();
    for (let f = 0; f < 120; f++) {
      const x = 300 + (f % 2 === 0 ? 6 : -6); // inside, outside, inside …
      const raw = inFreeView(at(x), [button], safe, W, H, hold.margin('NODE:1'));
      seen.add(hold.update('NODE:1', raw, f * 16));
    }
    expect(seen.size).toBe(1);
  });

  it('without the margin and the hold, the same sway flips every frame (the fault)', () => {
    let flips = 0;
    let last: boolean | null = null;
    for (let f = 0; f < 120; f++) {
      const x = 300 + (f % 2 === 0 ? 6 : -6);
      const raw = inFreeView(at(x), [button], safe, W, H);
      if (last !== null && raw !== last) flips++;
      last = raw;
    }
    expect(flips).toBeGreaterThan(100);
  });

  it('a real move into view shows Use after the hold, not before', () => {
    const hold = new UseViewHold();
    expect(hold.update('NODE:1', false, 0)).toBe(false);
    const far = inFreeView(at(200), [button], safe, W, H, hold.margin('NODE:1'));
    expect(far).toBe(true);
    expect(hold.update('NODE:1', far, 100)).toBe(false);
    expect(hold.update('NODE:1', far, 100 + USE_VIEW_HOLD_MS - 1)).toBe(false);
    expect(hold.update('NODE:1', far, 100 + USE_VIEW_HOLD_MS)).toBe(true);
  });

  it('a flicker shorter than the hold (a lantern’s sway across the sight line) changes nothing', () => {
    const hold = new UseViewHold();
    hold.update('CAMPFIRE:1', true, 0);
    expect(hold.update('CAMPFIRE:1', false, 50)).toBe(true);
    expect(hold.update('CAMPFIRE:1', false, 200)).toBe(true);
    expect(hold.update('CAMPFIRE:1', true, 220)).toBe(true);
    expect(hold.update('CAMPFIRE:1', false, 260)).toBe(true); // the count starts again
    expect(hold.update('CAMPFIRE:1', false, 260 + USE_VIEW_HOLD_MS)).toBe(false);
  });

  it('to come in needs the margin inside; to leave needs it outside', () => {
    const hold = new UseViewHold();
    // 8 px left of the button: in view by the bare test, not by the stricter margin to come in.
    expect(inFreeView(at(292), [button], safe, W, H)).toBe(true);
    expect(inFreeView(at(292), [button], safe, W, H, hold.margin('NODE:1'))).toBe(false);
    // Once shown, 8 px onto the button still counts as in view; past the margin it leaves.
    hold.update('NODE:1', true, 0);
    expect(inFreeView(at(308), [button], safe, W, H, hold.margin('NODE:1'))).toBe(true);
    expect(
      inFreeView(at(300 + USE_VIEW_MARGIN + 1), [button], safe, W, H, hold.margin('NODE:1')),
    ).toBe(false);
  });

  it('a new thing, or a new fight, takes its answer at once', () => {
    const hold = new UseViewHold();
    hold.update('NODE:1', false, 0);
    expect(hold.update('NODE:2', true, 10)).toBe(true);
    hold.reset();
    expect(hold.update('NODE:2', false, 20)).toBe(false);
  });

  it('a fire prompt that only refuses is hidden out of view in a fight, as anything else', () => {
    expect(useOffered(true, true, true, fuelAction({ refuse: 'No wood to burn' }))).toBe(false);
    // Outside a fight the refusal with its reason stays.
    expect(useOffered(true, false, true, fuelAction({ refuse: 'No wood to burn' }))).toBe(true);
  });
});
