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
): void {
  for (const b of brains) {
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
    b.siegeNear = near && process.env.NONEAR !== '1' ? { x: near.x, z: near.z } : null;
    const reach = b.def.ai.rushOutOfLight;
    if (reach <= 0) continue;
    // After someone out of the light already: on with it.
    if (b.target !== null && (b.state === 'CHASE' || b.state === 'ATTACK')) {
      const there = v.position(b.target);
      if (there && outOfLight(b, v, there)) continue;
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
    b.awareness.set(best.eid, Math.max(b.awareness.get(best.eid) ?? 0, alert));
    b.seenAt = v.tick;
    b.lastKnown = { x: best.x, z: best.z };
    b.lastKnownAt = v.tick;
    chase(b, best.eid);
  }
}
