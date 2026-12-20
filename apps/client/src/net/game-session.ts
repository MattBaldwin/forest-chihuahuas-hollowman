import type { AuthoritativeMotion } from '@fch/sim';
import type {
  EntityId,
  InputCommand,
  SnapshotMessage,
  TransformState,
  WelcomeMessage,
} from '@fch/protocol';
import {
  bindIntentSink,
  changedSlices,
  gameStore,
  publishEvents,
  publishGameState,
  resetGameState,
} from '../state/game-store';
import { EntityMirror, type MirrorChanges } from './entity-mirror';
import { InputSender } from './input-sender';
import { LocalPrediction, motionFromEntity, type PredictorLike } from './local-prediction';
import { meterTransport } from './metered-transport';
import { ServerClock } from './server-clock';
import type { ConnectionChange, GameTransport, TransportError } from './transport';

export interface GameSessionOptions {
  /** How far behind the estimated server time remote entities are drawn. */
  interpolationDelayMs: number;
  /** Local clock in ms (injectable for tests). */
  now?: () => number;
}

/** How long to wait for an exact MOTION before asking again (ms). */
const RESYNC_RETRY_MS = 1000;

/**
 * One connected game, whatever the transport: feeds snapshots into the entity mirror and the
 * UI store, sends inputs with resend-until-acked, and gives the renderer an interpolated view.
 */
export class GameSession {
  readonly mirror = new EntityMirror();
  readonly clock = new ServerClock();
  inputs = new InputSender();
  private readonly transport: GameTransport;
  private readonly options: GameSessionOptions;
  private readonly now: () => number;
  /** When the last RESYNC was sent (ms), until an exact MOTION answers it. */
  private resyncAskedAt: number | null = null;
  private readonly unsubscribe: (() => void)[] = [];
  private changeListeners = new Set<(changes: MirrorChanges) => void>();
  private welcomeMessage: WelcomeMessage | null = null;
  private createPredictor: ((spawn: AuthoritativeMotion) => PredictorLike) | null = null;
  /** The local player's prediction, once enabled and the player has been seen in a snapshot. */
  prediction: LocalPrediction | null = null;
  /** The connection dropped and is being restored; inputs are held back meanwhile. */
  private reconnectingNow = false;

  constructor(transport: GameTransport, options: GameSessionOptions) {
    // Counts message bytes for the stats overlay (#156); a pass-through while nothing reads it.
    this.transport = meterTransport(transport);
    this.options = options;
    this.now = options.now ?? (() => performance.now());
  }

  /** Connect and start mirroring. Rejects with a `TransportError`. */
  async start(): Promise<WelcomeMessage> {
    // Subscribe first: a transport may deliver the first snapshot before connect() resolves.
    this.unsubscribe.push(
      this.transport.onSnapshot((m) => this.receiveSnapshot(m)),
      this.transport.onEvent((m) => publishEvents(m.events)),
      this.transport.onConnectionChange((c) => this.connectionChanged(c)),
      this.transport.onLobby((m) => publishGameState({ lobby: m.lobby })),
    );
    const welcome = await this.transport.connect();
    this.welcomeMessage = welcome;
    bindIntentSink(this.transport);
    publishGameState({
      connected: true,
      localPlayerId: welcome.playerId,
      localEntityId: welcome.entityId,
      gameCode: welcome.code,
    });
    return welcome;
  }

  get welcome(): WelcomeMessage | null {
    return this.welcomeMessage;
  }

  onChange(listener: (changes: MirrorChanges) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  onDisconnect(listener: (error: TransportError) => void): () => void {
    const off = this.transport.onDisconnect((error) => {
      publishGameState({ connected: false, reconnecting: false });
      listener(error);
    });
    this.unsubscribe.push(off);
    return off;
  }

  /**
   * Predict the local player from now on. `create` builds a predictor at the player's
   * authoritative state; it is called with the next snapshot that contains the player.
   */
  enablePrediction(create: (spawn: AuthoritativeMotion) => PredictorLike): void {
    this.createPredictor = create;
  }

  get reconnecting(): boolean {
    return this.reconnectingNow;
  }

  /**
   * Apply a newly sampled command locally (prediction), then send the unacknowledged batch.
   * While reconnecting, the player's character stands idle on the server, so it does here too.
   */
  sendInput(command: InputCommand): void {
    if (this.reconnectingNow) return;
    this.prediction?.predict(command);
    this.transport.sendInput(this.inputs.push(command));
  }

  /** Sim time to draw remote entities at, or null before the first snapshot. */
  renderTime(): number | null {
    const serverNow = this.clock.serverNow(this.now());
    return serverNow === null ? null : serverNow - this.options.interpolationDelayMs;
  }

  /** An entity's interpolated transform at the current render time. */
  transform(id: EntityId): TransformState | undefined {
    const time = this.renderTime();
    return time === null ? undefined : this.mirror.transformAt(id, time);
  }

  /** `transform`, written into `out` (no allocation). Returns `out`, or undefined. */
  transformInto(id: EntityId, out: TransformState): TransformState | undefined {
    const time = this.renderTime();
    return time === null ? undefined : this.mirror.transformInto(id, time, out);
  }

  stop(): void {
    for (const off of this.unsubscribe.splice(0)) off();
    this.changeListeners.clear();
    this.transport.disconnect();
    this.prediction?.dispose();
    this.prediction = null;
    this.createPredictor = null;
    bindIntentSink(null);
    resetGameState();
    this.mirror.clear();
  }

  private connectionChanged(change: ConnectionChange): void {
    if (change.state === 'RECONNECTING') {
      this.reconnectingNow = true;
      publishGameState({ reconnecting: true });
      return;
    }
    // Same player and entity; the server restarted input numbering and the character may have
    // moved (pushed, hurt) meanwhile, so start acks and prediction over from its new state.
    this.reconnectingNow = false;
    this.welcomeMessage = change.welcome;
    this.inputs = new InputSender();
    this.prediction?.dispose();
    this.prediction = null;
    publishGameState({
      reconnecting: false,
      localPlayerId: change.welcome.playerId,
      localEntityId: change.welcome.entityId,
    });
  }

  private reconcileLocal(message: SnapshotMessage): void {
    const id = this.welcomeMessage?.entityId;
    const entity = id === undefined ? undefined : this.mirror.get(id);
    // Exact motion (MOTION) when the server sent it; else the wire-rounded entity.
    const motion = message.motion ?? (entity ? motionFromEntity(entity) : null);
    if (!motion) return;
    const exact = message.motion !== undefined;
    if (exact) this.resyncAskedAt = null;
    if (!this.prediction && this.createPredictor) {
      this.prediction = new LocalPrediction(this.createPredictor(motion));
    }
    if (!this.prediction) return;
    this.prediction.reconcile(motion, message.ack, this.inputs.pending, exact);
    if (!this.prediction.synced) this.askForResync();
  }

  /** One RESYNC in flight at a time; ask again if no exact motion came back within a second. */
  private askForResync(): void {
    const now = this.now();
    if (this.resyncAskedAt !== null && now - this.resyncAskedAt < RESYNC_RETRY_MS) return;
    this.resyncAskedAt = now;
    this.transport.requestResync?.();
  }

  private receiveSnapshot(message: SnapshotMessage): void {
    const changes = this.mirror.apply(message);
    if (this.mirror.tick !== message.tick) return; // stale
    this.clock.observe(message.timeMs, this.now());
    this.inputs.ack(message.ack);
    this.reconcileLocal(message);
    // Only the slices whose values changed: unchanged entities keep their objects (the mirror
    // shares structure), so selectors over them see nothing new and React does not re-render.
    publishGameState(
      changedSlices(gameStore.getState(), {
        tick: message.tick,
        phase: message.phase,
        entities: this.mirror.toRecord(),
      }),
    );
    if (changes.added.length > 0 || changes.removed.length > 0) {
      for (const listener of this.changeListeners) listener(changes);
    }
  }
}
