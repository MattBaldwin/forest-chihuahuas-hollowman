import { TICK_SECONDS, type EntityId, type LightState, type SimEvent } from '@fch/protocol';

/**
 * How a flashlight that is running low looks (#380). The sim says when a light is low (lit, with
 * no more than its kind's `low.secondsLeft` of fuel left); this draws it: over that last stretch
 * the beam dims, and falters more and more often, until it dies. Only the picture changes: the
 * light's power to light and to answer creatures is the sim's, and stays full until it is out.
 */
export const FALTER = {
  /** Brightness left at the very end, before it goes out (of 1). */
  floor: 0.35,
  /** How the dimming bends: above 1 it holds up early and falls late. */
  curve: 1.6,
  /** A falter is a quick dip to this much of the dimmed brightness... */
  dip: 0.2,
  /** ...lasting one step of this many seconds. */
  step: 1 / 24,
  /** Chance a step falters at the start of the stretch and at its end. */
  chance: { start: 0.015, end: 0.3 },
  /** As it turns low it stutters twice, so the change is noticed: for this long. */
  sputterSeconds: 0.5,
} as const;

/** A repeatable 0..1 noise for step `n` of light `seed` (no Math.random: captures repeat). */
function noise(seed: number, n: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(n | 0, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/**
 * Brightness (0..1) of a low light `progress` of the way through its last stretch (0 as it turns
 * low, 1 as it dies), `since` seconds after it turned low. `seed` keeps each light's falters its
 * own. With `reducedMotion` it only dims, steadily: no flicker, no stutter.
 */
export function falterLevel(
  progress: number,
  since: number,
  seed: number,
  reducedMotion: boolean,
): number {
  const p = Math.min(1, Math.max(0, progress));
  const dimmed = 1 - (1 - FALTER.floor) * p ** FALTER.curve;
  if (reducedMotion) return dimmed;
  // The stutter as it turns low: two dips in the first half second.
  if (since >= 0 && since < FALTER.sputterSeconds) {
    const phase = since / FALTER.sputterSeconds;
    if ((phase > 0.1 && phase < 0.3) || (phase > 0.55 && phase < 0.75)) return dimmed * FALTER.dip;
  }
  const chance = FALTER.chance.start + (FALTER.chance.end - FALTER.chance.start) * p * p;
  const n = Math.floor(Math.max(0, since) / FALTER.step);
  return noise(seed, n) < chance ? dimmed * FALTER.dip : dimmed;
}

/**
 * Each drawn flashlight's falter, from what the client knows. Every player's light carries `low`
 * on the roster: from when this client first sees it, the stretch is taken to be the light kind's
 * whole low line. The local player's own light events (`LIGHT_CHANGED`, private) also carry its
 * charge and drain, so the local beam follows its real seconds left (after a switch off and on,
 * or a rejoin, part-way through).
 *
 * Two clocks: how far through its stretch a light is (the dimming) runs on sim time (`simNow`, the
 * newest snapshot's; an event's tick is on the same clock), so it keeps pace with the battery through slow frames, stalls and a hidden
 * tab; the falters run on the frame clock (`now`), so they stay smooth between snapshots.
 */
export class FlashlightFalter {
  private readonly lowLineOf: (sourceId: string) => number | undefined;
  /** When each low light was first seen low, on both clocks. */
  private readonly since = new Map<EntityId, { sim: number; frame: number }>();
  private local: { entityId: EntityId; secondsLeft: number; at: number } | null = null;

  /** `lowLineOf`: a light kind's `low.secondsLeft` (content). */
  constructor(lowLineOf: (sourceId: string) => number | undefined) {
    this.lowLineOf = lowLineOf;
  }

  /** Take the local player's own light events (private `LIGHT_CHANGED`) as they arrive. */
  hear(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type !== 'LIGHT_CHANGED' || e.audience === undefined) continue;
      const lit = e.on && e.drainPerSecond > 0;
      this.local = lit
        ? {
            entityId: e.entityId,
            secondsLeft: e.charge / e.drainPerSecond,
            at: e.tick * TICK_SECONDS,
          }
        : null;
    }
  }

  /**
   * How bright to draw entity `id`'s beam (1 = full), from its roster `light`, at frame time `now`
   * and sim time `simNow` (both seconds).
   */
  level(
    id: EntityId,
    light: LightState | undefined,
    now: number,
    simNow: number,
    reducedMotion: boolean,
  ): number {
    if (!light?.on || !light.low) {
      this.since.delete(id);
      return 1;
    }
    const line = this.lowLineOf(light.sourceId);
    if (!line) return 1;
    let since = this.since.get(id);
    if (since === undefined) this.since.set(id, (since = { sim: simNow, frame: now }));
    const own = this.local?.entityId === id ? this.local : null;
    const progress = own
      ? 1 - (own.secondsLeft - (simNow - own.at)) / line
      : (simNow - since.sim) / line;
    return falterLevel(progress, now - since.frame, id, reducedMotion);
  }

  /** Forget every light (a new game). */
  reset(): void {
    this.since.clear();
    this.local = null;
  }
}
