import { query } from 'bitecs';
import { stepMover } from '../movement';
import { defineSystem } from './types';

/**
 * Turns each player's current input command into look direction, horizontal
 * velocity, jumps, stamina and a movement mode. Runs before physics; the
 * character motor then moves the capsule by the resulting velocity.
 */
export const playerMovementSystem = defineSystem({
  name: 'player-movement',
  stage: 'PRE_PHYSICS',
  order: 0,
  setup: () => (ctx) => {
    const { PlayerInput, Transform, Velocity, CharacterBody, Look, Mover, Stamina } = ctx.c;
    const config = ctx.config.movement;
    for (const eid of query(ctx.world, [
      PlayerInput,
      Mover,
      Look,
      Stamina,
      Velocity,
      CharacterBody,
    ])) {
      const cmd = PlayerInput.current[eid];
      if (cmd) {
        Look.yaw[eid] = cmd.yaw;
        Look.pitch[eid] = cmd.pitch;
        Transform.yaw[eid] = cmd.yaw;
      }
      const result = stepMover(
        {
          vx: Velocity.x[eid] as number,
          vy: Velocity.y[eid] as number,
          vz: Velocity.z[eid] as number,
          grounded: CharacterBody.grounded[eid] as boolean,
          stamina: Stamina.current[eid] as number,
          sinceDrain: Stamina.sinceDrain[eid] as number,
          exhausted: Stamina.exhausted[eid] as boolean,
          prevButtons: Mover.prevButtons[eid] as number,
        },
        cmd,
        config,
        ctx.dt,
      );
      Velocity.x[eid] = result.vx;
      Velocity.y[eid] = result.vy;
      Velocity.z[eid] = result.vz;
      CharacterBody.grounded[eid] = result.grounded;
      Stamina.current[eid] = result.stamina;
      Stamina.sinceDrain[eid] = result.sinceDrain;
      Stamina.exhausted[eid] = result.exhausted;
      Mover.prevButtons[eid] = result.prevButtons;
      Mover.mode[eid] = result.mode;
    }
  },
});
