import { query } from 'bitecs';
import { GRAVITY } from '../physics/physics-world';
import { defineSystem } from './types';

/** Fall speed cap (m/s). */
export const TERMINAL_VELOCITY = 50;

/**
 * Moves every character body through the kinematic controller: applies gravity
 * to Velocity.y, asks the controller to move by Velocity × dt (resolving walls,
 * slopes and steps), and writes the result back to Transform and CharacterBody.
 * Horizontal velocity is set earlier in the tick by the movement system (#11).
 */
export const characterMotorSystem = defineSystem({
  name: 'character-motor',
  stage: 'PHYSICS',
  order: 0,
  setup: () => (ctx) => {
    const { Transform, Velocity, CharacterBody } = ctx.c;
    for (const eid of query(ctx.world, [CharacterBody, Transform, Velocity])) {
      let vy = (Velocity.y[eid] as number) + GRAVITY * ctx.dt;
      if (vy < -TERMINAL_VELOCITY) vy = -TERMINAL_VELOCITY;
      const result = ctx.physics.moveCharacter(
        eid,
        {
          x: (Velocity.x[eid] as number) * ctx.dt,
          y: vy * ctx.dt,
          z: (Velocity.z[eid] as number) * ctx.dt,
        },
        Boolean(CharacterBody.grounded[eid]),
      );
      Transform.x[eid] = result.x;
      Transform.y[eid] = result.y;
      Transform.z[eid] = result.z;
      CharacterBody.grounded[eid] = result.grounded;
      // Landing (or standing) cancels downward speed; jumping (vy > 0) keeps its impulse.
      Velocity.y[eid] = result.grounded && vy < 0 ? 0 : vy;
    }
  },
});

/** Steps the Rapier world after all character moves (updates kinematic bodies and queries). */
export const physicsStepSystem = defineSystem({
  name: 'physics-step',
  stage: 'PHYSICS',
  order: 100,
  setup: () => (ctx) => ctx.physics.step(),
});
