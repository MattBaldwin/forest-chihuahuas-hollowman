/**
 * CPU time of the parts of a frame that the frame loop cannot see from outside (#156). A scene
 * brackets its local-simulation work (sending input, client prediction) with `begin('sim')` and
 * `end('sim')`; the perf monitor reads and clears the totals once per frame. The monitor turns
 * timing on (`enabled`) only while it is measuring; otherwise the brackets read no clock.
 */
export type MarkedPhase = 'sim';

const totals: Record<MarkedPhase, number> = { sim: 0 };
const started: Record<MarkedPhase, number> = { sim: -1 };

export const framePhases = {
  enabled: false,
  begin(phase: MarkedPhase): void {
    if (!framePhases.enabled) return;
    started[phase] = performance.now();
  },
  end(phase: MarkedPhase): void {
    const t = started[phase];
    if (t < 0) return;
    totals[phase] += performance.now() - t;
    started[phase] = -1;
  },
  /** This frame's total for `phase`, in ms, and start the next frame at zero. */
  take(phase: MarkedPhase): number {
    const ms = totals[phase];
    totals[phase] = 0;
    return ms;
  },
};
