import type { Rng } from '@fch/shared';

/**
 * Who screams as they rush (#482, `RUSH_STARTED`). A creature with a `rush` sound that takes up the
 * chase screams, but not again within `AGAIN_SECONDS` (it only went round a tree, or lost sight of
 * him a moment). One that starts within `PACK_SECONDS` of another's scream answers it,
 * `ANSWER_SECONDS` later, and no more than `VOICES` scream at once. An answer not yet given is
 * dropped if the creature goes down or is staggered first, or no longer runs at them (it came up
 * to them and waits its turn). The one that leads a rush out of the
 * light at someone who stepped out always screams as it sets off: neither `AGAIN_SECONDS` nor
 * `VOICES` holds it back.
 */

/** A creature screams at most once in this long, seconds. */
export const AGAIN_SECONDS = 8;
/** Starting to rush this soon after another screamed, it answers, seconds. */
export const PACK_SECONDS = 1.5;
/** An answer comes this long after the rush begins, at least and at most, seconds. */
export const ANSWER_SECONDS: readonly [number, number] = [0.3, 0.9];
/** How long a scream counts as sounding, seconds (for `VOICES`). */
export const VOICE_SECONDS = 2;
/** At most this many scream at once. */
export const VOICES = 3;

export interface RushVoiceDeps {
  readonly rng: Rng;
  readonly ticks: (seconds: number) => number;
  /** Whether it can still scream: up, and not staggered. */
  readonly able: (eid: number) => boolean;
  readonly position: (eid: number) => { x: number; z: number } | null;
  /**
   * Whether it still runs at `target` (or strikes them) now (#482): an answer due is given only
   * then, never by one that has come up to them and waits its turn.
   */
  readonly running?: (eid: number, target: number | null) => boolean;
  readonly scream: (
    eid: number,
    at: { x: number; z: number },
    answer: boolean,
    target: number | null,
  ) => void;
}

export interface RushVoices {
  /** `eid` started to rush `target`: it screams now, later, or not at all (`lead`: now). */
  started(eid: number, target: number | null, tick: number, lead?: boolean): void;
  /** Answers that are due. Every tick. */
  tick(tick: number): void;
}

export function createRushVoices(deps: RushVoiceDeps): RushVoices {
  const last = new Map<number, number>();
  const pending: { eid: number; target: number | null; at: number }[] = [];
  /** When each sounding scream ends, by creature. */
  const sounding = new Map<number, number>();
  /** When the last scream that led began. */
  let ledAt = Number.NEGATIVE_INFINITY;

  const loud = (tick: number) => {
    for (const [eid, until] of sounding) if (until <= tick || !deps.able(eid)) sounding.delete(eid);
    return sounding.size;
  };
  const voice = (eid: number, target: number | null, tick: number, answer: boolean) => {
    const at = deps.position(eid);
    if (!at) return;
    sounding.set(eid, tick + deps.ticks(VOICE_SECONDS));
    deps.scream(eid, at, answer, target);
  };

  return {
    started(eid, target, tick, lead = false) {
      if (!deps.able(eid)) return;
      if (lead) {
        last.set(eid, tick);
        ledAt = tick;
        voice(eid, target, tick, false);
        return;
      }
      const before = last.get(eid);
      if (before !== undefined && tick - before < deps.ticks(AGAIN_SECONDS)) return;
      const answer = tick - ledAt <= deps.ticks(PACK_SECONDS);
      if (loud(tick) + (answer ? pending.length : 0) >= VOICES) return;
      last.set(eid, tick);
      if (!answer) {
        ledAt = tick;
        voice(eid, target, tick, false);
        return;
      }
      const [lo, hi] = ANSWER_SECONDS;
      pending.push({ eid, target, at: tick + deps.ticks(lo + deps.rng.next() * (hi - lo)) });
    },
    tick(tick) {
      for (let i = pending.length - 1; i >= 0; i--) {
        const p = pending[i]!;
        if (p.at > tick) continue;
        pending.splice(i, 1);
        if (!deps.able(p.eid) || loud(tick) >= VOICES) continue;
        if (deps.running && !deps.running(p.eid, p.target)) continue;
        voice(p.eid, p.target, tick, true);
      }
    },
  };
}
