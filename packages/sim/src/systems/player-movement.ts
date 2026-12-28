import { query } from 'bitecs';
import { isLit } from '../light/lights';
import { neutralModifiers } from '../combat/combat';
import { PLAYER_HEIGHT } from '../combat/bodies';
import { crouchedHeight, facingFor, stepMover } from '../movement';
import { defineSystem } from './types';

/**
 * Turns each player's current input command into look direction, body facing, horizontal
 * velocity, jumps, stamina and a movement mode, as changed by the player's stats and combat
 * action (`Combat.moves`, from combat-control). Runs before physics; the
 * character motor then moves the capsule by the resulting velocity.
 *
 * `Look.yaw` is the camera's yaw, straight from the command. `Transform.yaw` is the body's
 * facing: it turns towards the direction of travel, or to the aim during combat (ADR 0053). Standing
 * with a light on it turns to the look (ADR 0092).
 */
export const playerMovementSystem = defineSystem({
  name: 'player-movement',
  stage: 'PRE_PHYSICS',
  order: 0,
  setup: () => (ctx) => {
    const { PlayerInput, Transform, Velocity, CharacterBody, Look, Mover, Stamina, Combat } = ctx.c;
    const { Hitbox } = ctx.c;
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
      }
      const result = stepMover(
        {
          yaw: Transform.yaw[eid] as number,
          lit: isLit(ctx.c, eid),
          viewHeld: Mover.viewHeld[eid],
          vx: Velocity.x[eid] as number,
          vy: Velocity.y[eid] as number,
          vz: Velocity.z[eid] as number,
          grounded: CharacterBody.grounded[eid] as boolean,
          stamina: Stamina.current[eid] as number,
          sinceDrain: Stamina.sinceDrain[eid] as number,
          exhausted: Stamina.exhausted[eid] as boolean,
          prevButtons: Mover.prevButtons[eid] as number,
          low: Mover.low[eid] ?? 0,
          cramped: Mover.cramped[eid] ?? false,
        },
        cmd,
        config,
        ctx.dt,
        // Set by combat-control this tick (stats, attacking, blocking, dodging).
        Combat.moves[eid] ?? neutralModifiers(Stamina.max[eid] ?? config.staminaMax),
        facingFor(Combat.state[eid]),
      );
      Transform.yaw[eid] = result.yaw;
      Mover.viewHeld[eid] = result.viewHeld;
      Velocity.x[eid] = result.vx;
      Velocity.y[eid] = result.vy;
      Velocity.z[eid] = result.vz;
      CharacterBody.grounded[eid] = result.grounded;
      Stamina.current[eid] = result.stamina;
      Stamina.sinceDrain[eid] = result.sinceDrain;
      Stamina.exhausted[eid] = result.exhausted;
      Mover.prevButtons[eid] = result.prevButtons;
      Mover.mode[eid] = result.mode;
      Mover.low[eid] = result.low;
      // What is hit, what is looked for and what has to fit are one height (#333).
      const height = crouchedHeight(PLAYER_HEIGHT, result.low, config);
      Hitbox.height[eid] = height;
      ctx.physics.setCharacterHeight(eid, height);
    }
  },
});
