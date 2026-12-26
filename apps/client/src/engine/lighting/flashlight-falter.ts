import { TICK_SECONDS, type EntityId, type LightState, type SimEvent } from '@fch/protocol';

/**
 * How a flashlight that is running low looks (#380). The sim says when a light is low (lit, with
 * no more than its kind's `low.secondsLeft` of fuel left); this draws it. Over that last stretch
 * the beam dims, never below a floor at which its pool of light is still plain to see, and it
 * falters: quick dips that come closer together, last longer and go deeper towards the end. Only
 * the picture changes: the light's power to light and to answer creatures is the sim's, and stays
 * full until it is out.
 *
 * Photosensitivity (#380 review): **no more than 3 falls of brightness in any one second**, the
 * switch-off included. The falters are a schedule, not a chance per frame: each starts at least
 * `minGap` after the last (so any second holds at most 2), none starts in the last `endQuiet`
 * before it dies (the switch-off is the third), and none in the first `quietAfterOn` after the
 * player switches it back on. It feels worse and worse by the dips' length, depth and uneven
 * gaps, not by their rate. Other players' beams only dim, so beams that overlap on screen add no
 * falls (ADR 0088).
 */
export const FALTER = {
  /** Brightness left at the very end, before it goes out (of 1): its pool still plain to see. */
  floor: 0.55,
  /** How the dimming bends: above 1 it holds up early and falls late. */
  curve: 1.6,
  /** Least time from one falter's start to the next's, s. Over 0.5: at most 2 in any second. */
  minGap: 0.55,
  /**
   * Time from one falter's start to the next, s: a share of the seconds left (`share`, a range the
   * noise picks in), at most `most` and at least `minGap`: wide at first, close at the end.
   */
  gap: { share: [0.09, 0.16], most: [5, 9], uneven: 0.3 },
  /** A dip's length, s, at the start and at the end (each one varies by `jitter` around it). */
  length: { start: 0.06, end: 0.22 },
  /** A dip's depth: the share of the dimmed brightness it keeps, at the start and at the end. */
  depth: { start: 0.6, end: 0.15 },
  /** How much a dip's length and depth vary, ± this share. */
  jitter: 0.3,
  /** As it turns low it stutters twice, so the change is noticed: when they start, s. */
  stutter: [0.15, 0.75],
  /** The stutter's dips: deep and short, so they are seen. */
  stutterDip: { length: 0.09, depth: 0.3 },
  /** No falter starts this close to the end: the switch-off is a fall too. */
  endQuiet: 0.6,
  /** No falter starts this soon after the player switches it back on, s. */
  quietAfterOn: 1,
  /** The most falls of brightness in any one second, switch-off included (the limit, checked). */
  maxFallsPerSecond: 3,
} as const;

/** One falter: a dip that starts `start` seconds after the light turned low. */
export interface Falter {
  readonly start: number;
  /** How long it lasts, s. */
  readonly length: number;
  /** The share of the dimmed brightness it keeps while it lasts. */
  readonly depth: number;
}

/** A repeatable 0..1 noise for step `n` of light `seed` (no Math.random: captures repeat). */
function noise(seed: number, n: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(n | 0, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** The steady brightness (0..1) `progress` of the way through the last stretch: no falters. */
export function dimmedLevel(progress: number): number {
  return 1 - (1 - FALTER.floor) * clamp01(progress) ** FALTER.curve;
}

/**
 * Light `seed`'s falters over a last stretch of `line` seconds, in order: the stutter as it turns
 * low, then dips at uneven gaps that close towards the end, each longer and deeper than the last
 * on average. Starts are never closer than `minGap`, and none is in the last `endQuiet`.
 */
export function falterSchedule(seed: number, line: number): readonly Falter[] {
  const out: Falter[] = [];
  const last = line - FALTER.endQuiet;
  const vary = (n: number, k: number) => 1 + FALTER.jitter * (noise(seed, n * 4 + k) * 2 - 1);
  const dip = (start: number, n: number): Falter => {
    const p = clamp01(start / line);
    return {
      start,
      length: lerp(FALTER.length.start, FALTER.length.end, p) * vary(n, 1),
      depth: Math.min(0.7, lerp(FALTER.depth.start, FALTER.depth.end, p) * vary(n, 2)),
    };
  };
  let n = 0;
  for (const start of FALTER.stutter) {
    if (start > last) break;
    const { length, depth } = FALTER.stutterDip;
    out.push({ start, length: length * vary(n, 1), depth: depth * vary(n, 2) });
    n++;
  }
  let t = out.at(-1)?.start ?? 0;
  for (;;) {
    const left = line - t;
    const k = noise(seed, n * 4);
    const most = lerp(FALTER.gap.most[0], FALTER.gap.most[1], k);
    // Never even near the end: up to `uneven` more than the least gap, by the noise.
    const least = FALTER.minGap + FALTER.gap.uneven * noise(seed, n * 4 + 3);
    t += Math.max(least, Math.min(most, left * lerp(...FALTER.gap.share, k)));
    if (t > last) break;
    out.push(dip(t, n++));
  }
  return out;
}

/**
 * Brightness (0..1) of a low light `s` seconds into its last stretch of `line` (0 as it turns low,
 * `line` as it dies), with falters from `schedule`; falters that start before `quietUntil` are left
 * out (it was just switched back on). With `reducedMotion` it only dims, steadily.
 */
export function falterLevel(
  s: number,
  line: number,
  schedule: readonly Falter[],
  reducedMotion: boolean,
  quietUntil = -Infinity,
): number {
  const dimmed = dimmedLevel(s / line);
  if (reducedMotion) return dimmed;
  // The last falter that started by now (schedules are short: a few dozen).
  let at: Falter | undefined;
  for (const f of schedule) {
    if (f.start > s) break;
    at = f;
  }
  if (!at || at.start < quietUntil || s >= at.start + at.length) return dimmed;
  return dimmed * at.depth;
}

/** Where a drawn light is in its last stretch (debug builds and captures). */
export interface FalterView {
  /** Seconds since it turned low, on the falter clock. */
  readonly s: number;
  readonly line: number;
  /** Its brightness without falters, and as drawn. */
  readonly steady: number;
  readonly level: number;
  /** The falter clock now (sim seconds): captures move it to show a chosen moment. */
  readonly clock: number;
}

/**
 * Each drawn flashlight's falter, from what the client knows.
 *
 * - **The local player's light** falters. Its own events (`LIGHT_CHANGED`, private) carry its
 *   charge and drain at their tick, so it is timed from when its fuel really crossed the line,
 *   whenever this client first saw it (after a rejoin part-way, too). Switched off, its fuel
 *   stops; switched back on it carries on from where it was, so the stutter never comes again,
 *   and it is quiet for `quietAfterOn`.
 * - **Other players' lights** carry `low` on the roster only: they dim, timed from when this
 *   client first saw them low (kept while one is switched off), and never falter.
 *
 * The clock is sim time (`simNow`, the newest snapshot's), run smoothly between snapshots on the
 * frame clock (`now`), and never backwards: it keeps pace with the battery through slow frames,
 * stalls and a hidden tab, and no dip can come twice.
 */
export class FlashlightFalter {
  private readonly lowLineOf: (sourceId: string) => number | undefined;
  /** Other players' lights: when each was first seen low, on the falter clock. */
  private readonly seen = new Map<EntityId, number>();
  private local: {
    entityId: EntityId;
    line: number;
    /** The falter clock's time at which its fuel crossed the line (at its drain). */
    anchor: number;
    quietUntil: number;
    schedule: readonly Falter[];
  } | null = null;
  private offset: number | null = null;
  private clockNow = -Infinity;
  private readonly views = new Map<EntityId, FalterView>();

  /** `lowLineOf`: a light kind's `low.secondsLeft` (content). */
  constructor(lowLineOf: (sourceId: string) => number | undefined) {
    this.lowLineOf = lowLineOf;
  }

  /** Take the local player's own light events (private `LIGHT_CHANGED`) as they arrive. */
  hear(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type !== 'LIGHT_CHANGED' || e.audience === undefined) continue;
      const line = this.lowLineOf(e.sourceId);
      if (!line || !(e.drainPerSecond > 0)) {
        this.local = null;
        continue;
      }
      // Off, its fuel stops: the next event that has it on says where it is.
      if (!e.on) continue;
      const at = e.tick * TICK_SECONDS;
      const same = this.local?.entityId === e.entityId ? this.local : null;
      this.local = {
        entityId: e.entityId,
        line,
        anchor: at + e.charge / e.drainPerSecond - line,
        quietUntil:
          e.reason === 'TOGGLED' ? at + FALTER.quietAfterOn : (same?.quietUntil ?? -Infinity),
        schedule: same?.schedule ?? falterSchedule(e.entityId, line),
      };
    }
  }

  /** The falter clock: sim time, smooth between snapshots, never backwards. */
  private clock(now: number, simNow: number): number {
    let t = this.offset === null ? simNow : now + this.offset;
    if (this.offset === null || Math.abs(t - simNow) > 0.25) {
      this.offset = simNow - now;
      t = simNow;
    }
    this.clockNow = Math.max(this.clockNow, t);
    return this.clockNow;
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
    const t = this.clock(now, simNow);
    if (!light) {
      this.seen.delete(id);
      this.views.delete(id);
      return 1;
    }
    // A light switched off keeps its place; one lit and not low was refilled (or never low).
    if (!light.on || !light.low) {
      if (light.on) this.seen.delete(id);
      this.views.delete(id);
      return 1;
    }
    const own = this.local?.entityId === id ? this.local : null;
    const line = own?.line ?? this.lowLineOf(light.sourceId);
    if (!line) return 1;
    let s: number;
    let level: number;
    if (own) {
      s = Math.max(0, t - own.anchor);
      level = falterLevel(s, line, own.schedule, reducedMotion, own.quietUntil - own.anchor);
    } else {
      let first = this.seen.get(id);
      if (first === undefined) this.seen.set(id, (first = t));
      s = t - first;
      level = dimmedLevel(s / line);
    }
    this.views.set(id, { s, line, steady: dimmedLevel(s / line), level, clock: t });
    return level;
  }

  /**
   * Set the falter clock to `t` outright, even backwards (debug captures only: a capture shows any
   * moment of the stretch, frame by frame). Play never calls it, so in play the clock never runs
   * back.
   */
  pinClock(t: number): void {
    this.offset = null;
    this.clockNow = t;
  }

  /** Where entity `id`'s drawn light is in its last stretch, if it is low (debug, captures). */
  view(id: EntityId): FalterView | undefined {
    return this.views.get(id);
  }

  /** Forget every light (a new game). */
  reset(): void {
    this.seen.clear();
    this.views.clear();
    this.local = null;
    this.offset = null;
    this.clockNow = -Infinity;
  }
}
