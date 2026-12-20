/**
 * Player movement rules, as pure functions so client-side prediction (#17) can
 * re-run them on replayed inputs and reach the same result as the server.
 */
import { hasButton, type InputCommand, type MovementMode } from '@fch/protocol';
import type { MoveModifiers } from './combat/combat';

/** Tunable movement numbers. Systems read these; they never hard-code speeds. */
export interface MovementConfig {
  /** Metres per second. */
  walkSpeed: number;
  sprintSpeed: number;
  crouchSpeed: number;
  /** Backwards and sideways movement is scaled by this (sprint only applies going forward). */
  backpedalFactor: number;
  /** How fast horizontal velocity approaches the target (m/s²). */
  groundAcceleration: number;
  groundDeceleration: number;
  airAcceleration: number;
  /** Initial upward speed of a jump (m/s). */
  jumpSpeed: number;
  /** Stamina pool with nothing equipped (the STAMINA_MAX stat's base). */
  staminaMax: number;
  sprintDrainPerSecond: number;
  staminaRegenPerSecond: number;
  /** Seconds after sprinting stops before stamina regenerates. */
  staminaRegenDelay: number;
  /** Stamina needed to start sprinting again after running dry. */
  sprintRestartStamina: number;
}

export const DEFAULT_MOVEMENT: MovementConfig = {
  walkSpeed: 3.6,
  sprintSpeed: 6.4,
  crouchSpeed: 1.7,
  backpedalFactor: 0.7,
  groundAcceleration: 40,
  groundDeceleration: 50,
  airAcceleration: 8,
  jumpSpeed: 6.5,
  staminaMax: 100,
  sprintDrainPerSecond: 18,
  staminaRegenPerSecond: 14,
  staminaRegenDelay: 1,
  sprintRestartStamina: 20,
};

export interface MoverState {
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  stamina: number;
  /** Seconds since stamina was last drained. */
  sinceDrain: number;
  /** Set when stamina hits zero; cleared once it recovers to `sprintRestartStamina`. */
  exhausted: boolean;
  /** Buttons of the previously applied command, for press (edge) detection. */
  prevButtons: number;
}

export interface MoverResult extends MoverState {
  mode: MovementMode;
}

/**
 * Unit forward vector for a yaw. Yaw 0 faces -Z (Three.js camera convention);
 * positive yaw turns left (counter-clockwise seen from above).
 */
export function forwardFromYaw(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

/** Unit right vector for a yaw. */
export function rightFromYaw(yaw: number): { x: number; z: number } {
  return { x: Math.cos(yaw), z: -Math.sin(yaw) };
}

function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(current + maxDelta, target);
  return Math.max(current - maxDelta, target);
}

/**
 * Apply one input command for one tick. Pure: same inputs, same outputs. `mods` carries what the
 * mover's stats and combat action change this tick (#39): speed (MOVE_SPEED, attacking,
 * blocking), whether it may sprint or jump, regeneration, the stamina pool, and a dodge's fixed
 * velocity. Without it, the mover is unarmed and free.
 */
export function stepMover(
  state: MoverState,
  cmd: InputCommand | undefined,
  config: MovementConfig,
  dt: number,
  mods?: MoveModifiers,
): MoverResult {
  const staminaMax = mods?.staminaMax ?? config.staminaMax;
  const speedFactor = mods?.speedFactor ?? 1;
  const buttons = cmd?.buttons ?? 0;
  const moveX = cmd?.moveX ?? 0;
  const moveY = cmd?.moveY ?? 0;
  const yaw = cmd?.yaw ?? 0;
  const moving = moveX !== 0 || moveY !== 0;
  const crouching = hasButton(buttons, 'CROUCH');

  // Stamina and sprint.
  let { stamina, sinceDrain, exhausted } = state;
  const wantsSprint =
    hasButton(buttons, 'SPRINT') &&
    moveY > 0 &&
    !crouching &&
    state.grounded &&
    (mods?.canSprint ?? true);
  const sprinting = wantsSprint && !exhausted && stamina > 0;
  if (sprinting) {
    stamina = Math.max(0, stamina - config.sprintDrainPerSecond * dt);
    sinceDrain = 0;
    if (stamina === 0) exhausted = true;
  } else {
    sinceDrain += dt;
    if (sinceDrain >= config.staminaRegenDelay) {
      const regen = config.staminaRegenPerSecond * (mods?.regenFactor ?? 1) * dt;
      stamina = Math.min(staminaMax, stamina + regen);
    }
    if (exhausted && stamina >= config.sprintRestartStamina) exhausted = false;
  }

  // Target horizontal velocity, relative to the look yaw.
  const speed =
    (crouching ? config.crouchSpeed : sprinting ? config.sprintSpeed : config.walkSpeed) *
    speedFactor;
  const fwd = forwardFromYaw(yaw);
  const right = rightFromYaw(yaw);
  const forwardAmount = moveY > 0 ? moveY : moveY * config.backpedalFactor;
  const strafeAmount = moveX * config.backpedalFactor;
  let tx = (fwd.x * forwardAmount + right.x * strafeAmount) * speed;
  let tz = (fwd.z * forwardAmount + right.z * strafeAmount) * speed;
  const tLen = Math.hypot(tx, tz);
  if (tLen > speed) {
    tx = (tx / tLen) * speed;
    tz = (tz / tLen) * speed;
  }

  const accel = state.grounded
    ? moving
      ? config.groundAcceleration
      : config.groundDeceleration
    : config.airAcceleration;
  const overriding = mods?.overrideVx != null && mods.overrideVz != null && state.grounded;
  const vx = overriding ? (mods.overrideVx as number) : approach(state.vx, tx, accel * dt);
  const vz = overriding ? (mods.overrideVz as number) : approach(state.vz, tz, accel * dt);

  // Jump on the press edge only, and only from the ground.
  let vy = state.vy;
  const jumpPressed = hasButton(buttons, 'JUMP') && !hasButton(state.prevButtons, 'JUMP');
  let grounded = state.grounded;
  if (jumpPressed && grounded && !crouching && (mods?.canJump ?? true)) {
    vy = config.jumpSpeed;
    grounded = false;
  }

  const horizontal = Math.hypot(vx, vz);
  const mode: MovementMode = !grounded
    ? 'AIRBORNE'
    : crouching
      ? 'CROUCH'
      : sprinting && horizontal > config.walkSpeed * 0.5
        ? 'SPRINT'
        : horizontal > 0.2
          ? 'WALK'
          : 'IDLE';

  return { vx, vy, vz, grounded, stamina, sinceDrain, exhausted, prevButtons: buttons, mode };
}
