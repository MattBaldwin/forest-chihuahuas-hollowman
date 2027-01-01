import {
  TICK_MS,
  WIRE_ROUNDING,
  type CharacterStatsState,
  type CombatAction,
  type EquipmentState,
  type InputCommand,
  type MotionCombat,
  type PlayerMotion,
} from '@fch/protocol';
import {
  awaitsStamina,
  defeat,
  idleCombat,
  type CombatMotion,
  type ResolvedAttack,
} from './combat/combat';
import type { Body } from './combat/bodies';
import type { MovementConfig } from './movement';
import type { PhysicsWorld } from './physics/physics-world';
import type { StaticWorldData } from './physics/static-world';
import type { ResourceNodeSite } from '@fch/worldgen';
import { createSim, type PlayerMotionState, type Sim } from './sim';
import { MOVEMENT_SYSTEMS } from './systems';

/** The authoritative part of a player's state, as carried by a snapshot. */
export interface AuthoritativeMotion {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  stamina: number;
  /**
   * The exact combat state machine and stamina bookkeeping (`MOTION`, #39). The predictor adopts
   * them: a stagger, a defeat or exhaustion comes from being hit, not from the player's inputs.
   */
  combat?: MotionCombat;
  exhausted?: boolean;
  sinceDrain?: number;
  /** Whether the player's light shines: standing still, the body then turns to the look (ADR 0092). */
  lit?: boolean;
  /** The combat action a snapshot shows (rounded path): a stagger or defeat is adopted at once. */
  combatAction?: CombatAction;
}

/** What a `MOTION` carries beyond position and velocity, from the authority's motion state. */
export function motionBookkeeping(
  state: PlayerMotionState,
): Required<Pick<PlayerMotion, 'combat' | 'exhausted' | 'sinceDrain'>> {
  return {
    combat: {
      action: state.combat.action,
      elapsed: state.combat.elapsed,
      duration: state.combat.duration,
    },
    exhausted: state.exhausted,
    sinceDrain: state.sinceDrain,
  };
}

/** Actions the authority imposes on a player (its inputs never start them). */
const IMPOSED: readonly CombatAction[] = ['STAGGER', 'DEFEATED'];

/**
 * The predictor's combat state at `ack`, corrected by what the authority says. An exact state
 * (`MOTION`) is adopted whenever it is a stagger, a defeat or idle, which the predictor may have
 * missed or invented; an attack, block or dodge in progress comes from the player's own inputs,
 * so the predictor's record of it (with the resolved attack) is kept. A snapshot's action alone
 * starts or ends a stagger or defeat; its exact timing follows with the `MOTION` the disagreement
 * asks for (`synced` turns false).
 */
function adoptCombat(known: CombatMotion | undefined, server: AuthoritativeMotion): CombatMotion {
  const c: CombatMotion = { ...(known ?? idleCombat()) };
  const exact = server.combat;
  const action = exact?.action ?? server.combatAction;
  if (action === undefined) return c;
  if (action === 'DEFEATED') {
    if (c.action !== 'DEFEATED') defeat(c);
    if (exact) c.elapsed = exact.elapsed;
    return c;
  }
  if (action === 'STAGGER') {
    if (c.action !== 'STAGGER') {
      c.attack = null;
      c.buffered = null;
      c.bufferLeft = 0;
      // As `stagger` does: the next light blow is the first of its chain again.
      c.chainNext = 0;
      c.chainLeft = 0;
      c.action = 'STAGGER';
      c.elapsed = 0;
      // Unknown until the exact state arrives: held until the authority ends it.
      c.duration = UNTIL_TOLD;
    }
    if (exact) {
      c.elapsed = exact.elapsed;
      c.duration = exact.duration;
    }
    return c;
  }
  if (action === 'NONE' && (IMPOSED.includes(c.action) || exact)) {
    c.action = 'NONE';
    c.elapsed = 0;
    c.attack = null;
    c.duration = 0;
  }
  return c;
}

/** A stagger seen only in a snapshot lasts until the authority's state ends it. */
const UNTIL_TOLD = 1 << 16;

/** How long an unheard-of body is taken to carry on the way it was going (ticks). */
const CARRIES_ON = 6;

export interface PredictorOptions {
  /** Must match the authority's collision world. */
  staticWorld: StaticWorldData;
  /** Where water is too deep to wade: must match the authority's world (absent: nowhere). */
  deepWaterAt?: (x: number, z: number) => boolean;
  movement?: Partial<MovementConfig>;
  /** The world's resource nodes, which have bodies while they are there (#483). */
  resourceNodes?: readonly ResourceNodeSite[];
  /** Which of those are used up, as the authority last said: asked before every input. */
  spentNodes?: () => ReadonlySet<number>;
  /**
   * Whether the authority has the downed rules (`WELCOME.downedRules`, #42): with them a downed
   * player crawls, without them a defeated one cannot move. Default off, as the authority's.
   */
  downedRules?: boolean;
  /** Keep predicted states for this many inputs (older ones cannot be reconciled against). */
  historySize?: number;
}

/**
 * Client-side prediction for one player. It runs the sim's own movement systems
 * (`MOVEMENT_SYSTEMS`) in a private sim containing only that player, so a predicted tick is
 * computed by exactly the code the authority runs.
 *
 * - `predict(cmd)` applies a new input immediately.
 * - `reconcile(server, ack, pending)` rewinds to the authoritative state after input `ack`
 *   and replays the inputs the authority has not applied yet.
 *
 * Snapshots carry position, velocity, grounded, stamina and the combat action. The bookkeeping
 * they do not carry (jump edge, stamina regen timer, the command in effect, the combat state
 * machine) comes from this predictor's own history at `ack`; it follows from the same inputs, so
 * it matches the authority. What the inputs cannot explain (a stagger or defeat from being hit
 * or parried, exhaustion from a blocked blow) comes from the authority: a snapshot's combat
 * action starts or ends a stagger or defeat at once and counts as a disagreement, and the exact
 * state that answers it (`MOTION`: action, timer, exhaustion, regen timer) is adopted whole.
 *
 * Snapshots arrive rounded to the wire's steps (ADR 0027). When every value agrees with this
 * predictor's own state at `ack` to within that rounding, the prediction was right and its exact
 * values are kept: the character motor is chaotic at contacts, and replaying from a rounded
 * position would drift from the authority (measured: 0.5 m from 2 mm). Otherwise the
 * authority's values are used, as before, and `synced` turns false until an exact state (`exact`,
 * from a `MOTION` message) arrives: the client asks for one with `RESYNC`.
 */
export class Predictor {
  private readonly sim: Sim;
  private readonly history = new Map<number, PlayerMotionState>();
  private readonly historySize: number;
  private static readonly ID = 'predicted';
  private inSync = false;
  private spent: ReadonlySet<number> | null = null;
  private readonly spentNodes: PredictorOptions['spentNodes'];
  private others: readonly Body[] = [];
  private othersAck = 0;
  /** The input being predicted. */
  private seq = 0;

  constructor(options: PredictorOptions, spawn: AuthoritativeMotion) {
    this.sim = createSim({
      seed: 'prediction',
      mode: 'SINGLE_PLAYER',
      systems: MOVEMENT_SYSTEMS,
      othersAround: () => this.othersNow(),
      staticWorld: options.staticWorld,
      ...(options.resourceNodes ? { resourceNodes: options.resourceNodes } : {}),
      ...(options.deepWaterAt ? { deepWaterAt: options.deepWaterAt } : {}),
      downedRulesOn: options.downedRules ?? false,
      ...(options.movement ? { config: { movement: options.movement } } : {}),
    });
    this.historySize = options.historySize ?? 64;
    this.spentNodes = options.spentNodes;
    this.sim.addPlayer(Predictor.ID, { displayName: Predictor.ID });
    this.sim.setPlayerMotion(Predictor.ID, this.compose(spawn, undefined, 0));
    // The spawn is the state after input 0: a first snapshot that agrees needs no rewind.
    this.history.set(0, this.state);
  }

  /**
   * False after a reconcile that had to start from a rounded authoritative state (the prediction
   * disagreed, or there was no exact state yet): ask the authority for its exact motion.
   */
  get synced(): boolean {
    return this.inSync;
  }

  /**
   * The living bodies near the player as the newest snapshot has them (#331): what it bumps into
   * from the next predicted or replayed tick on. Exact for one that stands still; one on the move
   * is taken to have carried on since (`ack`: the snapshot's last input).
   */
  setOthers(bodies: readonly Body[], ack: number): void {
    this.others = bodies;
    this.othersAck = ack;
  }

  private othersNow(): readonly Body[] {
    const since = Math.min(CARRIES_ON, this.seq - 1 - this.othersAck) * (TICK_MS / 1000);
    if (since <= 0) return this.others;
    return this.others.map((b) =>
      b.vx || b.vz ? { ...b, x: b.x + b.vx * since, z: b.z + b.vz * since } : b,
    );
  }

  /** The current predicted state. */
  get state(): PlayerMotionState {
    return this.sim.getPlayerMotion(Predictor.ID) as PlayerMotionState;
  }

  /**
   * The predictor's physics world: the same static colliders the authority uses. The client
   * reads it for presentation queries (camera collision), never to decide an outcome.
   */
  get physics(): PhysicsWorld {
    return this.sim.physics;
  }

  /** Apply a new input now and return the predicted state after it. */
  predict(cmd: InputCommand): PlayerMotionState {
    this.seq = cmd.seq;
    if (this.spentNodes) this.setSpentNodes(this.spentNodes());
    this.sim.applyInput(Predictor.ID, cmd);
    this.sim.tickOnce();
    const state = this.state;
    this.history.set(cmd.seq, state);
    if (this.history.size > this.historySize) {
      const oldest = this.history.keys().next().value as number;
      this.history.delete(oldest);
    }
    return state;
  }

  /** Whether an attack the player asked for is waiting only for stamina (#310). */
  get awaitsStamina(): boolean {
    const { combat } = this.state;
    return combat ? awaitsStamina(combat) : false;
  }

  /** The attack `buttons` would start on the next tick, or null (see `Sim.previewAttack`). */
  previewAttack(buttons: number, afterDodge = false): ResolvedAttack | null {
    return this.sim.previewAttack(Predictor.ID, buttons, afterDodge);
  }

  /**
   * Rewind to the authority's state after input `ack`, then replay `pending` (commands with
   * seq > ack, oldest first). `exact`: `server` is unrounded (`MOTION`). Returns the new
   * predicted state.
   */
  reconcile(
    server: AuthoritativeMotion,
    ack: number,
    pending: readonly InputCommand[],
    exact = false,
  ): PlayerMotionState {
    if (server.lit !== undefined) this.sim.mirrorLight(Predictor.ID, server.lit);
    for (const seq of this.history.keys()) if (seq < ack) this.history.delete(seq);
    const known = this.history.get(ack);
    let start: AuthoritativeMotion = server;
    // A combat action the predictor did not have at `ack` (hit, parried, defeated) is a
    // disagreement like a wrong position: it asks for the exact state.
    const combatAgrees =
      server.combatAction === undefined || known?.combat.action === server.combatAction;
    if (exact) {
      this.inSync = true;
    } else if (known && combatAgrees && agreesWithinWireRounding(known, server)) {
      // The prediction at `ack` was right, so the predicted state after it already follows from
      // the same inputs: keep it. Rewinding and replaying would only re-run the character motor,
      // which is chaotic at contacts (sliding along a wall: a replay from the same state drifts by
      // millimetres, then centimetres). Keeps `inSync` as it was: exact only if the chain was.
      const latest = pending.length ? (pending[pending.length - 1] as InputCommand).seq : ack;
      if (this.history.has(latest)) return this.state;
      start = known;
    } else {
      this.inSync = false;
    }
    this.sim.setPlayerMotion(Predictor.ID, this.compose(start, known, ack));
    // An exact state is the best record of `ack` (a later snapshot may acknowledge it again).
    if (exact) this.history.set(ack, this.state);
    for (const cmd of pending) {
      if (cmd.seq <= ack) continue;
      this.predict(cmd);
    }
    return this.state;
  }

  /**
   * Mirror the player's equipment and stats from the authority (`EQUIPMENT_CHANGED`), so
   * predicted movement and attacks use the same MOVE_SPEED, STAMINA_MAX and weapon (#39). Takes
   * effect from the next predicted or replayed tick.
   */
  setEquipment(equipment: EquipmentState, stats?: CharacterStatsState): void {
    this.sim.mirrorEquipment(Predictor.ID, equipment, stats);
  }

  /** Mirror which resource nodes are used up, as the authority last said (#483). */
  setSpentNodes(spent: ReadonlySet<number>): void {
    if (spent === this.spent) return;
    this.spent = spent;
    this.sim.mirrorSpentNodes(spent);
  }

  dispose(): void {
    this.sim.dispose();
  }

  private compose(
    server: AuthoritativeMotion,
    known: PlayerMotionState | undefined,
    ack: number,
  ): PlayerMotionState {
    return {
      x: server.x,
      y: server.y,
      z: server.z,
      yaw: server.yaw,
      viewHeld: known?.viewHeld,
      pitch: server.pitch,
      vx: server.vx,
      vy: server.vy,
      vz: server.vz,
      grounded: server.grounded,
      stamina: server.stamina,
      mode: known?.mode ?? 'IDLE',
      sinceDrain: server.sinceDrain ?? known?.sinceDrain ?? 0,
      exhausted: server.exhausted ?? known?.exhausted ?? false,
      prevButtons: known?.prevButtons ?? 0,
      low: known?.low,
      lastSeq: ack,
      current: known?.current,
      combat: adoptCombat(known?.combat, server),
    };
  }
}

/** Angle difference folded into [0, PI]. */
function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

/** Whether `server` is `known` as the wire would round it (every field within half a step). */
export function agreesWithinWireRounding(
  known: AuthoritativeMotion,
  server: AuthoritativeMotion,
): boolean {
  const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;
  return (
    known.grounded === server.grounded &&
    near(known.x, server.x, WIRE_ROUNDING.position) &&
    near(known.y, server.y, WIRE_ROUNDING.position) &&
    near(known.z, server.z, WIRE_ROUNDING.position) &&
    near(known.vx, server.vx, WIRE_ROUNDING.velocity) &&
    near(known.vy, server.vy, WIRE_ROUNDING.velocity) &&
    near(known.vz, server.vz, WIRE_ROUNDING.velocity) &&
    angleGap(known.yaw, server.yaw) <= WIRE_ROUNDING.yaw &&
    near(known.pitch, server.pitch, WIRE_ROUNDING.pitch) &&
    near(known.stamina, server.stamina, WIRE_ROUNDING.stamina)
  );
}
