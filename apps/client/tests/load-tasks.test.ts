import { describe, expect, it } from 'vitest';
import { summariseLoad } from '../src/engine/perf/load-tasks';

describe('summariseLoad (#161)', () => {
  const marks = { 'load-start': 1000, worldgen: 1800, loaded: 2400, 'first-frame': 2900 };

  it('times each phase from Play and finds the longest task before the first frame', () => {
    const tasks = [
      { startTime: 400, duration: 300 }, // the menu, before Play
      { startTime: 950, duration: 80 }, // overlaps the start of the load
      { startTime: 1900, duration: 60 },
      { startTime: 2500, duration: 140 }, // inside the window
      { startTime: 3000, duration: 900 }, // after the first frame
    ];
    expect(summariseLoad(marks, tasks)).toEqual({
      phases: { 'load-start': 0, worldgen: 800, loaded: 1400, 'first-frame': 1900 },
      longestTaskMs: 140,
      tasksOver100: 1,
    });
  });

  it('reports no tasks as 0 ms, and null where the browser has no Long Tasks API', () => {
    expect(summariseLoad(marks, [])?.longestTaskMs).toBe(0);
    expect(summariseLoad(marks, null)).toMatchObject({ longestTaskMs: null, tasksOver100: null });
  });

  it('is null before any load', () => {
    expect(summariseLoad({}, [])).toBeNull();
  });
});
