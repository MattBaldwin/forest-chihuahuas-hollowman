/**
 * Combat rules as pure functions (#39, ADR 0031), so client-side prediction can re-run the part
 * that moves the local player (`stepCombat`) and reach the same result as the authority. The
 * systems in `systems/combat-*.ts` call these; nothing here touches the ECS.
 *
 * Time is counted in whole ticks. Content and config give milliseconds; `msToTicks` converts.
 */
import {
  hasButton,
  INPUT_BUTTON,
  TICK_MS,
  type AttackKind,
  type CombatAction,
  type CombatPhase,
  type DamageType,
} from '@fch/protocol';
import { forwardFromYaw, rightFromYaw } from '../movement';
import { type CombatConfig, DEFAULT_COMBAT } from './config';

/** Milliseconds to whole ticks (nearest). */
export function msToTicks(ms: number): number {
  return Math.max(0, Math.round(ms / TICK_MS));
}

/** An attack as it will play out: the moveset's numbers resolved against the wielder's stats. */
export interface ResolvedAttack {
  readonly kind: AttackKind;
  /** Which move it is, for animation: `<moveset id>:<kind>` (e.g. `moveset.unarmed:LIGHT`). */
  readonly move: string;
  /** Phase lengths in ticks (`active` is at least 1). */
  readonly windup: number;
  readonly active: number;
  readonly recovery: number;
  /** Damage of one hit, before the target's block, armour and resistances. */
  readonly damage: number;
  readonly damageType: DamageType;
  /** Length of the strike from the shoulder, metres. */
  readonly reach: number;
  /** Radius of the striking part, metres. */
  readonly hitRadius: number;
  /** Horizontal sweep across the active ticks, radians. */
  readonly arc: number;
  readonly staminaCost: number;
  /** Ticks a target hit without blocking cannot act. */
  readonly hitStagger: number;
  /** How far an AI fighter may go forward in it, metres, and how many ticks ahead it reckons (#369). */
  readonly lungeMax?: number;
  readonly leadMax?: number;
  /** …and how near the target's body it goes, metres; absent: where it would strike from. */
  readonly lungeTo?: number;
  /** The fastest an AI fighter turns in its wind-up, radians per second (#369). */
  readonly turnMax?: number;
  /** How far a target hit gives ground, metres (default 0). */
  readonly knockback?: number;
  /** How far the attacker may step in during the wind-up, metres (default 0). */
  readonly stepIn?: number;
  /** How far of that it steps with nobody in reach, metres (default 0). */
  readonly stepAlone?: number;
  /** Which way it crosses the attacker's front: 1 from its left to its right (default), -1 back. */
  readonly sweep?: 1 | -1;
  /** Swung flat at head height: it does not follow a target who ducks (#333). */
  readonly flat?: boolean;
  /** Which swing of the light chain this is, from 0 (default), and how many there are. */
  readonly step?: number;
  readonly steps?: number;
  /** The swing to draw (`AttackMove.motion`). */
  readonly motion?: string;
  /**
   * Ticks into the recovery from which the next attack, a dodge, a block or walking may cut it
   * short (#310). Absent: they wait for all of it, except the dodge, which waits for none.
   */
  readonly chainAfter?: number;
  readonly dodgeAfter?: number;
  readonly blockAfter?: number;
  readonly moveAfter?: number;
}

/** A press waiting for the combatant to be free. */
export type BufferedAction = AttackKind | 'DODGE';

/**
 * What a combatant is doing, tick by tick. Everything `stepCombat` needs from one tick to the
 * next, so prediction can rewind and replay it (it is part of `PlayerMotionState`).
 */
export interface CombatMotion {
  action: CombatAction;
  /** Ticks since the current action began (0 on its first tick). */
  elapsed: number;
  /** The attack in progress (`LIGHT_ATTACK` / `HEAVY_ATTACK`), else null. */
  attack: ResolvedAttack | null;
  /** Length of a `DODGE` or `STAGGER`, ticks. */
  duration: number;
  /** Dodge direction (unit, world space). */
  dirX: number;
  dirZ: number;
  /** Facing the strike sweeps around: follows the body during wind-up, fixed once it lands. */
  attackYaw: number;
  buffered: BufferedAction | null;
  /** Ticks the buffered press stays valid. */
  bufferLeft: number;
  /** Buttons of the previous tick (press edges). */
  prevButtons: number;
  /**
   * The current block may parry: it was raised by a fresh press of block (not held up again after
   * another action), outside `parryRearmMs` of the last release.
   */
  parryable: boolean;
  /** Ticks since the block button was last released (counts up to the re-arm time). */
  sinceBlockRelease: number;
  /** The light swing that comes next, and the ticks left to throw it before the chain resets. */
  chainNext: number;
  chainLeft: number;
  /** Ticks left on guard after a dodge: the body faces the aim (`facingFor`). */
  guardLeft: number;
}

export function idleCombat(): CombatMotion {
  return {
    action: 'NONE',
    elapsed: 0,
    attack: null,
    duration: 0,
    dirX: 0,
    dirZ: 0,
    attackYaw: 0,
    buffered: null,
    bufferLeft: 0,
    prevButtons: 0,
    parryable: false,
    sinceBlockRelease: PARRY_ARMED,
    chainNext: 0,
    chainLeft: 0,
    guardLeft: 0,
  };
}

/** `sinceBlockRelease` stops counting here: longer than any re-arm time. */
const PARRY_ARMED = 1 << 16;

/** The phase of the attack in progress, or `NONE`. */
export function combatPhase(c: CombatMotion): CombatPhase {
  const a = c.attack;
  if (!a || (c.action !== 'LIGHT_ATTACK' && c.action !== 'HEAVY_ATTACK')) return 'NONE';
  if (c.elapsed < a.windup) return 'WINDUP';
  if (c.elapsed < a.windup + a.active) return 'ACTIVE';
  return 'RECOVERY';
}

/** Whether a dodge's invulnerability frames cover this tick. */
export function isInvulnerable(c: CombatMotion, config: CombatConfig): boolean {
  return (
    c.action === 'DODGE' &&
    c.elapsed >= msToTicks(config.dodgeIframeStartMs) &&
    c.elapsed < msToTicks(config.dodgeIframeEndMs)
  );
}

/**
 * Whether the block parries: its first `parryWindowMs`, and only for a block raised by a fresh
 * press outside `parryRearmMs` of the last release (`parryable`).
 */
export function isParrying(c: CombatMotion, config: CombatConfig): boolean {
  return c.action === 'BLOCK' && c.parryable && c.elapsed < msToTicks(config.parryWindowMs);
}

/** Interrupt whatever the combatant was doing: it cannot act for `ticks`. */
export function stagger(c: CombatMotion, ticks: number): void {
  if (c.action === 'DEFEATED' || ticks <= 0) return;
  // A longer stagger already running wins.
  if (c.action === 'STAGGER' && c.duration - c.elapsed >= ticks) return;
  c.action = 'STAGGER';
  c.elapsed = 0;
  c.duration = ticks;
  c.attack = null;
  c.buffered = null;
  c.bufferLeft = 0;
  c.chainNext = 0;
  c.chainLeft = 0;
}

/** How this tick's action changes movement. Neutral for a free combatant. */
export interface MoveModifiers {
  /** Multiplies every movement speed (walk, sprint, crouch). */
  speedFactor: number;
  canSprint: boolean;
  canJump: boolean;
  /** Multiplies stamina regeneration. */
  regenFactor: number;
  /** The stamina pool's size. */
  staminaMax: number;
  /** When set, horizontal velocity is exactly this (a dodge), ignoring acceleration. */
  overrideVx: number | null;
  overrideVz: number | null;
}

export function neutralModifiers(staminaMax: number, speedFactor = 1): MoveModifiers {
  return {
    speedFactor,
    canSprint: true,
    canJump: true,
    regenFactor: 1,
    staminaMax,
    overrideVx: null,
    overrideVz: null,
  };
}

export interface CombatInput {
  buttons: number;
  /** Movement axes relative to `yaw` (a dodge goes this way). */
  moveX: number;
  moveY: number;
  /** The look (aim) yaw. */
  yaw: number;
  /**
   * The body's facing (`Transform.yaw`), when it differs from the look: a strike sweeps around
   * it, so it never lands sideways (ADR 0053). Defaults to `yaw`.
   */
  facing?: number;
  grounded: boolean;
  /** Under something too low to stand (#333): no room to swing or dodge, and a press is lost. */
  cramped?: boolean;
}

export interface StaminaState {
  current: number;
  exhausted: boolean;
  /** Seconds since stamina was last spent. */
  sinceDrain: number;
}

export interface CombatStepResult {
  /** The action started this tick, if any (for events). */
  started: BufferedAction | null;
}

/** Spend stamina on an action; running dry exhausts (as sprinting does). */
function spend(stamina: StaminaState, cost: number): void {
  stamina.current = Math.max(0, stamina.current - cost);
  stamina.sinceDrain = 0;
  if (stamina.current === 0 && cost > 0) stamina.exhausted = true;
}

/** Whether the pool can pay for an action now. */
export function canAfford(
  stamina: Readonly<Pick<StaminaState, 'current' | 'exhausted'>>,
  cost: number,
): boolean {
  return !stamina.exhausted && stamina.current >= cost;
}

/** Whether a held block can go up now: not exhausted, some stamina left. */
export function canBlock(stamina: Readonly<Pick<StaminaState, 'current' | 'exhausted'>>): boolean {
  return !stamina.exhausted && stamina.current > 0;
}

/** The button behind a buffered press. */
const PRESS_BUTTON: Readonly<Record<BufferedAction, number>> = {
  LIGHT: INPUT_BUTTON.ATTACK_LIGHT,
  HEAVY: INPUT_BUTTON.ATTACK_HEAVY,
  DODGE: INPUT_BUTTON.DODGE,
};

/** Whether the attack in progress is `after` ticks or more past its last active tick. */
function pastStrike(c: CombatMotion, after: number | undefined): boolean {
  const a = c.attack;
  return a !== null && after !== undefined && c.elapsed >= a.windup + a.active + after;
}

/**
 * Whether the buffered press keeps instead of running out this tick (#310, #320): an attack whose
 * button is still held (it goes as soon as it can: stamina back, stagger over), an attack asked for
 * during a dodge, which comes out of it however early the tap was, or any press made during a swing
 * that names the moment the next one may cut in.
 */
function keepsPress(c: CombatMotion, buttons: number): boolean {
  if (c.buffered === null) return false;
  if (c.buffered !== 'DODGE' && (buttons & PRESS_BUTTON[c.buffered]) !== 0) return true;
  if (c.buffered !== 'DODGE' && c.action === 'DODGE') return true;
  return isAttack(c.action) && c.attack?.chainAfter !== undefined;
}

/**
 * Whether an attack was asked for and is waiting only for stamina (#310). Read it after a tick: a
 * combatant free to act starts what it can afford at once, so a press still waiting cannot be paid.
 */
export function awaitsStamina(c: CombatMotion): boolean {
  const asked = c.buffered === 'LIGHT' || c.buffered === 'HEAVY';
  return asked && (c.action === 'NONE' || c.action === 'BLOCK');
}

/** How far the stick must be pushed to walk out of a recovery (0..1). */
const MOVE_CUT = 0.3;

const isAttack = (a: CombatAction) => a === 'LIGHT_ATTACK' || a === 'HEAVY_ATTACK';

/**
 * Advance one combatant by one tick: finish actions whose time is up, take new presses (buffered
 * while busy), and start what the combatant can afford. Mutates `combat` and `stamina`.
 * `resolve` turns an attack kind, and for a light one its place in the chain, into the wielder's
 * current attack (weapon and stats).
 */
export function stepCombat(
  combat: CombatMotion,
  input: CombatInput,
  stamina: StaminaState,
  resolve: (kind: AttackKind, step: number) => ResolvedAttack,
  config: CombatConfig,
): CombatStepResult {
  const c = combat;
  const pressed = input.buttons & ~c.prevButtons;
  const released = c.prevButtons & ~input.buttons;
  c.prevButtons = input.buttons;
  if (released & INPUT_BUTTON.BLOCK) c.sinceBlockRelease = 0;
  else if (c.sinceBlockRelease < PARRY_ARMED) c.sinceBlockRelease += 1;
  if (c.action === 'DEFEATED') return { started: null };

  // 1. Advance the action in progress; end it when its time is up.
  if (c.action !== 'NONE') c.elapsed += 1;
  if (isAttack(c.action)) {
    const a = c.attack as ResolvedAttack;
    if (c.elapsed >= a.windup + a.active + a.recovery) endAction(c);
    // A held block comes up out of the end of a swing.
    else if (hasButton(input.buttons, 'BLOCK') && pastStrike(c, a.blockAfter)) endAction(c);
    // So does the first step away.
    else if (Math.hypot(input.moveX, input.moveY) > MOVE_CUT && pastStrike(c, a.moveAfter))
      endAction(c);
  } else if (c.action === 'DODGE' || c.action === 'STAGGER') {
    if (c.elapsed >= c.duration) {
      if (c.action === 'DODGE') c.guardLeft = msToTicks(config.dodgeGuardMs) + 1;
      endAction(c);
    }
  } else if (c.action === 'BLOCK' && !hasButton(input.buttons, 'BLOCK')) {
    endAction(c);
  }

  // On guard after a dodge, until it runs out or the combatant runs off.
  if (c.guardLeft > 0) c.guardLeft = hasButton(input.buttons, 'SPRINT') ? 0 : c.guardLeft - 1;

  // The chain waits a moment for its next swing, then starts over.
  if (!isAttack(c.action) && c.chainLeft > 0 && --c.chainLeft === 0) c.chainNext = 0;

  // 2. Presses: the newest wins (dodge over heavy over light), remembered for a moment.
  if (c.buffered !== null && !keepsPress(c, input.buttons) && --c.bufferLeft <= 0) {
    c.buffered = null;
  }
  const press: BufferedAction | null =
    pressed & INPUT_BUTTON.DODGE
      ? 'DODGE'
      : pressed & INPUT_BUTTON.ATTACK_HEAVY
        ? 'HEAVY'
        : pressed & INPUT_BUTTON.ATTACK_LIGHT
          ? 'LIGHT'
          : null;
  // A tap while reeling is lost; a button still held when the stagger ends counts (#320).
  if (press !== null && (c.action !== 'STAGGER' || press !== 'DODGE')) {
    c.buffered = press;
    c.bufferLeft = c.action === 'STAGGER' ? 1 : Math.max(1, msToTicks(config.inputBufferMs));
  }
  // The last press wins: a guard asked for after the attack takes its place in a dodge.
  else if (c.action === 'DODGE' && pressed & INPUT_BUTTON.BLOCK) {
    c.buffered = null;
    c.bufferLeft = 0;
  }

  // 3. Act on the buffered press when free. Attacks and dodges may come out of a block; a dodge
  //    may cut an attack's recovery short.
  if (input.cramped) c.buffered = null;
  let started: BufferedAction | null = null;
  const want = c.buffered;
  if (want !== null) {
    const free = c.action === 'NONE' || c.action === 'BLOCK';
    const cancel =
      want === 'DODGE'
        ? config.dodgeCancelsRecovery &&
          isAttack(c.action) &&
          pastStrike(c, c.attack?.dodgeAfter ?? 0)
        : isAttack(c.action) && pastStrike(c, c.attack?.chainAfter);
    if (free || cancel) {
      if (want === 'DODGE') {
        if (input.grounded && canAfford(stamina, config.dodgeStaminaCost)) {
          spend(stamina, config.dodgeStaminaCost);
          startDodge(c, input, config);
          started = 'DODGE';
        }
      } else {
        const attack = resolve(want, want === 'LIGHT' ? c.chainNext : 0);
        if (canAfford(stamina, attack.staminaCost)) {
          spend(stamina, attack.staminaCost);
          c.action = want === 'LIGHT' ? 'LIGHT_ATTACK' : 'HEAVY_ATTACK';
          c.elapsed = 0;
          c.attack = attack;
          c.attackYaw = input.facing ?? input.yaw;
          c.chainNext = want === 'LIGHT' ? ((attack.step ?? 0) + 1) % (attack.steps ?? 1) : 0;
          // One more: the tick the swing ends on counts too.
          c.chainLeft = msToTicks(config.chainGraceMs) + 1;
          started = want;
        }
      }
      if (started !== null) {
        c.buffered = null;
        c.bufferLeft = 0;
      }
    }
  }

  // 4. A held block goes up whenever the combatant is free and has stamina left. Only a block
  //    pressed this tick, outside the re-arm time of the last release, can parry.
  if (c.action === 'NONE' && hasButton(input.buttons, 'BLOCK') && canBlock(stamina)) {
    c.action = 'BLOCK';
    c.elapsed = 0;
    c.parryable =
      (pressed & INPUT_BUTTON.BLOCK) !== 0 && c.sinceBlockRelease >= msToTicks(config.parryRearmMs);
  }

  // The strike follows the body (turning to the aim) until its first active tick, then stays put.
  if (isAttack(c.action) && c.elapsed <= (c.attack as ResolvedAttack).windup) {
    c.attackYaw = input.facing ?? input.yaw;
  }
  return { started };
}

function endAction(c: CombatMotion): void {
  c.action = 'NONE';
  c.elapsed = 0;
  c.attack = null;
  c.duration = 0;
}

function startDodge(c: CombatMotion, input: CombatInput, config: CombatConfig): void {
  // The movement keys pick the direction; with none held, step back.
  const mx = input.moveX;
  let my = input.moveY;
  if (mx === 0 && my === 0) my = -1;
  const fwd = forwardFromYaw(input.yaw);
  const right = rightFromYaw(input.yaw);
  let dx = fwd.x * my + right.x * mx;
  let dz = fwd.z * my + right.z * mx;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  c.action = 'DODGE';
  c.elapsed = 0;
  c.attack = null;
  c.duration = Math.max(1, msToTicks(config.dodgeMs));
  c.chainNext = 0;
  c.chainLeft = 0;
  c.dirX = dx;
  c.dirZ = dz;
}

/**
 * Whoever attacks on the run slows down over the wind-up, is at `factor` while the blow is out, and
 * picks its pace up again over the recovery: legs can follow that, not a jump in speed (#310).
 */
function easedInto(factor: number, c: CombatMotion): number {
  const windup = c.attack?.windup ?? 0;
  if (c.elapsed < windup) return 1 + ((factor - 1) * (c.elapsed + 1)) / (windup + 1);
  const recovery = c.attack?.recovery ?? 0;
  const back = c.elapsed - windup - (c.attack?.active ?? 0) + 1;
  return back <= 0 ? factor : factor + ((1 - factor) * back) / (recovery + 1);
}

/** A dodge leaves at this much over its mean speed, and arrives at as much under it (share). */
const DODGE_SPRING = 0.45;

/** Its speed in tick `elapsed` of `duration`, of the mean: fast off the mark, slower to land. */
function dodgePace(elapsed: number, duration: number): number {
  if (duration < 2) return 1;
  return 1 + DODGE_SPRING * (1 - (2 * Math.min(elapsed, duration - 1)) / (duration - 1));
}

/** The share of a dodge's way that is behind it after `seconds`: for drawing where it will end. */
export function dodgeTravelled(seconds: number, config: CombatConfig = DEFAULT_COMBAT): number {
  const duration = Math.max(1, msToTicks(config.dodgeMs));
  const t = Math.min(duration, Math.max(0, (seconds * 1000) / TICK_MS));
  let sum = 0;
  for (let i = 0; i < t; i++) sum += dodgePace(i, duration) * Math.min(1, t - i);
  return sum / duration;
}

/** How the combatant's current action changes this tick's movement. */
export function moveModifiers(
  c: CombatMotion,
  config: CombatConfig,
  staminaMax: number,
  moveSpeed: number,
): MoveModifiers {
  const mods = neutralModifiers(staminaMax, moveSpeed);
  switch (c.action) {
    case 'NONE':
      return mods;
    case 'LIGHT_ATTACK':
    case 'HEAVY_ATTACK':
      mods.speedFactor *= easedInto(config.attackMoveFactor, c);
      break;
    case 'BLOCK':
      mods.speedFactor *= config.blockMoveFactor;
      mods.regenFactor = config.blockRegenFactor;
      break;
    case 'DODGE':
      mods.overrideVx = c.dirX * config.dodgeSpeed * dodgePace(c.elapsed, c.duration);
      mods.overrideVz = c.dirZ * config.dodgeSpeed * dodgePace(c.elapsed, c.duration);
      break;
    case 'STAGGER':
      mods.speedFactor = 0;
      break;
    case 'DEFEATED':
      // Downed players crawl (#42); nothing else that is defeated moves itself.
      mods.speedFactor = config.downedMoveFactor;
      break;
  }
  mods.canSprint = false;
  mods.canJump = false;
  return mods;
}

/** Health reached zero: the combatant stops acting for good (what follows is #42's). */
export function defeat(c: CombatMotion): void {
  c.action = 'DEFEATED';
  c.elapsed = 0;
  c.attack = null;
  c.duration = 0;
  c.buffered = null;
  c.bufferLeft = 0;
  c.chainNext = 0;
  c.chainLeft = 0;
}
