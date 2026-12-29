import { describe, expect, it } from 'vitest';
import { fuelAction, inFreeView, useOffered } from '../src/camera/use-in-view';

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
