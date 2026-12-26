import type { InputCommand } from '@fch/protocol';
import { hasComponent, query } from 'bitecs';
import {
  moveModifiers,
  stepCombat,
  type CombatInput,
  type CombatMotion,
  type MoveModifiers,
  type StaminaState,
} from '../combat/combat';
import { stepInSpeed } from '../combat/step-in';
import { effectiveStats, resolveAttack } from '../combat/weapons';
import type { CharacterStats } from '../equipment/stats';
import { forwardFromYaw } from '../movement';
import { DEFAULT_CHARACTER } from '../physics/physics-world';
import { defineSystem, type SimContext } from './types';

/** The fighter's stats as combat uses them: aggregated from equipment, or its profile. */
export function fighterStats(ctx: Pick<SimContext, 'c'>, eid: number): CharacterStats {
  const { Equipment, CombatProfile } = ctx.c;
  const stats = Equipment.stats[eid] ?? (CombatProfile.stats[eid] as CharacterStats);
  return effectiveStats(stats);
}

/** The deepest drop a step in goes down (m), and how far past the body's edge it looks. */
const STEP_DROP = 0.5;
const STEP_LOOK = 0.1;

/**
 * The step a player's attack takes towards its target (#310): as fast as the move allows, along the
 * aim. Walls and bodies stop it as they stop a walk; a drop or deep water ahead stops it here.
 * Everything it reads (the command, the player's own state, the ground and the water) the client has
 * too, so it is predicted exactly.
 */
function stepIn(
  ctx: SimContext,
  eid: number,
  combat: CombatMotion,
  cmd: InputCommand,
  mods: MoveModifiers,
): void {
  const speed = stepInSpeed(combat, cmd, ctx.dt);
  if (speed === null) return;
  const { Transform } = ctx.c;
  const { x: fx, z: fz } = forwardFromYaw(cmd.yaw);
  let go = speed;
  if (go > 0) {
    const ahead = go * ctx.dt + DEFAULT_CHARACTER.radius + STEP_LOOK;
    const x = (Transform.x[eid] as number) + fx * ahead;
    const z = (Transform.z[eid] as number) + fz * ahead;
    const y = Transform.y[eid] as number;
    const ground = ctx.physics.groundHeightAt(x, z, y + STEP_DROP, 2 * STEP_DROP);
    if (ground === null || ctx.deepWaterAt(x, z)) go = 0;
  }
  mods.overrideVx = fx * go;
  mods.overrideVz = fz * go;
}

/**
 * Runs each fighter's combat state machine for the tick (#39): ends finished actions, starts
 * attacks, blocks and dodges it can afford, and spends their stamina. Then it records how the
 * action changes this tick's movement (`Combat.moves`), which the movement system applies.
 *
 * Players act on their input command; other fighters on `CombatControl` (AI). Runs before
 * movement, and is one of the `MOVEMENT_SYSTEMS` that client-side prediction re-runs: it decides
 * only what the fighter itself does. What happens between fighters (hits) is `combat-hits`.
 */
export const combatControlSystem = defineSystem({
  name: 'combat-control',
  stage: 'PRE_PHYSICS',
  order: -10,
  setup: () => (ctx) => {
    const { Combat, Stamina, PlayerInput, CombatControl, CharacterBody, Equipment, Mover } = ctx.c;
    const { DamageResistance } = ctx.c;
    const config = ctx.config.combat;
    const movement = ctx.config.movement;
    for (const eid of query(ctx.world, [Combat, Stamina])) {
      const combat = Combat.state[eid];
      if (!combat) continue;
      const stats = fighterStats(ctx, eid);
      const staminaMax = stats.STAMINA_MAX;
      Stamina.max[eid] = staminaMax;
      const stamina: StaminaState = {
        current: Math.min(Stamina.current[eid] as number, staminaMax),
        exhausted: Stamina.exhausted[eid] as boolean,
        sinceDrain: Stamina.sinceDrain[eid] as number,
      };
      let input: CombatInput;
      if (hasComponent(ctx.world, eid, PlayerInput)) {
        const cmd = PlayerInput.current[eid] as InputCommand | undefined;
        input = {
          buttons: cmd?.buttons ?? 0,
          moveX: cmd?.moveX ?? 0,
          moveY: cmd?.moveY ?? 0,
          yaw: cmd?.yaw ?? (ctx.c.Transform.yaw[eid] as number),
          // The body turns to the aim during the wind-up (player-movement, ADR 0053).
          facing: ctx.c.Transform.yaw[eid] as number,
          grounded: CharacterBody.grounded[eid] ?? true,
          cramped: Mover.cramped[eid] ?? false,
        };
      } else {
        input = {
          buttons: CombatControl.buttons[eid] ?? 0,
          moveX: CombatControl.moveX[eid] ?? 0,
          moveY: CombatControl.moveY[eid] ?? 0,
          yaw: CombatControl.yaw[eid] ?? (ctx.c.Transform.yaw[eid] as number),
          grounded: CharacterBody.grounded[eid] ?? true,
        };
      }
      const weapon = hasComponent(ctx.world, eid, Equipment)
        ? ctx.weapons.forItem(Equipment.state[eid]?.MAIN_HAND?.itemId)
        : ctx.weapons.forMoveset(
            ctx.c.CombatProfile.moveset[eid] as string,
            ctx.c.CombatProfile.attackSpeed[eid] as number,
          );
      const before = combat.action;
      stepCombat(
        combat,
        input,
        stamina,
        (kind, step) => resolveAttack(kind, weapon, stats, step),
        config,
      );
      if (combat.action !== before || combat.elapsed === 0) Combat.struck[eid] = [];
      const mods = moveModifiers(combat, config, staminaMax, stats.MOVE_SPEED);
      const cmd = hasComponent(ctx.world, eid, PlayerInput)
        ? (PlayerInput.current[eid] as InputCommand | undefined)
        : undefined;
      if (cmd) stepIn(ctx, eid, combat, cmd, mods);
      Combat.moves[eid] = mods;

      // Fighters without a mover (AI) regenerate here; movers do it in `stepMover`.
      if (!hasComponent(ctx.world, eid, Mover)) {
        stamina.sinceDrain += ctx.dt;
        if (stamina.sinceDrain >= movement.staminaRegenDelay) {
          const regen = movement.staminaRegenPerSecond * mods.regenFactor * ctx.dt;
          stamina.current = Math.min(staminaMax, stamina.current + regen);
        }
        if (stamina.exhausted && stamina.current >= movement.sprintRestartStamina) {
          stamina.exhausted = false;
        }
      }
      Stamina.current[eid] = stamina.current;
      Stamina.exhausted[eid] = stamina.exhausted;
      Stamina.sinceDrain[eid] = stamina.sinceDrain;
      if (hasComponent(ctx.world, eid, Equipment)) {
        DamageResistance.armor[eid] = stats.ARMOR;
      }
    }
  },
});
