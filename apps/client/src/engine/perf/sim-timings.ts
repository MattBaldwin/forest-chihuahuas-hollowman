import type { TickTimingSummary } from '@fch/sim';

/**
 * The authority's latest tick timings, when this page hosts it (single player: the sim worker
 * reports a summary every second, #156). Multiplayer rooms report in the server's logs instead.
 */
let latest: TickTimingSummary | null = null;

export const simTimings = {
  set(summary: TickTimingSummary | null): void {
    latest = summary;
  },
  get(): TickTimingSummary | null {
    return latest;
  },
};
