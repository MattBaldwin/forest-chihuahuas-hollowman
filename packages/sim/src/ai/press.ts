import { goTo, type AiView, type Brain } from './brain';

/** An enemy without a place keeps its target this far out of its own reach (m) ... */
const STAND_OFF = 0.9;
/** ... give or take this, before it steps in or back rather than round. */
const SLACK = 0.35;
/** Further out than this it runs to catch up (m). */
const LEFT_BEHIND = 1;
/** It goes for a spot this far round from where it is, as seen from the target (rad). */
const ROUND = 0.6;

/** How far from its target's body an enemy without a place keeps (m). */
export const pressAt = (b: Brain, v: AiView): number => v.attackReach(b) + STAND_OFF;

/**
 * An enemy whose turn to strike it is not (#372) stays a threat: at the edge of its reach, facing
 * its target, it goes round it, away from whoever is nearest to it on the ring, so that they
 * come from every side and never queue. It backs off from a target that comes at it, and keeps up
 * with one that leaves. False: by the camp fire there is no room to (#52), which has its own rule.
 */
export function press(b: Brain, v: AiView, target: number): boolean {
  const me = v.position(b.eid);
  const at = v.position(target);
  if (!me || !at) return true;
  b.face = { x: at.x, z: at.z };
  const d = Math.hypot(me.x - at.x, me.z - at.z);
  const ring = pressAt(b, v) + d - v.toBody(b.eid, target);
  const angle = Math.atan2(me.z - at.z, me.x - at.x);
  const off = d - ring;
  const pace = off > LEFT_BEHIND ? 'RUN' : 'WALK';
  const spot = (by: number) => ({
    x: at.x + Math.cos(angle + by) * ring,
    z: at.z + Math.sin(angle + by) * ring,
  });
  const out = v.keepOut(b);
  const barred = (to: { x: number; z: number }) =>
    out !== null && Math.hypot(to.x - out.x, to.z - out.z) < out.r;
  if (Math.abs(off) <= SLACK || off < 0) {
    // On the ring, or too near: round it, the way that leads away from the nearest beside it.
    const way = v.crowdedFrom(b, target, angle);
    for (const by of [ROUND * way, -ROUND * way]) {
      const to = spot(by);
      if (barred(to) || !v.walkable(b, to)) continue;
      goTo(b, to, pace);
      return true;
    }
  }
  const to = spot(0);
  // The fire, or light it avoids beside it, leaves no room.
  if (barred(to) || (out !== null && v.tooBright(b, to))) return false;
  goTo(b, v.walkable(b, to) ? to : null, v.walkable(b, to) ? pace : 'STOP');
  return true;
}
