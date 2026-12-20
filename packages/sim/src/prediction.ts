import {
  WIRE_ROUNDING,
  type CharacterStatsState,
  type EquipmentState,
  type InputCommand,
} from '@fch/protocol';
import { idleCombat } from './combat/combat';
import type { MovementConfig } from './movement';
import type { PhysicsWorld } from './physics/physics-world';
import type { StaticWorldData } from './physics/static-world';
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
}

export interface PredictorOptions {
  /** Must match the authority's collision world. */
  staticWorld: StaticWorldData;
  movement?: Partial<MovementConfig>;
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
 * Snapshots carry position, velocity, grounded and stamina. The bookkeeping they do not carry
 * (jump edge, stamina regen timer, the command in effect, the combat state machine) comes from
 * this predictor's own history at `ack`; it follows from the same inputs, so it matches the
 * authority. What it cannot follow (a stagger from being hit or parried) shows up as a
 * disagreement and is corrected like any other.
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

  constructor(options: PredictorOptions, spawn: AuthoritativeMotion) {
    this.sim = createSim({
      seed: 'prediction',
      mode: 'SINGLE_PLAYER',
      systems: MOVEMENT_SYSTEMS,
      staticWorld: options.staticWorld,
      ...(options.movement ? { config: { movement: options.movement } } : {}),
    });
    this.historySize = options.historySize ?? 64;
    this.sim.addPlayer(Predictor.ID, { displayName: Predictor.ID });
    this.sim.setPlayerMotion(Predictor.ID, this.compose(spawn, undefined, 0));
  }

  /**
   * False after a reconcile that had to start from a rounded authoritative state (the prediction
   * disagreed, or there was no exact state yet): ask the authority for its exact motion.
   */
  get synced(): boolean {
    return this.inSync;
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
    for (const seq of this.history.keys()) if (seq < ack) this.history.delete(seq);
    const known = this.history.get(ack);
    let start: AuthoritativeMotion = server;
    if (exact) {
      this.inSync = true;
    } else if (known && agreesWithinWireRounding(known, server)) {
      start = known; // keeps `inSync` as it was: exact only if the chain was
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

  dispose(): void {
    this.sim.dispose();
  }

  private compose(
    server: AuthoritativeMotion,
    known: PlayerMotionState | undefined,
    ack: number,
  ): PlayerMotionState {
    return {
      ...server,
      mode: known?.mode ?? 'IDLE',
      sinceDrain: known?.sinceDrain ?? 0,
      exhausted: known?.exhausted ?? false,
      prevButtons: known?.prevButtons ?? 0,
      lastSeq: ack,
      current: known?.current,
      combat: known?.combat ?? idleCombat(),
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
