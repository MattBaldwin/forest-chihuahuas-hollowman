import { describe, expect, it } from 'vitest';
import { fpsState } from '../src/engine/perf/budgets';

const at60 = 1000 / 60;

describe('the one-line counter colours the rate, not the jitter (#393)', () => {
  it('a steady 60 fps on a 60 fps budget is in budget, not red', () => {
    expect(fpsState(60, at60)).toBe('ok');
    expect(fpsState(59, at60)).toBe('ok');
    expect(fpsState(57, at60)).toBe('ok');
  });
  it('slow is amber, then red', () => {
    expect(fpsState(52, at60)).toBe('warn');
    expect(fpsState(47, at60)).toBe('over');
    expect(fpsState(30, at60)).toBe('over');
  });
  it('a 30 fps budget is met at 30', () => {
    expect(fpsState(30, 1000 / 30)).toBe('ok');
    expect(fpsState(20, 1000 / 30)).toBe('over');
  });
});
