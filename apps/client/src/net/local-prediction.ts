import { INPUT_BUTTON, TICK_MS } from '@fch/protocol';
import type {
  CharacterStatsState,
  CombatAction,
  EntityState,
  EquipmentState,
  InputCommand,
  MovementMode,
  TransformState,
} from '@fch/protocol';
import type {
  AuthoritativeMotion,
  Body,
  PlayerMotionState,
  Predictor,
  ResolvedAttack,
} from '@fch/sim';
import { wrapAngle } from '@fch/shared';
import { lerpAngle } from '../characters/interpolation';
import { PLANS } from '../characters/blow-plan';
import { headingOf } from '../characters/locomotion';
import type { SwingDrive } from '../characters/swing-layer';

/** Corrections larger than this (metres) snap instead of being smoothed away. */
export const SNAP_DISTANCE = 2;
/** Time constant (seconds) of the exponential decay that hides small corrections. */
export const SMOOTHING_SECONDS = 0.1;
/** A step into a blow is drawn no faster than this (m/s). */
const STEPS_AT = 3.8;
/** Walking on, it makes up for that this much faster than it walks (m/s). */
const CATCHES_UP = 1.5;
/** A stick pushed further than this is a walk (0..1, as in the sim's `step-in.ts`). */
const PUSHED = 0.3;
/** A body turns to whom it strikes at this many rad/s, and faster the further it has to go (1/e in s). */
const TURNS = 11;
const TURN_EASE = 0.075;
/** Back to where it walks it has more time: the blow is still coming through. */
const TURNS_BACK = 5;
const TURN_BACK_EASE = 0.12;
/** After its last blow the turn eases on for so long (s). */
const TURN_SECONDS = 0.25;

/** What the predictor needs: the sim's `Predictor`, or a stand-in in tests. */
export type PredictorLike = Pick<Predictor, 'predict' | 'reconcile' | 'dispose' | 'state'> & {
  /** False once a snapshot disagreed beyond wire rounding: ask for the exact motion. */
  readonly synced?: boolean;
} & Partial<Pick<Predictor, 'setEquipment' | 'previewAttack' | 'setOthers' | 'awaitsStamina'>>;

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** The authoritative motion of the local player, read from its snapshot entity. */
export function motionFromEntity(e: EntityState): AuthoritativeMotion | null {
  if (!e.transform || !e.velocity || !e.player) return null;
  return {
    x: e.transform.x,
    y: e.transform.y,
    z: e.transform.z,
    yaw: e.transform.yaw,
    pitch: e.player.pitch,
    vx: e.velocity.x,
    vy: e.velocity.y,
    vz: e.velocity.z,
    grounded: e.player.grounded,
    stamina: e.player.stamina ?? 0,
    // A stagger or defeat the predictor could not foresee (ADR 0031).
    ...(e.combat ? { combatAction: e.combat.action } : {}),
  };
}

export interface LocalRenderState {
  transform: TransformState;
  mode: MovementMode;
  speed: number;
  vy: number;
  /** Travel direction relative to the body (see `headingOf`). */
  heading: number;
  /** The predicted combat action (#40), for the combat animation layer. */
  action: CombatAction;
  /** The predicted attack, when it has a swing of its own to draw (#310). */
  swing: SwingDrive | null;
}

/** A fist's step. (A stick's hides a slide as long, and is judged by how it looks as it is: #310.) */
const takesItsTime = (motion: string | undefined): boolean =>
  motion !== undefined && PLANS[motion]?.bare === true;

const TICK_S = TICK_MS / 1000;
/** A blow asked for in a dodge is drawn from this long before the dodge ends (s). */
const INTO_BLOW = 0.14;

/**
 * The local player's predicted motion, for rendering. Each input is applied immediately by the
 * sim's own movement code (through `Predictor`); each snapshot rewinds and replays. The render
 * position interpolates between the last two predicted ticks, plus a visual offset that absorbs
 * corrections: small ones fade out over `SMOOTHING_SECONDS`, large ones snap.
 */
export class LocalPrediction {
  private readonly predictor: PredictorLike;
  private previous: PlayerMotionState;
  private current: PlayerMotionState;
  private readonly offset: Vec3 = { x: 0, y: 0, z: 0 };
  /** How far the drawn body is still behind on its step into a blow (m, x and z), and where it was. */
  private readonly behind = { x: 0, z: 0 };
  private readonly drawn = { x: 0, z: 0 };
  /** What is left of that step (m), or endless: it takes none. */
  private toStep = Infinity;
  /** The stick is pushed: it is a walk, and goes on after the blow. */
  private pushed = false;
  /** Size of the most recent correction (metres), for diagnostics. */
  lastCorrection = 0;
  snaps = 0;
  /** The first reconcile places the player; it is not a correction to smooth. */
  private placed = false;
  /** What `render` returns, reused every frame. */
  private readonly out: LocalRenderState = {
    transform: { x: 0, y: 0, z: 0, yaw: 0 },
    mode: 'IDLE',
    speed: 0,
    vy: 0,
    heading: 0,
    action: 'NONE',
    swing: null,
  };
  private readonly drive: SwingDrive = {
    motion: '',
    windup: 0,
    active: 0,
    recovery: 0,
    elapsed: 0,
    id: 0,
    early: false,
  };
  /** Buttons pressed since the last command was sampled (`press`). */
  private pressing = 0;
  private aim = Number.NaN;

  /** Read once a tick: the predictor copies its state to answer. */
  private waiting = false;
  /** The way the body was last drawn facing (rad), and how long its turn still eases (s). */
  private facing = 0;
  private turning = 0;

  constructor(predictor: PredictorLike) {
    this.predictor = predictor;
    this.current = predictor.state;
    this.previous = this.current;
  }

  /**
   * The local player's equipment and stats changed on the authority (`EQUIPMENT_CHANGED`):
   * predict with the same MOVE_SPEED, STAMINA_MAX and weapon from the next tick on.
   */
  setEquipment(equipment: EquipmentState, stats: CharacterStatsState): void {
    this.predictor.setEquipment?.(equipment, stats);
  }

  /** Who the player can bump into, by the newest snapshot (`Predictor.setOthers`, #331). */
  setOthers(bodies: readonly Body[], ack: number): void {
    this.predictor.setOthers?.(bodies, ack);
  }

  /**
   * The buttons down now, the last command's or not: a tap that will start an attack on the next
   * tick shows at once (#310), up to a tick before it. Only drawing: the attack itself starts
   * with its command, in prediction and on the authority alike. `aim`: the way it will face (rad).
   */
  press(buttons: number, aim = Number.NaN): void {
    this.pressing = buttons;
    this.aim = aim;
  }

  /** A new input: predict one tick now. */
  predict(cmd: InputCommand): void {
    this.pressing = 0;
    this.pushed = Math.hypot(cmd.moveX, cmd.moveY) > PUSHED;
    this.previous = this.current;
    this.current = this.predictor.predict(cmd);
    this.waiting = this.predictor.awaitsStamina ?? false;
  }

  /**
   * Whether the predictor replays from exactly the server's motion. When false, the session asks
   * for an exact `MOTION` (see ADR 0027): a rounded start makes the motor drift at contacts.
   */
  get synced(): boolean {
    return this.predictor.synced ?? true;
  }

  /**
   * An authoritative update: rewind to it, replay `pending`, and absorb the difference. `exact`
   * marks motion sent at full precision (`MOTION`), not rounded by the wire.
   */
  reconcile(
    server: AuthoritativeMotion,
    ack: number,
    pending: readonly InputCommand[],
    exact = false,
  ): void {
    const before = this.current;
    const after = this.predictor.reconcile(server, ack, pending, exact);
    const dx = before.x - after.x;
    const dy = before.y - after.y;
    const dz = before.z - after.z;
    const error = Math.hypot(dx, dy, dz);
    if (!this.placed || error > SNAP_DISTANCE) {
      this.offset.x = this.offset.y = this.offset.z = 0;
      this.behind.x = this.behind.z = 0;
      this.previous = after;
      if (this.placed) this.snaps++;
      this.lastCorrection = this.placed ? error : 0;
      this.placed = true;
    } else {
      this.lastCorrection = error;
      // Keep the drawn position where it was; the offset then decays toward the new truth.
      this.offset.x += dx;
      this.offset.y += dy;
      this.offset.z += dz;
      this.previous = {
        ...this.previous,
        x: this.previous.x - dx,
        y: this.previous.y - dy,
        z: this.previous.z - dz,
      };
    }
    this.current = after;
    this.waiting = this.predictor.awaitsStamina ?? false;
  }

  /**
   * The position to draw: between the last two predicted ticks at `alpha` (0..1), plus the
   * decaying correction offset. `dt` is the frame time in seconds. The result is reused by the
   * next call (copy it to keep it).
   */
  render(alpha: number, dt: number): LocalRenderState {
    const decay = Math.exp(-Math.max(0, dt) / SMOOTHING_SECONDS);
    this.offset.x *= decay;
    this.offset.y *= decay;
    this.offset.z *= decay;
    const a = this.previous;
    const b = this.current;
    const t = Math.min(Math.max(alpha, 0), 1);
    const out = this.out;
    out.transform.x = a.x + (b.x - a.x) * t + this.offset.x;
    out.transform.y = a.y + (b.y - a.y) * t + this.offset.y;
    out.transform.z = a.z + (b.z - a.z) * t + this.offset.z;
    const stepping = this.stepsIn(b, out.transform, dt);
    // Asked for and not sent yet, it is under way already: the body goes round with it (#393).
    const asked = this.pressing ? (this.predictor.previewAttack?.(this.pressing) ?? null) : null;
    const early = asked?.motion === undefined ? null : asked;
    if (early && Number.isFinite(this.aim)) out.transform.yaw = this.turned(this.aim, true, dt);
    else out.transform.yaw = this.turned(lerpAngle(a.yaw, b.yaw, t), b.combat?.attack != null, dt);
    out.mode = b.grounded ? b.mode : 'AIRBORNE';
    out.speed = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
    out.vy = b.vy;
    out.heading = headingOf(b.vx, b.vz, out.transform.yaw);
    if (stepping) {
      out.speed = STEPS_AT;
      out.heading = 0;
    }
    out.action = b.combat?.action ?? 'NONE';
    out.swing = this.swingNow(b, t, early);
    return out;
  }

  /**
   * The step into a quick blow, drawn no faster than legs can take it: the sim is there in a tenth of
   * a second, and drawn so the body slid to them on standing feet. It arrives with the fist instead,
   * which is drawn later than the sim's as well. Whether it is behind; `at`: where to draw it.
   */
  private stepsIn(b: PlayerMotionState, at: Vec3, dt: number): boolean {
    const { behind, drawn } = this;
    const c = b.combat;
    const a = c?.attack;
    const winds = !this.pushed && !!a?.stepIn && c!.elapsed <= a.windup && takesItsTime(a.motion);
    this.toStep = Infinity;
    if (winds || behind.x !== 0 || behind.z !== 0) {
      const pace = Math.hypot(b.vx, b.vz);
      const x = at.x - drawn.x;
      const z = at.z - drawn.z;
      const far = Math.hypot(x, z);
      // (One who walks off meanwhile is caught up with.)
      const most =
        (this.pushed ? Math.max(STEPS_AT, pace + CATCHES_UP) : STEPS_AT) * Math.max(0, dt);
      const left = far > most && far < SNAP_DISTANCE ? 1 - most / far : 0;
      behind.x = x * left;
      behind.z = z * left;
      at.x -= behind.x;
      at.z -= behind.z;
      if (!this.pushed) {
        const ticks = winds ? a.windup - c!.elapsed : 0;
        const x = b.x + this.offset.x - at.x;
        const z = b.z + this.offset.z - at.z;
        this.toStep = Math.hypot(x, z) + pace * ticks * TICK_S;
      }
    }
    drawn.x = at.x;
    drawn.z = at.z;
    return behind.x !== 0 || behind.z !== 0;
  }

  /**
   * The way the body is drawn facing. The sim turns to whom a blow is aimed at in one tick; drawn so,
   * they were round in two pictures (#372). It takes about as long as the wind-up instead; the swing's
   * own turn (`SwingLayer`) makes up for what is left. Away from a blow it is the sim's.
   */
  private turned(to: number, strikes: boolean, dt: number): number {
    if (strikes) this.turning = TURN_SECONDS;
    else this.turning = Math.max(0, this.turning - dt);
    const off = wrapAngle(to - this.facing);
    const size = Math.abs(off);
    const share = 1 - Math.exp(-Math.max(0, dt) / (strikes ? TURN_EASE : TURN_BACK_EASE));
    const most = Math.max((strikes ? TURNS : TURNS_BACK) * Math.max(0, dt), size * share);
    this.facing = this.turning > 0 && size > most ? this.facing + Math.sign(off) * most : to;
    return this.facing;
  }

  /** An attack is asked for, or still winding up: it follows the aim until it strikes. */
  get swingAhead(): boolean {
    const c = this.current.combat;
    if (c?.attack && c.elapsed + 1 < c.attack.windup) return true;
    return c?.buffered === 'LIGHT' || c?.buffered === 'HEAVY';
  }

  /** The way the blow being struck goes, for the next in the chain (NaN: none is). */
  get blowYaw(): number {
    return this.current.combat?.attack ? this.current.yaw : Number.NaN;
  }

  /** How far the next light attack may step in (m), for choosing what to aim it at. */
  get stepReach(): number {
    return this.predictor.previewAttack?.(INPUT_BUTTON.ATTACK_LIGHT)?.stepIn ?? 0;
  }

  /** The newest predicted state. */
  get state(): PlayerMotionState {
    return this.current;
  }

  /** The attack `buttons` would start on the next tick, or null. */
  previewAttack(buttons: number): ResolvedAttack | null {
    return this.predictor.previewAttack?.(buttons) ?? null;
  }

  /** An attack the player asked for is waiting only for stamina (the attack button says so). */
  get awaitsStamina(): boolean {
    return this.waiting;
  }

  private swingNow(
    b: PlayerMotionState,
    alpha: number,
    early: ResolvedAttack | null,
  ): SwingDrive | null {
    if (early) return this.fill(early, early.motion!, 0, b.lastSeq + 1, true);
    const queued = this.queued(b, alpha);
    if (queued) return this.fill(queued, queued.motion!, 0, b.lastSeq + 1, true);
    const attack = b.combat?.attack;
    if (!attack || attack.motion === undefined) return null;
    const { elapsed } = b.combat;
    const seconds = (elapsed + alpha) * TICK_S;
    return this.fill(attack, attack.motion, seconds, b.lastSeq - elapsed, false);
  }

  /**
   * The attack that waits for a dodge to end, once its landing is near: it is drawn back while the
   * feet come down, so that the two are one move (#310). The sim starts it when it always did.
   */
  private queued(b: PlayerMotionState, alpha: number): ResolvedAttack | null {
    const c = b.combat;
    if (c?.action !== 'DODGE' || !(c.buffered === 'LIGHT' || c.buffered === 'HEAVY')) return null;
    if ((c.duration - c.elapsed - alpha) * TICK_S > INTO_BLOW) return null;
    const { ATTACK_LIGHT, ATTACK_HEAVY } = INPUT_BUTTON;
    const press = c.buffered === 'LIGHT' ? ATTACK_LIGHT : ATTACK_HEAVY;
    const next = this.predictor.previewAttack?.(press, true) ?? null;
    return next?.motion === undefined ? null : next;
  }

  private fill(
    a: ResolvedAttack,
    motion: string,
    elapsed: number,
    id: number,
    early: boolean,
  ): SwingDrive {
    const d = this.drive;
    d.motion = motion;
    d.windup = a.windup * TICK_S;
    d.active = a.active * TICK_S;
    d.recovery = a.recovery * TICK_S;
    d.elapsed = elapsed;
    d.id = id;
    d.early = early;
    const faces = early && Number.isFinite(this.aim) ? this.aim : this.current.yaw;
    d.turns = wrapAngle(faces - this.facing);
    d.strike = a;
    d.steps = this.toStep;
    return d;
  }

  /** Current visual correction still being smoothed away (metres). */
  get pendingOffset(): number {
    return Math.hypot(this.offset.x, this.offset.y, this.offset.z);
  }

  dispose(): void {
    this.predictor.dispose();
  }
}
