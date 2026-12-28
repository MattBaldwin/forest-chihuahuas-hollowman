/**
 * Player movement rules, as pure functions so client-side prediction (#17) can
 * re-run them on replayed inputs and reach the same result as the server.
 */
import { hasButton, type InputCommand, type MovementMode } from '@fch/protocol';
import { msToTicks, type CombatMotion, type MoveModifiers } from './combat/combat';

/** Tunable movement numbers. Systems read these; they never hard-code speeds. */
export interface MovementConfig {
  /** Metres per second. */
  walkSpeed: number;
  sprintSpeed: number;
  crouchSpeed: number;
  /** Height of a crouched player (m): what is hit, seen, and has to fit under things (#333). */
  crouchHeight: number;
  /** How long going all the way down, or up, takes (ms). */
  crouchMs: number;
  /**
   * In strafe mode (ADR 0053), backwards and sideways movement is scaled by this, and sprint only
   * applies going forward. Turn-to-move never slows any direction.
   */
  backpedalFactor: number;
  /** How fast the body turns towards the direction of travel (rad/s; turn-to-move, ADR 0053). */
  turnRate: number;
  /** How fast someone who stands with a light on comes round to where they look (rad/s, ADR 0092). */
  lookTurnRate: number;
  /** How far the view has to turn before they do (radians). */
  lookSlack: number;
  /** How fast the body turns to the camera's aim in strafe mode (rad/s): block, attack wind-up. */
  aimTurnRate: number;
  /**
   * While the body is still turning towards the direction of travel, speed is scaled by the cosine
   * of the angle left to turn, never below this: a reversal slows into the pivot rather than
   * sliding backwards, and a small correction keeps full speed.
   */
  turnMinSpeedFactor: number;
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
  // As drawn: 1.32 to 1.36 m, still and sneaking, on both bodies; down in about 0.25 s.
  crouchHeight: 1.35,
  crouchMs: 250,
  backpedalFactor: 0.7,
  // 720°/s: a quarter turn in 2.5 ticks, a reversal in 5 (agent's choice, ADR 0053).
  turnRate: (720 * Math.PI) / 180,
  // 300°/s: half way round in 0.6 s, as fast as feet can step it.
  lookTurnRate: (300 * Math.PI) / 180,
  lookSlack: (2 * Math.PI) / 180,
  // 1440°/s: the body squares up to the aim inside the fastest wind-up (150 ms).
  aimTurnRate: (1440 * Math.PI) / 180,
  turnMinSpeedFactor: 0.35,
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

/**
 * How the body faces (ADR 0053). `TURN_TO_MOVE`: it turns towards the direction of travel and
 * moves at full speed every way. `STRAFE`: it turns to the camera's aim and steps sideways and
 * backwards at `backpedalFactor` (combat). `HOLD`: it keeps its facing (a dodge, a stagger, a
 * swing that has left its wind-up). `GUARD`: it moves as in `STRAFE` and comes round to the aim at
 * the ordinary `turnRate` (out of a dodge).
 */
export type FacingMode = 'TURN_TO_MOVE' | 'STRAFE' | 'HOLD' | 'GUARD';

export interface MoverState {
  /**
   * Body facing (`Transform.yaw`). Omitted, the body takes the command's look yaw (the old
   * always-face-the-camera rule; for callers that track no facing).
   */
  yaw?: number;
  /** Carries a light that is on: standing still, the body comes round to where they look (ADR 0092). */
  lit?: boolean;
  /**
   * Where they looked as they last walked. Until the view turns from there the body keeps facing the
   * way it went; undefined once it has, and from then on the body follows the view.
   */
  viewHeld?: number | undefined;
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
  /** How far down in a crouch, ticks (0: standing). */
  low?: number;
  /** No room above to stand up: it crouches whatever the button says. */
  cramped?: boolean;
}

export interface MoverResult extends MoverState {
  /** Body facing after this tick. */
  yaw: number;
  mode: MovementMode;
  low: number;
}

/**
 * The facing rule a combat state asks for (ADR 0053). Blocking, and an attack's wind-up, face
 * the camera's aim (strafe), so a block covers what the player looks at and a swing turns to the
 * aim before it lands. Once the strike is active, and through its recovery, the body holds the
 * facing it struck along. A stagger or a defeat holds facing too, and so does a dodge until it is
 * halfway: from there it comes round to the aim, and stays on guard for a moment after (#310).
 * Otherwise the body turns to move.
 */
export function facingFor(combat: CombatMotion | undefined): FacingMode {
  if (!combat) return 'TURN_TO_MOVE';
  switch (combat.action) {
    case 'NONE':
      return combat.guardLeft > 0 ? 'GUARD' : 'TURN_TO_MOVE';
    case 'DODGE':
      return combat.elapsed * 2 < combat.duration ? 'HOLD' : 'GUARD';
    case 'BLOCK':
      return 'STRAFE';
    case 'LIGHT_ATTACK':
    case 'HEAVY_ATTACK':
      return combat.attack && combat.elapsed < combat.attack.windup ? 'STRAFE' : 'HOLD';
    default:
      return 'HOLD';
  }
}

/** How many ticks a crouch takes to go all the way down. */
export function crouchTicks(config: MovementConfig): number {
  return Math.max(1, msToTicks(config.crouchMs));
}

/** Height (m) of a player `standing` metres tall who is `low` ticks into a crouch. */
export function crouchedHeight(standing: number, low: number, config: MovementConfig): number {
  return standing - (standing - config.crouchHeight) * (low / crouchTicks(config));
}

/** The yaw whose forward vector is (x, z) (inverse of `forwardFromYaw`). */
export function yawFromDirection(x: number, z: number): number {
  return Math.atan2(-x, -z);
}

/** Signed shortest turn from `from` to `to`, in (-PI, PI]. */
export function angleDelta(from: number, to: number): number {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** Wrap an angle into (-PI, PI]. */
export function wrapAngle(a: number): number {
  return angleDelta(0, a);
}

/** Turn `from` towards `to` by at most `maxStep` radians, the short way round. */
export function turnTowards(from: number, to: number, maxStep: number): number {
  const d = angleDelta(from, to);
  if (Math.abs(d) <= maxStep) return wrapAngle(to);
  return wrapAngle(from + Math.sign(d) * maxStep);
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
  facing: FacingMode = 'TURN_TO_MOVE',
): MoverResult {
  const staminaMax = mods?.staminaMax ?? config.staminaMax;
  const speedFactor = mods?.speedFactor ?? 1;
  const buttons = cmd?.buttons ?? 0;
  const moveX = cmd?.moveX ?? 0;
  const moveY = cmd?.moveY ?? 0;
  const yaw = cmd?.yaw ?? 0;
  const moving = moveX !== 0 || moveY !== 0;
  const crouching = hasButton(buttons, 'CROUCH') || (state.cramped ?? false);
  // Strafe and hold both move relative to the look, slower backwards and sideways.
  const strafing = facing !== 'TURN_TO_MOVE';
  // How far the stick is pushed (0..1), and where it points in the world (camera-relative).
  const push = Math.min(1, Math.hypot(moveX, moveY));
  const fwd = forwardFromYaw(yaw);
  const right = rightFromYaw(yaw);
  const wishX = fwd.x * moveY + right.x * moveX;
  const wishZ = fwd.z * moveY + right.z * moveX;

  // Facing. Turn-to-move turns towards the push, strafe towards the aim; standing still (or
  // holding) keeps the last facing, so the camera can orbit freely. With a light on, though, someone
  // who stands and looks round turns after the view: the light goes where the body faces.
  const before = state.yaw ?? yaw;
  let bodyYaw = before;
  let viewHeld = state.viewHeld;
  if (moving) viewHeld = yaw;
  else if (viewHeld !== undefined && Math.abs(angleDelta(viewHeld, yaw)) > config.lookSlack)
    viewHeld = undefined;
  if (facing === 'STRAFE') {
    bodyYaw = turnTowards(before, yaw, config.aimTurnRate * dt);
  } else if (facing === 'GUARD') {
    bodyYaw = turnTowards(before, yaw, config.turnRate * dt);
  } else if (facing === 'TURN_TO_MOVE' && moving) {
    bodyYaw = turnTowards(before, yawFromDirection(wishX, wishZ), config.turnRate * dt);
  } else if (facing === 'TURN_TO_MOVE' && state.lit && cmd && viewHeld === undefined) {
    bodyYaw = turnTowards(before, yaw, config.lookTurnRate * dt);
  }

  // Stamina and sprint.
  let { stamina, sinceDrain, exhausted } = state;
  const wantsSprint =
    hasButton(buttons, 'SPRINT') &&
    // Turn-to-move sprints whichever way the stick points; strafing only forward.
    (strafing ? moveY > 0 : moving) &&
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

  // Target horizontal velocity.
  const speed =
    (crouching ? config.crouchSpeed : sprinting ? config.sprintSpeed : config.walkSpeed) *
    speedFactor;
  let tx: number;
  let tz: number;
  if (strafing) {
    // Strafe: relative to the look yaw, slower backwards and sideways.
    const forwardAmount = moveY > 0 ? moveY : moveY * config.backpedalFactor;
    const strafeAmount = moveX * config.backpedalFactor;
    tx = (fwd.x * forwardAmount + right.x * strafeAmount) * speed;
    tz = (fwd.z * forwardAmount + right.z * strafeAmount) * speed;
    const tLen = Math.hypot(tx, tz);
    if (tLen > speed) {
      tx = (tx / tLen) * speed;
      tz = (tz / tLen) * speed;
    }
  } else if (moving) {
    // Turn-to-move: full speed every way, along the push; eased while the body is still
    // turning to face it, so a reversal pivots instead of sliding backwards.
    const len = Math.hypot(wishX, wishZ);
    const gap = Math.abs(angleDelta(bodyYaw, yawFromDirection(wishX, wishZ)));
    const ease = Math.max(config.turnMinSpeedFactor, Math.cos(Math.min(gap, Math.PI / 2)));
    const k = (speed * push * ease) / len;
    tx = wishX * k;
    tz = wishZ * k;
  } else {
    tx = 0;
    tz = 0;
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

  return {
    yaw: bodyYaw,
    viewHeld,
    vx,
    vy,
    vz,
    grounded,
    stamina,
    sinceDrain,
    exhausted,
    prevButtons: buttons,
    low: Math.max(0, Math.min(crouchTicks(config), (state.low ?? 0) + (crouching ? 1 : -1))),
    mode,
  };
}
