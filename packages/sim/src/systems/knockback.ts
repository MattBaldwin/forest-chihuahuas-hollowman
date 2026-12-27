import { hasComponent, query } from 'bitecs';
import { defineSystem } from './types';

/** How a push of 1 m is spent, tick by tick: most of it at once, then easing out. */
const SHARES = [0.45, 0.3, 0.17, 0.08];
/** A push longer than `LONG` (m) takes the body steps to give: it is spent over twice as long. */
const LONG = 0.5;
const LONG_SHARES = [0.2, 0.19, 0.17, 0.14, 0.11, 0.09, 0.06, 0.04];

/**
 * Carries out the pushes landed blows gave (#310, `AttackMove.knockback`): over a few ticks the
 * struck body gives ground along the blow. It goes through the body's own motor, so a wall, a
 * step or a slope stops it as it stops a walk. Runs after whatever steers the body this tick, and
 * adds to it.
 *
 * Players are not pushed: their motion is predicted, and only the authority knows who was hit.
 */
export const knockbackSystem = defineSystem({
  name: 'knockback',
  stage: 'PRE_PHYSICS',
  order: 100,
  setup: () => (ctx) => {
    const { Combat, Transform, Velocity, CharacterBody } = ctx.c;
    for (const eid of query(ctx.world, [Combat, Transform])) {
      const push = Combat.push[eid];
      if (!push) continue;
      const shares = Math.hypot(push.x, push.z) > LONG ? LONG_SHARES : SHARES;
      const share = shares[push.ticks];
      if (share === undefined) {
        Combat.push[eid] = null;
        continue;
      }
      push.ticks++;
      if (hasComponent(ctx.world, eid, CharacterBody)) {
        Velocity.x[eid] = (Velocity.x[eid] as number) + (push.x * share) / ctx.dt;
        Velocity.z[eid] = (Velocity.z[eid] as number) + (push.z * share) / ctx.dt;
      } else {
        // A scripted fighter with no body in the world stands wherever it is put.
        Transform.x[eid] = (Transform.x[eid] as number) + push.x * share;
        Transform.z[eid] = (Transform.z[eid] as number) + push.z * share;
      }
    }
  },
});
