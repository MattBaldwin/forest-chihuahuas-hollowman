import { FIRE_EDGE, besieges } from './firelight';
import { withinLeash, type AiView, type Brain } from './brain';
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
/** On the first rush of a step-out, those behind them (out of their view) come this much later, seconds, when one in front comes (#482: he sees the first run at him). */
export const BEHIND_LATER = 1;
/** Out of their view: further round from where they look than this, radians. */
const OUT_OF_VIEW = Math.PI / 2;

/** Whether `p` lies out of `eid`'s view (behind them): null when they are no player. */
function behind(
  v: AiView,
  eid: number,
  at: { x: number; z: number },
  p: { x: number; z: number },
): boolean {
  const yaw = v.looks(eid);
  if (yaw === null) return false;
  const a = Math.atan2(-(p.x - at.x), -(p.z - at.z));
  return Math.abs(Math.atan2(Math.sin(a - yaw), Math.cos(a - yaw))) > OUT_OF_VIEW;
}

/** Nearer them than this, one behind them does not wait: it is on them already, metres. */
const ON_THEM = 2;

/**
 * The first one he sees run at him (#482): in the first moments of the first, staged rush at a
 * player, one behind them waits while another in front of them or to their side comes.
 */
function waitsBehind(
  b: Brain,
  v: AiView,
  all: readonly Brain[],
  target: number,
  there: { x: number; z: number },
  me: { x: number; z: number },
  stage?: RushStage,
): boolean {
  if (!stage?.opening(target, v.tick)) return false;
  if (Math.hypot(there.x - me.x, there.z - me.z) <= ON_THEM) return false;
  if (!behind(v, target, there, me)) return false;
  return all.some((o) => {
    const p = o !== b && o.def.ai.rushOutOfLight > 0 ? v.position(o.eid) : null;
    return (
      !!p &&
      !behind(v, target, there, p) &&
      Math.hypot(p.x - there.x, p.z - there.z) <= o.def.ai.rushOutOfLight
    );
  });
}

/** Back in the light, a rush follows them to its edge and stays in their sight this long, seconds (#482). */
export const FOLLOWS_HOME = 6;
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
  /** Whether the first, staged rush at `target` is still in its first moments (those behind them wait). */
  opening(target: number, tick: number): boolean;
  /** Whether `eid` is the first to rush `target` in this step-out (the first asked is). */
  opens(target: number, eid: number): boolean;
  /** Whether `eid` leads this step-out's rush at `target`: yes once, to the first to set off at them. */
  leads(target: number, eid: number): boolean;
}

export function createRushStage(
  ticks: (seconds: number) => number,
  hush: (target: number, seconds: number) => void,
): RushStage {
  /** Each step-out under way: when its rush may start, and when it was last wanted. */
  const out = new Map<
    number,
    { from: number; wanted: number; staged: boolean; opener?: number; lead?: number }
  >();
  const hushed = new Map<number, number>();
  return {
    holds(target, tick) {
      for (const [eid, o] of out) if (tick - o.wanted > ticks(STEP_OUT_ENDS)) out.delete(eid);
      let o = out.get(target);
      if (!o) {
        const before = hushed.get(target);
        const again = before === undefined || tick - before >= ticks(HUSH_AGAIN_SECONDS);
        o = { from: again ? tick + ticks(HUSH_SECONDS) : tick, wanted: tick, staged: again };
        out.set(target, o);
        if (again) {
          hushed.set(target, tick);
          hush(target, HUSH_SECONDS);
        }
      }
      o.wanted = tick;
      return tick < o.from;
    },
    opens(target, eid) {
      const o = out.get(target);
      if (!o) return false;
      o.opener ??= eid;
      return o.opener === eid;
    },
    leads(target, eid) {
      const o = out.get(target);
      if (!o || o.lead !== undefined) return false;
      o.lead = eid;
      return true;
    },
    opening(target, tick) {
      const o = out.get(target);
      return !!o && o.staged && tick < o.from + ticks(BEHIND_LATER);
    },
  };
}

/** Whether `at` lies out of the fire's light for `b`: where it may go and strike (chase.ts). */
export function outOfLight(b: Brain, v: AiView, at: { x: number; z: number }): boolean {
  const out = v.keepOut(b);
  if (!out) return true;
  return Math.hypot(at.x - out.x, at.z - out.z) >= out.r + lightReach(b);
}

/** How far past the camp fire's keep-out its light keeps `b`, metres. */
export function lightReach(b: Brain): number {
  return b.def.light.kind === 'AVOID' ? LIGHT_REACHES : FIRE_EDGE;
}

/**
 * A rush on a player (#482): it keeps to them until its first blow at them is over, or, back in
 * the light, follows them to its edge and stays in their sight a while (`FOLLOWS_HOME`). Returns
 * whether it still holds.
 */
function holdsOn(
  b: Brain,
  v: AiView,
  all: readonly Brain[],
  me: { x: number; z: number },
  alert: number,
  chase: (b: Brain, target: number) => void,
  mayStrike: (b: Brain, eid: number) => boolean,
  stage?: RushStage,
): boolean {
  const on = b.rushOn!;
  const there = v.targetable(on.eid) ? v.position(on.eid) : null;
  if (!on.struck && b.attacking && b.target === on.eid) on.struck = true;
  if (on.struck && !b.attacking) on.ended = true;
  if (there && on.home === null && !outOfLight(b, v, there)) on.home = v.tick;
  // Followed home, and he steps out again: a new rush at him, for a new step-out.
  else if (there && on.home !== null && outOfLight(b, v, there)) {
    on.home = null;
    on.struck = false;
    on.ended = false;
  }
  // Others already strike at him in every place there is: it lets go, and the usual rules say
  // where it waits (it would only stand about, held on someone it may not reach).
  const crowded = on.home === null && !on.struck && !b.attacking && !mayStrike(b, on.eid);
  // Beyond its leash, the chase would only be called off and sent again each tick, frozen where it
  // stands (#482: the wave spawned beyond its leash from camp). A hunter's home goes with its quarry.
  const over =
    !there ||
    !withinLeash(b, there) ||
    crowded ||
    (on.home === null && on.ended) ||
    (on.home !== null && v.tick - on.home >= v.ticks(FOLLOWS_HOME));
  if (over) {
    if (on.home === null && on.ended) b.rushSpent = on.eid;
    b.rushOn = null;
    return false;
  }
  {
    b.seenAt = v.tick;
    b.lastKnown = { x: there.x, z: there.z };
    b.lastKnownAt = v.tick;
    b.awareness.set(on.eid, Math.max(b.awareness.get(on.eid) ?? 0, alert));
  }
  if (b.target !== on.eid || (b.state !== 'CHASE' && b.state !== 'ATTACK')) chase(b, on.eid);
  if (on.home === null) {
    const held = stage?.holds(on.eid, v.tick) ?? false;
    b.rushWaits =
      (held && Math.hypot(there.x - me.x, there.z - me.z) > HUSH_HOLDS_BEYOND) ||
      waitsBehind(b, v, all, on.eid, there, me, stage);
  }
  return true;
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
  const all = [...brains];
  for (const b of all) {
    b.rushWaits = false;
    // Its rush spent on someone now back in the light: the next step-out is a new rush.
    if (b.rushSpent != null) {
      const p = v.position(b.rushSpent);
      if (!p || !outOfLight(b, v, p)) b.rushSpent = null;
    }
    const me0 = v.position(b.eid);
    if (b.rushOn && me0 && holdsOn(b, v, all, me0, alert, chase, mayStrike, stage)) continue;
    // One hunting a player out in the dark (#482, `hunt.ts`) rushes them like a besieger.
    const hunts = (b.hunting ?? null) !== null && !b.leaving;
    if (!hunts && (!b.def.fearsFire || !besieges(b, v))) {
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
    // After a player out of the light already: on with it. (After anyone else, a player out of
    // the light comes first: below.)
    if (
      b.target !== null &&
      (b.state === 'CHASE' || b.state === 'ATTACK') &&
      v.looks(b.target) !== null
    ) {
      const there = v.position(b.target);
      // Hunting them from further off (`hunt.ts`): on its way; the rush begins within its reach.
      if (there && outOfLight(b, v, there) && Math.hypot(there.x - me.x, there.z - me.z) > reach)
        continue;
      if (there && outOfLight(b, v, there)) {
        const held = stage?.holds(b.target, v.tick) ?? false;
        b.rushWaits =
          (held && Math.hypot(there.x - me.x, there.z - me.z) > HUSH_HOLDS_BEYOND) ||
          waitsBehind(b, v, all, b.target, there, me, stage);
        if (b.rushSpent !== b.target)
          b.rushOn = {
            eid: b.target,
            struck: false,
            ended: false,
            home: null,
          };
        continue;
      }
    }
    // A rush out of the dark is at a player, whoever is nearer (#482: not their dog); at anyone
    // else only when no player is out within its reach.
    let best: Candidate | null = null;
    let bestGap = reach;
    let player = false;
    for (const f of fighters) {
      if (!mayStrike(b, f.eid) || !outOfLight(b, v, f)) continue;
      const gap = Math.hypot(f.x - me.x, f.z - me.z);
      const isPlayer = v.looks(f.eid) !== null;
      if ((isPlayer && !player) || (isPlayer === player && gap <= bestGap)) {
        best = f;
        bestGap = gap;
        player = isPlayer;
      }
    }
    if (!best) continue;
    // Already after someone else out of the light, and no player to rush: on with that.
    if (!player && b.target !== null && (b.state === 'CHASE' || b.state === 'ATTACK')) {
      const there = v.position(b.target);
      if (there && outOfLight(b, v, there)) continue;
    }
    if (stage?.holds(best.eid, v.tick) && bestGap > HUSH_HOLDS_BEYOND) {
      b.rushWaits = true;
      continue;
    }
    if (player && waitsBehind(b, v, all, best.eid, best, me, stage)) {
      b.rushWaits = true;
      continue;
    }
    b.awareness.set(best.eid, Math.max(b.awareness.get(best.eid) ?? 0, alert));
    b.seenAt = v.tick;
    b.lastKnown = { x: best.x, z: best.z };
    b.lastKnownAt = v.tick;
    chase(b, best.eid);
    if (player && b.rushSpent !== best.eid)
      b.rushOn = {
        eid: best.eid,
        struck: false,
        ended: false,
        home: null,
      };
  }
}
