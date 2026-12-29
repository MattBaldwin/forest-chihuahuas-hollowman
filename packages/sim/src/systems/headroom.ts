import { query } from 'bitecs';
import { crouchTicks } from '../movement';
import { defineSystem } from './types';

/**
 * Whether a crouched player has room to stand up (#333): under something low the crouch holds
 * itself, and ends by itself once there is room. Runs before everything that asks what the player
 * may do this tick. One of the `MOVEMENT_SYSTEMS`: it reads only the static world and the player.
 */
export const headroomSystem = defineSystem({
  name: 'headroom',
  stage: 'PRE_PHYSICS',
  order: -20,
  setup: () => (ctx) => {
    const { Mover, Transform } = ctx.c;
    const config = ctx.config.movement;
    for (const eid of query(ctx.world, [Mover, Transform])) {
      const low = Mover.low[eid];
      if (low === 0) {
        Mover.cramped[eid] = false;
        continue;
      }
      const feet = {
        x: Transform.x[eid] as number,
        y: Transform.y[eid] as number,
        z: Transform.z[eid] as number,
      };
      const cramped = ctx.physics.cramped(feet, config.crouchHeight);
      Mover.cramped[eid] = cramped;
      // Nobody said how far down (a rejoin): down if it has to be, else standing.
      if (low === undefined) Mover.low[eid] = cramped ? crouchTicks(config) : 0;
    }
  },
});
