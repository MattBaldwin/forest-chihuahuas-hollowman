import type { InputCommand } from '@fch/protocol';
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
 * (jump edge, stamina regen timer, the command in effect) comes from this predictor's own
 * history at `ack`; it follows from the same inputs, so it matches the authority.
 */
export class Predictor {
  private readonly sim: Sim;
  private readonly history = new Map<number, PlayerMotionState>();
  private readonly historySize: number;
  private static readonly ID = 'predicted';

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
   * seq > ack, oldest first). Returns the new predicted state.
   */
  reconcile(
    server: AuthoritativeMotion,
    ack: number,
    pending: readonly InputCommand[],
  ): PlayerMotionState {
    for (const seq of this.history.keys()) if (seq < ack) this.history.delete(seq);
    this.sim.setPlayerMotion(Predictor.ID, this.compose(server, this.history.get(ack), ack));
    for (const cmd of pending) {
      if (cmd.seq <= ack) continue;
      this.predict(cmd);
    }
    return this.state;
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
    };
  }
}
