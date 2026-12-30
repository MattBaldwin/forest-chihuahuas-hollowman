import { goTo, type AiState } from '../brain';

/**
 * A crew member (#465) keeps beside its leader: at its own place round them (behind and to a side,
 * out of their way), within `follow.radius`. Further than that it walks back, and runs once further
 * than `follow.runBeyond`; near enough, it stands and watches what its leader watches.
 */
export const follow: AiState = {
  name: 'FOLLOW',
  enter(b) {
    b.target = null;
    goTo(b, null, 'STOP');
  },
  tick(b, v) {
    const f = b.follow;
    const lead = b.leader === null ? null : v.position(b.leader);
    const me = v.position(b.eid);
    if (!f || !lead || !me) {
      goTo(b, null, 'STOP');
      return undefined;
    }
    const gap = Math.hypot(lead.x - me.x, lead.z - me.z);
    const place = placeBy(lead, v.yaw(b.leader as number), f);
    if (gap <= f.radius && !(b.goal && b.pace !== 'STOP')) {
      goTo(b, null, 'STOP');
      b.face = null;
      return undefined;
    }
    // On its way it goes all the way to its place, not just back inside the radius.
    if (Math.hypot(place.x - me.x, place.z - me.z) <= v.config.arriveDistance) {
      goTo(b, null, 'STOP');
      return undefined;
    }
    goTo(b, place, gap > f.runBeyond ? 'RUN' : 'WALK');
    return undefined;
  },
};

/** Where a member stands round its leader: `slot` radians from behind them, at 0.6 of the radius. */
export function placeBy(
  lead: { x: number; z: number },
  yaw: number,
  f: { radius: number; slot: number },
): { x: number; z: number } {
  // Facing yaw looks along (-sin yaw, -cos yaw): behind is (sin yaw, cos yaw).
  const a = yaw + f.slot;
  const r = f.radius * 0.6;
  return { x: lead.x + Math.sin(a) * r, z: lead.z + Math.cos(a) * r };
}
