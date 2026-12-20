import type { TickTimingSummary } from '@fch/sim';

/**
 * The authority's latest tick timings, when this page hosts it (single player: the sim worker
 * reports a summary every second, #156). Multiplayer rooms report in the server's logs instead.
 */
let latest: TickTimingSummary | null = null;
let wanted = false;
const listeners = new Set<(wanted: boolean) => void>();

export const simTimings = {
  set(summary: TickTimingSummary | null): void {
    latest = summary;
  },
  /** Whether the perf monitor is on, so the host should time its ticks. */
  get wanted(): boolean {
    return wanted;
  },
  setWanted(on: boolean): void {
    if (on === wanted) return;
    wanted = on;
    if (!on) latest = null;
    for (const l of listeners) l(on);
  },
  /** Follow `wanted`; returns the unsubscribe. */
  onWanted(listener: (wanted: boolean) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get(): TickTimingSummary | null {
    return latest;
  },
};
