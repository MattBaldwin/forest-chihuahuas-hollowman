import { describe, expect, it } from 'vitest';
import { ROOM_TICK_BUDGET_MS, RoomTickMetrics } from '../src/rooms/tick-metrics';

describe('room tick metrics', () => {
  it('reports once per window and flags ticks over the budget', () => {
    const metrics = new RoomTickMetrics(3, () => 0);
    const p = metrics.profiler;
    p.system('input', 0.5);
    p.tick(1);
    p.tick(2);
    expect(metrics.collect('ABCDEF', 2)).toBeNull();
    p.tick(ROOM_TICK_BUDGET_MS + 1);
    const report = metrics.collect('ABCDEF', 2);
    expect(report).toMatchObject({
      roomId: 'ABCDEF',
      players: 2,
      ticks: 3,
      maxMs: ROOM_TICK_BUDGET_MS + 1,
      overBudget: true,
      systems: { input: 0.5 },
    });
    // A fresh window after each report.
    expect(metrics.collect('ABCDEF', 2)).toBeNull();
  });
});
