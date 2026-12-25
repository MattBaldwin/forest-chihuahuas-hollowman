import { arrived, goTo, type AiState, type AiView, type Brain } from '../brain';

/**
 * Runs from what it fears (a threat when badly hurt, or light it avoids) to a walkable spot the
 * far side, then settles once it is far enough.
 */
export const flee: AiState = {
  name: 'FLEE',
  enter(b, v) {
    b.face = null;
    pickRefuge(b, v);
  },
  tick(b, v) {
    const me = v.position(b.eid);
    const from = b.fleeFrom;
    if (!me || !from) return 'IDLE';
    const away = Math.hypot(me.x - from.x, me.z - from.z);
    if (away >= v.config.fleeDistance && b.lit < lightLimit(b)) {
      b.fleeFrom = null;
      b.target = null;
      b.awareness.clear();
      return 'IDLE';
    }
    if (!b.goal || b.blocked || arrived(b, v)) pickRefuge(b, v);
    return undefined;
  },
};

/** The light level it flees from (AVOID), or above any level (other responses). */
function lightLimit(b: Brain): number {
  return b.def.light.kind === 'AVOID' ? b.def.light.threshold : Number.POSITIVE_INFINITY;
}

function pickRefuge(b: Brain, v: AiView): void {
  const me = v.position(b.eid);
  const from = b.fleeFrom;
  if (!me || !from) {
    goTo(b, null, 'STOP');
    return;
  }
  let dx = me.x - from.x;
  let dz = me.z - from.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) {
    const a = v.rng.next() * 2 * Math.PI;
    dx = Math.cos(a);
    dz = Math.sin(a);
  } else {
    dx /= len;
    dz /= len;
  }
  const reach = v.config.fleeDistance * 0.6;
  const spot = { x: me.x + dx * reach, z: me.z + dz * reach };
  goTo(b, v.walkablePointNear(b, spot, 4) ?? spot, 'RUN');
}
