import { arrived, goTo, type AiState, type AiView, type Brain } from '../brain';

/**
 * A thief (#50) with an item runs for the darkest spot it can find well away from the cache it
 * robbed (`fleeFrom`, set by `STEAL`), and is gone with it once there. Caught on the way (touched,
 * or hit), it drops the item and flees instead (the runtime).
 */
export const escape: AiState = {
  name: 'ESCAPE',
  enter(b, v) {
    b.face = null;
    b.target = null;
    pickHideout(b, v);
  },
  tick(b, v) {
    if (b.carrying === null) return 'IDLE';
    if (b.goal && arrived(b, v)) {
      // Gone only once well away from where it robbed; short of that, it keeps running.
      if (farEnough(b, v)) {
        v.depart(b);
        return undefined;
      }
      b.goal = null;
    }
    if (!b.goal || b.blocked) pickHideout(b, v);
    return undefined;
  },
};

function escapeDistance(b: Brain, v: AiView): number {
  return b.def.ai.thief?.escapeDistance ?? v.config.fleeDistance;
}

function farEnough(b: Brain, v: AiView): boolean {
  const me = v.position(b.eid);
  const from = b.robbedAt ?? b.fleeFrom;
  if (!me || !from) return true;
  return Math.hypot(me.x - from.x, me.z - from.z) >= escapeDistance(b, v) - 1e-6;
}

function pickHideout(b: Brain, v: AiView): void {
  const me = v.position(b.eid);
  if (!me) return;
  const from = b.robbedAt ?? b.fleeFrom ?? { x: me.x, z: me.z };
  const distance = escapeDistance(b, v);
  const hideout = v.hideout(b, from, distance);
  if (hideout) {
    goTo(b, hideout, 'RUN');
    return;
  }
  // No dark spot far enough: run straight on away from the cache, past the distance it needs.
  let dx = me.x - from.x;
  let dz = me.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) {
    const a = b.eid * 2.399963;
    dx = Math.cos(a);
    dz = Math.sin(a);
  } else {
    dx /= d;
    dz /= d;
  }
  const reach = Math.max(6, distance - d + 2);
  goTo(b, v.walkablePointNear(b, { x: me.x + dx * reach, z: me.z + dz * reach }, 4), 'RUN');
}
