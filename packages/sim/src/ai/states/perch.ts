import { goTo, mostAware, type AiState, type Brain, type AiView } from '../brain';

/** Within this of its perch, metres, a flier sits on it. */
export const PERCH_REACHED = 0.3;

/**
 * A flier (#47) on its perch in the canopy, or flying to it: it sits still and watches the ground.
 * Once its rest is over, someone it is alert to within its `diveRadius` across the ground (below
 * it, near enough) gets a dive.
 */
export const perch: AiState = {
  name: 'PERCH',
  enter(b, v) {
    goTo(b, null, 'STOP');
    b.target = null;
    b.perch ??= v.perchFor(b);
  },
  tick(b, v) {
    const flight = b.def.flight;
    if (!flight) return 'IDLE';
    b.perch ??= v.perchFor(b);
    const me = v.position(b.eid);
    if (!me) return undefined;
    const sitting =
      Math.hypot(me.x - b.perch.x, me.y - b.perch.y, me.z - b.perch.z) <= PERCH_REACHED;
    b.flyTo = b.perch;
    b.flySpeed = flight.flySpeed;
    if (!sitting || v.tick < b.diveReadyAt) return undefined;
    const prey = below(b, v, me);
    if (prey === null) return undefined;
    b.target = prey;
    return 'DIVE';
  },
};

/** The one it is most alert to, if alert enough and within its dive radius across the ground. */
function below(b: Brain, v: AiView, me: { x: number; z: number }): number | null {
  const top = mostAware(b, v);
  if (!top || top.awareness < v.config.alertAwareness) return null;
  const at = v.position(top.eid);
  if (!at || !v.targetable(top.eid)) return null;
  const radius = b.def.flight?.diveRadius ?? 0;
  if (Math.hypot(at.x - me.x, at.z - me.z) > radius) return null;
  // Nor into the camp fire's keep-out (#52).
  if (insideFire(b, v, at)) return null;
  // Never down into light it shuns: whoever stands by a fire is safe from it.
  return v.shuns(b, { x: at.x, y: at.y + 1, z: at.z }) ? null : top.eid;
}

/** Points a brain at a perch to climb back to: another one if it can, so it does not sit still. */
export function nextPerch(b: Brain, v: AiView): void {
  b.perch = v.perchFor(b, b.perch);
}

/** Whether `at` is inside the camp fire's keep-out for `b` (#52). */
export function insideFire(b: Brain, v: AiView, at: { x: number; z: number }): boolean {
  const out = v.keepOut(b);
  return out !== null && Math.hypot(at.x - out.x, at.z - out.z) < out.r;
}
