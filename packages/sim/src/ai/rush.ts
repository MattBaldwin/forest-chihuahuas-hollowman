import { FIRE_EDGE, besieges } from './firelight';
import type { AiView, Brain } from './brain';
import type { Candidate } from './perception';
import { LIGHT_REACHES } from './states/chase';

/*
 * The step out of the light (#482). Round a burning camp fire they fear, they keep to the edge of
 * its light. The moment somebody they may strike steps out of it, every one of them within its
 * `rushOutOfLight` runs at them at once, from wherever it stands: no waiting its turn to notice,
 * no circling. Back in the light, the campfire rule holds again (chase.ts `besideFire`): they stop
 * at its edge. At most two strike at a time as ever (#372); the rest press round and feint.
 */

/** Laying siege, it keeps near a foe no further than this from it, metres. */
const KEEPS_NEAR = 45;
/** The forest falls quiet this long before the first rush of a step-out, seconds. */
export const HUSH_SECONDS = 0.6;
/** And only once in this long for the same one, seconds: more would wear it out. */
export const HUSH_AGAIN_SECONDS = 60;
/** One nearer them than this does not hold for the hush: it would hang frozen in their face, metres. */
export const HUSH_HOLDS_BEYOND = 4;
/** A step-out ends when nobody has wanted to rush them for this long, seconds. */
const STEP_OUT_ENDS = 1;

/**
 * The first rush of a step-out is staged (#482): the forest falls quiet (`hush`) for
 * `HUSH_SECONDS`, then they run. Not again for the same one within `HUSH_AGAIN_SECONDS`: those
 * rushes come at once.
 */
export interface RushStage {
  /** Whether a rush at `target` waits now. */
  holds(target: number, tick: number): boolean;
}

export function createRushStage(
  ticks: (seconds: number) => number,
  hush: (target: number, seconds: number) => void,
): RushStage {
  /** Each step-out under way: when its rush may start, and when it was last wanted. */
  const out = new Map<number, { from: number; wanted: number }>();
  const hushed = new Map<number, number>();
  return {
    holds(target, tick) {
      for (const [eid, o] of out) if (tick - o.wanted > ticks(STEP_OUT_ENDS)) out.delete(eid);
      let o = out.get(target);
      if (!o) {
        const before = hushed.get(target);
        const again = before === undefined || tick - before >= ticks(HUSH_AGAIN_SECONDS);
        o = { from: again ? tick + ticks(HUSH_SECONDS) : tick, wanted: tick };
        out.set(target, o);
        if (again) {
          hushed.set(target, tick);
          hush(target, HUSH_SECONDS);
        }
      }
      o.wanted = tick;
      return tick < o.from;
    },
  };
}

/** Whether `at` lies out of the fire's light for `b`: where it may go and strike (chase.ts). */
export function outOfLight(b: Brain, v: AiView, at: { x: number; z: number }): boolean {
  const out = v.keepOut(b);
  if (!out) return true;
  const reach = b.def.light.kind === 'AVOID' ? LIGHT_REACHES : FIRE_EDGE;
  return Math.hypot(at.x - out.x, at.z - out.z) >= out.r + reach;
}

/**
 * Once a tick, before they think: each besieger with a `rushOutOfLight` and no foe out of the
 * light already is told of the nearest foe now out of it within that reach, as sure as if it saw
 * them, and `chase` sends it after them.
 */
export function rushOutOfTheLight(
  brains: Iterable<Brain>,
  v: AiView,
  fighters: readonly Candidate[],
  mayStrike: (b: Brain, eid: number) => boolean,
  alert: number,
  chase: (b: Brain, target: number) => void,
  stage?: RushStage,
): void {
  for (const b of brains) {
    b.rushWaits = false;
    if (!b.def.fearsFire || !besieges(b, v)) {
      b.siegeNear = null;
      continue;
    }
    const me = v.position(b.eid);
    if (!me) continue;
    // Laying siege, it keeps to the side of the fire the nearest foe is on (firelight.ts).
    let near: Candidate | null = null;
    let nearGap = KEEPS_NEAR;
    for (const f of fighters) {
      if (!mayStrike(b, f.eid)) continue;
      const gap = Math.hypot(f.x - me.x, f.z - me.z);
      if (gap <= nearGap) {
        near = f;
        nearGap = gap;
      }
    }
    b.siegeNear = near ? { x: near.x, z: near.z } : null;
    const reach = b.def.ai.rushOutOfLight;
    if (reach <= 0) continue;
    // After someone out of the light already: on with it.
    if (b.target !== null && (b.state === 'CHASE' || b.state === 'ATTACK')) {
      const there = v.position(b.target);
      if (there && outOfLight(b, v, there)) {
        const held = stage?.holds(b.target, v.tick) ?? false;
        b.rushWaits = held && Math.hypot(there.x - me.x, there.z - me.z) > HUSH_HOLDS_BEYOND;
        continue;
      }
    }
    let best: Candidate | null = null;
    let bestGap = reach;
    for (const f of fighters) {
      if (!mayStrike(b, f.eid) || !outOfLight(b, v, f)) continue;
      const gap = Math.hypot(f.x - me.x, f.z - me.z);
      if (gap <= bestGap) {
        best = f;
        bestGap = gap;
      }
    }
    if (!best) continue;
    if (stage?.holds(best.eid, v.tick) && bestGap > HUSH_HOLDS_BEYOND) {
      b.rushWaits = true;
      continue;
    }
    b.awareness.set(best.eid, Math.max(b.awareness.get(best.eid) ?? 0, alert));
    b.seenAt = v.tick;
    b.lastKnown = { x: best.x, z: best.z };
    b.lastKnownAt = v.tick;
    chase(b, best.eid);
  }
}
