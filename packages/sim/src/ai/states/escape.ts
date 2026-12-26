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
      v.depart(b);
      return undefined;
    }
    if (!b.goal || b.blocked) pickHideout(b, v);
    return undefined;
  },
};

function pickHideout(b: Brain, v: AiView): void {
  const me = v.position(b.eid);
  if (!me) return;
  const from = b.fleeFrom ?? { x: me.x, z: me.z };
  const distance = b.def.ai.thief?.escapeDistance ?? v.config.fleeDistance;
  goTo(b, v.hideout(b, from, distance) ?? v.walkablePointNear(b, { x: me.x, z: me.z }, 6), 'RUN');
}
