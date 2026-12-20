import { SERVER_TICK_HZ } from '@fch/protocol';
import { TickProfiler, type TickTimingSummary } from '@fch/sim';

/** Server target per room per tick (#156, `docs/performance.md`). */
export const ROOM_TICK_BUDGET_MS = 5;
/** Ticks per report: one log line per room per minute of play. */
export const TICK_REPORT_TICKS = SERVER_TICK_HZ * 60;

/** One room's tick timings over the last report window, as logged. */
export interface RoomTickReport {
  roomId: string;
  players: number;
  ticks: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  overBudget: boolean;
  /** Mean ms per system, in run order. */
  systems: Record<string, number>;
}

const round = (ms: number) => Math.round(ms * 1000) / 1000;

export function roomTickReport(
  roomId: string,
  players: number,
  s: TickTimingSummary,
): RoomTickReport {
  return {
    roomId,
    players,
    ticks: s.ticks,
    meanMs: round(s.mean),
    p95Ms: round(s.p95),
    maxMs: round(s.max),
    overBudget: s.p95 > ROOM_TICK_BUDGET_MS,
    systems: Object.fromEntries(s.systems.map((x) => [x.name, round(x.mean)])),
  };
}

/**
 * Times a room's sim ticks (through the sim's optional profiler hook) and hands a summary to
 * `report` once per `TICK_REPORT_TICKS` ticks. Observational only: no game rule reads it.
 */
export class RoomTickMetrics {
  readonly profiler: TickProfiler;
  private readonly every: number;

  constructor(every = TICK_REPORT_TICKS, now: () => number = () => performance.now()) {
    this.every = Math.max(1, every);
    this.profiler = new TickProfiler(now, this.every);
  }

  /** Call after the sim stepped. Returns the report when a window is complete, else null. */
  collect(roomId: string, players: number): RoomTickReport | null {
    if (this.profiler.recorded < this.every) return null;
    const report = roomTickReport(roomId, players, this.profiler.summary());
    this.profiler.reset();
    return report;
  }
}
