import { describe, expect, it } from 'vitest';
import { FpsCounter } from '../src/engine/stats';
import { TickClock } from '../src/engine/tick-clock';

describe('TickClock', () => {
  it('counts whole ticks and exposes alpha', () => {
    const clock = new TickClock(20);
    expect(clock.advance(0.025)).toBe(0);
    expect(clock.alpha).toBeCloseTo(0.5);
    expect(clock.advance(0.1)).toBe(2);
    expect(clock.tick).toBe(2);
    expect(clock.alpha).toBeCloseTo(0.5);
    expect(clock.advance(-1)).toBe(0);
    expect(() => new TickClock(0)).toThrow(RangeError);
  });
});

describe('FpsCounter', () => {
  it('averages over its window', () => {
    const c = new FpsCounter(0.5);
    for (let i = 0; i < 45; i++) c.frame(1 / 60);
    expect(c.fps).toBeCloseTo(60, 0);
  });
});
