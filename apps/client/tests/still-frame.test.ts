import { describe, expect, it } from 'vitest';
import {
  changedSince,
  onRedrawRequest,
  requestRedraw,
  StillFrame,
} from '../src/engine/still-frame';

describe('StillFrame (#354)', () => {
  it('draws every frame while the game runs', () => {
    const still = new StillFrame();
    for (let i = 0; i < 5; i++) expect(still.shouldDraw(false)).toBe(true);
    expect(still.framesDrawn).toBe(5);
  });

  it('while paused, draws once and then keeps the picture', () => {
    const still = new StillFrame();
    still.shouldDraw(false);
    expect(still.shouldDraw(true)).toBe(true);
    for (let i = 0; i < 10; i++) expect(still.shouldDraw(true)).toBe(false);
    expect(still.framesDrawn).toBe(2);
  });

  it('draws once more for each change while paused, and never twice for one', () => {
    const still = new StillFrame();
    still.shouldDraw(true);
    still.invalidate();
    still.invalidate();
    expect(still.shouldDraw(true)).toBe(true);
    expect(still.shouldDraw(true)).toBe(false);
  });

  it('draws again at once on resume, and once on the next pause', () => {
    const still = new StillFrame();
    still.shouldDraw(true);
    expect(still.shouldDraw(true)).toBe(false);
    expect(still.shouldDraw(false)).toBe(true);
    expect(still.shouldDraw(true)).toBe(true);
    expect(still.shouldDraw(true)).toBe(false);
  });

  it('a redraw request reaches every listener until it unsubscribes', () => {
    const still = new StillFrame();
    still.shouldDraw(true);
    const stop = onRedrawRequest(() => still.invalidate());
    requestRedraw();
    expect(still.shouldDraw(true)).toBe(true);
    stop();
    requestRedraw();
    expect(still.shouldDraw(true)).toBe(false);
  });

  it('changedSince tells a new value from the same one', () => {
    const changed = changedSince<object>();
    const a = {};
    expect(changed(a)).toBe(true);
    expect(changed(a)).toBe(false);
    expect(changed({})).toBe(true);
  });
});
