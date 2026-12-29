import { hasComponent, query } from 'bitecs';
import { GRAVITY } from '../physics/physics-world';
import { defineSystem } from './types';

/** Fall speed cap (m/s). */
export const TERMINAL_VELOCITY = 50;

/**
 * Resting bodies (#381). A body that is not a player's, stands on the ground, wants no move and
 * whose last move left it where it was, is at rest: the controller would only put it back where
 * it is, so the motor skips it (the controller's sweeps were most of a night's tick).
 */
export const REST = {
  /** Every this many ticks a resting body moves anyway, staggered by entity id (a backstop). */
  recheckTicks: 10,
  /** A player's capsule this close, m, beyond the two radii, wakes a resting body. */
  near: 0.7,
} as const;

/**
 * Moves every character body through the kinematic controller: applies gravity
 * to Velocity.y, asks the controller to move by Velocity × dt (resolving walls,
 * slopes and steps), and writes the result back to Transform and CharacterBody.
 * Horizontal velocity is set earlier in the tick by the movement system (#11).
 *
 * Bodies at rest are skipped (`REST`). Players never rest: they keep the shared, predicted path.
 * A resting body moves again the tick any of these happens:
 * - it wants a move (horizontal velocity, set by its AI or a shove) or has vertical speed;
 * - its position was written by anything but this system (a teleport or placement);
 * - it is not grounded;
 * - the static world changed anywhere (`PhysicsWorld.staticEpoch`: a collider added or removed);
 * - a player's capsule comes near it (players' capsules are the only bodies a non-player's move
 *   collides with: enemies' capsules stop no character's move, #44);
 * - its recheck tick comes round (every `REST.recheckTicks`, staggered by entity id).
 * All of it is sim state and the tick: no clock, the same on every run.
 */
export const characterMotorSystem = defineSystem({
  name: 'character-motor',
  stage: 'PHYSICS',
  order: 0,
  setup: () => {
    /** Where each resting body was left, and the static world it rested in. */
    const resting = new Map<number, { x: number; y: number; z: number; epoch: number }>();
    const players: { x: number; z: number; r: number }[] = [];
    /** The static world at this system's last run: a collider added since is in no query yet. */
    let seen = -1;
    return (ctx) => {
      const epoch = ctx.physics.staticEpoch;
      // Queries meet a new collider only from the next physics step on. A body moved before that
      // has not been tried against it, so nothing comes to rest on the tick of a change.
      const settled = epoch === seen;
      seen = epoch;
      const { Transform, Velocity, CharacterBody, PlayerInput } = ctx.c;
      const bodies = query(ctx.world, [CharacterBody, Transform, Velocity]);
      players.length = 0;
      for (const eid of bodies) {
        if (!hasComponent(ctx.world, eid, PlayerInput)) continue;
        players.push({
          x: Transform.x[eid] as number,
          z: Transform.z[eid] as number,
          r: ctx.physics.characterRadius(eid) ?? 0,
        });
      }
      for (const eid of bodies) {
        const player = hasComponent(ctx.world, eid, PlayerInput);
        const x = Transform.x[eid] as number;
        const y = Transform.y[eid] as number;
        const z = Transform.z[eid] as number;
        const vx = Velocity.x[eid] as number;
        const vz = Velocity.z[eid] as number;
        const wantsNone = vx === 0 && vz === 0 && (Velocity.y[eid] as number) === 0;
        const grounded = Boolean(CharacterBody.grounded[eid]);
        const rest = resting.get(eid);
        if (
          rest &&
          ctx.physics.restBodies &&
          wantsNone &&
          grounded &&
          rest.x === x &&
          rest.y === y &&
          rest.z === z &&
          rest.epoch === epoch &&
          (ctx.tick + eid) % REST.recheckTicks !== 0 &&
          !nearPlayer(x, z, ctx.physics.characterRadius(eid) ?? 0, players)
        ) {
          continue; // at rest: the controller would leave it here
        }
        resting.delete(eid);
        let vy = (Velocity.y[eid] as number) + GRAVITY * ctx.dt;
        if (vy < -TERMINAL_VELOCITY) vy = -TERMINAL_VELOCITY;
        const result = ctx.physics.moveCharacter(
          eid,
          { x: vx * ctx.dt, y: vy * ctx.dt, z: vz * ctx.dt },
          grounded,
        );
        Transform.x[eid] = result.x;
        Transform.y[eid] = result.y;
        Transform.z[eid] = result.z;
        CharacterBody.grounded[eid] = result.grounded;
        // Landing (or standing) cancels downward speed; jumping (vy > 0) keeps its impulse.
        Velocity.y[eid] = result.grounded && vy < 0 ? 0 : vy;
        if (
          !player &&
          settled &&
          wantsNone &&
          grounded &&
          result.grounded &&
          Transform.x[eid] === x &&
          Transform.y[eid] === y &&
          Transform.z[eid] === z
        ) {
          // Its move left it exactly where it was: the controller, asked again with nothing
          // changed, gives the same answer, so skipping it changes nothing at all.
          resting.set(eid, { x, y, z, epoch });
        }
      }
      // A body gone (or no longer a character) leaves no rest behind for a reused id.
      if (resting.size > bodies.length) {
        for (const eid of resting.keys()) {
          if (!hasComponent(ctx.world, eid, CharacterBody)) resting.delete(eid);
        }
      }
    };
  },
});

function nearPlayer(
  x: number,
  z: number,
  r: number,
  players: readonly { x: number; z: number; r: number }[],
): boolean {
  for (const p of players) {
    const reach = r + p.r + REST.near;
    const dx = p.x - x;
    const dz = p.z - z;
    if (dx * dx + dz * dz < reach * reach) return true;
  }
  return false;
}

/** Steps the Rapier world after all character moves (updates kinematic bodies and queries). */
export const physicsStepSystem = defineSystem({
  name: 'physics-step',
  stage: 'PHYSICS',
  order: 100,
  setup: () => (ctx) => ctx.physics.step(),
});
