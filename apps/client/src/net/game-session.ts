import type { AuthoritativeMotion } from '@fch/sim';
import type {
  CharacterStatsState,
  EntityId,
  EquipmentState,
  InputCommand,
  SimEvent,
  SnapshotMessage,
  TransformState,
  WelcomeMessage,
} from '@fch/protocol';
import {
  bindIntentSink,
  bindSessionControls,
  changedSlices,
  gameStateNow,
  publishEvents,
  publishGameState,
  publishIntentResult,
  resetGameState,
} from '../state/game-store';
import { applyCommsEvents, applyCommsResult, resetComms } from '../comms/comms-store';
import { BodiesNear } from './bodies-near';
import { EntityMirror, type MirrorChanges } from './entity-mirror';
import { InputPace } from './input-pace';
import { InputSender } from './input-sender';
import { LocalPrediction, motionFromEntity, type PredictorLike } from './local-prediction';
import { meterTransport } from './metered-transport';
import { ServerClock } from './server-clock';
import type { ConnectionChange, GameTransport, TransportError } from './transport';
import { pauseInBackground } from './background-pause';

export interface GameSessionOptions {
  /** How far behind the estimated server time remote entities are drawn. */
  interpolationDelayMs: number;
  /** Enemies the player passes through, as the sim has it (`BodiesNear`); default: none. */
  passable?: (id: EntityId) => boolean;
  /** Local clock in ms (injectable for tests). */
  now?: () => number;
}

/** How long to wait for an exact MOTION before asking again (ms). */
const RESYNC_RETRY_MS = 1000;
/**
 * The longest single player's world waits for the game to be shown (#353): should "shown" never
 * come (an error, a tab put away while loading), the world starts in the end.
 */
export const WORLD_WAIT_MAX_MS = 60_000;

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
  private eventListeners = new Set<(events: readonly SimEvent[]) => void>();
  private welcomeMessage: WelcomeMessage | null = null;
  private createPredictor: ((spawn: AuthoritativeMotion) => PredictorLike) | null = null;
  /** The local player's prediction, once enabled and the player has been seen in a snapshot. */
  prediction: LocalPrediction | null = null;
  private readonly bodies: BodiesNear;
  /** The connection dropped and is being restored; inputs are held back meanwhile. */
  private reconnectingNow = false;
  /**
   * The ack of the newest snapshot whose (wire-rounded) reconcile has not run yet, or null.
   * Reconciliation replays every pending input, so it runs once per frame against the newest
   * snapshot rather than once per snapshot (#179): a client that fell behind would otherwise
   * replay its inputs once for each queued snapshot and fall further behind.
   */
  private deferredAck: number | null = null;
  /** Reconciles run so far (tests, diagnostics). */
  reconcileCount = 0;
  /** Holds the client's ticks back while the authority has commands of ours to spare (#460). */
  private readonly pace = new InputPace();
  /** Single player is paused (the inventory is open, #36): no inputs are sent or predicted. */
  private pausedNow = false;
  /**
   * Single player's world waits at tick 0 until the game is shown (#353): no blow, no clock, no
   * fire burning down behind the loading screen. Separate from `pausedNow` (the bag, the menu,
   * the page away, #406), which it never lifts or is lifted by: the authority holds while either
   * does. The picture is drawn as usual meanwhile.
   */
  private worldWaiting = false;
  private worldWaitTimer: ReturnType<typeof setTimeout> | null = null;
  /** The local player's latest equipment and stats, mirrored into prediction (#39). */
  private ownEquipment: { equipment: EquipmentState; stats: CharacterStatsState } | null = null;

  constructor(transport: GameTransport, options: GameSessionOptions) {
    // Counts message bytes for the stats overlay (#156); a pass-through while nothing reads it.
    this.transport = meterTransport(transport);
    this.options = options;
    this.bodies = new BodiesNear(options.passable);
    this.now = options.now ?? (() => performance.now());
  }

  /** Connect and start mirroring. Rejects with a `TransportError`. */
  async start(): Promise<WelcomeMessage> {
    resetComms();
    // Subscribe first: a transport may deliver the first snapshot before connect() resolves.
    this.unsubscribe.push(
      this.transport.onSnapshot((m) => this.receiveSnapshot(m)),
      this.transport.onEvent((m) => {
        this.receiveEvents(m.events);
        publishEvents(m.events);
        applyCommsEvents(m.events);
        for (const listener of this.eventListeners) listener(m.events);
      }),
      this.transport.onConnectionChange((c) => this.connectionChanged(c)),
      this.transport.onLobby((m) => publishGameState({ lobby: m.lobby })),
      this.transport.onIntentResult((m) => {
        publishIntentResult(m);
        applyCommsResult(m);
      }),
    );
    const welcome = await this.transport.connect();
    this.welcomeMessage = welcome;
    bindIntentSink(this.transport);
    bindSessionControls({ setPaused: (paused) => this.setPaused(paused) });
    // The world waits until the game is shown (#353); the local host starts so (`startHeld`).
    if (welcome.mode === 'SINGLE_PLAYER' && this.transport.setPaused) {
      this.worldWaiting = true;
      this.transport.setPaused(true);
      this.worldWaitTimer = setTimeout(() => this.worldShown(), WORLD_WAIT_MAX_MS);
    }
    // Single player stops while the page is in the background (#406).
    if (welcome.mode === 'SINGLE_PLAYER' && typeof document !== 'undefined') {
      this.unsubscribe.push(pauseInBackground());
    }
    publishGameState({
      mode: welcome.mode,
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

  /** The authority's events as they arrive (combat presentation, #40). */
  onEvents(listener: (events: readonly SimEvent[]) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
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

  get paused(): boolean {
    return this.pausedNow;
  }

  /** Whether single player's world still waits for the game to be shown (#353). */
  get worldWaitsForShown(): boolean {
    return this.worldWaiting;
  }

  /**
   * The game is shown and takes input (#353): the world starts. Its first step is one tick,
   * however long loading took (the host times afresh on resuming, and so does the clock here).
   */
  worldShown(): void {
    if (!this.worldWaiting) return;
    this.worldWaiting = false;
    if (this.worldWaitTimer !== null) clearTimeout(this.worldWaitTimer);
    this.worldWaitTimer = null;
    if (this.pausedNow) return;
    this.transport.setPaused?.(false);
    this.clock.reset();
  }

  /**
   * Pause or resume the game (#36). Only single player pauses: in multiplayer the world never
   * stops for one player, so this does nothing and returns false. While paused the authority
   * runs no ticks, so no inputs are sent (the character would otherwise be predicted moving).
   * Resuming restarts the server clock, which stood still meanwhile, so remote entities are not
   * drawn ahead of the snapshots that come next.
   */
  setPaused(paused: boolean): boolean {
    if (this.welcomeMessage?.mode !== 'SINGLE_PLAYER' || !this.transport.setPaused) return false;
    if (this.pausedNow === paused) return paused;
    this.pausedNow = paused;
    // While the world waits for the game to be shown it stays held either way (#353).
    if (!this.worldWaiting) {
      this.transport.setPaused(paused);
      if (!paused) this.clock.reset();
    }
    return paused;
  }

  /**
   * Apply a newly sampled command locally (prediction), then send the unacknowledged batch.
   * While reconnecting, the player's character stands idle on the server, so it does here too.
   */
  sendInput(command: InputCommand): void {
    if (this.reconnectingNow || this.pausedNow || this.worldWaiting) return;
    this.reconcilePending();
    this.prediction?.predict(command);
    this.transport.sendInput(this.inputs.push(command));
  }

  /** How far the client's own ticks go in a frame of `dt` seconds: slower for a while after a hitch. */
  inputSeconds(dt: number): number {
    return this.reconnectingNow || this.pausedNow ? dt : this.pace.seconds(dt);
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

  /**
   * Run the deferred reconciliation, if a snapshot arrived since the last one: once, against the
   * newest snapshot, with the inputs still pending now. Call it once per frame before reading
   * the prediction. Reconciling the newest snapshot gives the same state as reconciling each in
   * turn: every reconcile rewinds to its snapshot's ack and replays everything after it, so only
   * the last one's start survives (to within wire rounding; see `Predictor.reconcile`).
   */
  reconcilePending(): void {
    const ack = this.deferredAck;
    if (ack === null) return;
    this.deferredAck = null;
    const id = this.welcomeMessage?.entityId;
    const entity = id === undefined ? undefined : this.mirror.get(id);
    const motion = entity ? motionFromEntity(entity) : null;
    if (motion) this.reconcileLocal(motion, ack, false);
  }

  stop(): void {
    for (const off of this.unsubscribe.splice(0)) off();
    this.deferredAck = null;
    this.changeListeners.clear();
    this.transport.disconnect();
    this.prediction?.dispose();
    this.prediction = null;
    this.createPredictor = null;
    bindIntentSink(null);
    bindSessionControls(null);
    this.pausedNow = false;
    this.worldWaiting = false;
    if (this.worldWaitTimer !== null) clearTimeout(this.worldWaitTimer);
    this.worldWaitTimer = null;
    resetGameState();
    resetComms();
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
    this.pace.reset();
    this.deferredAck = null;
    this.prediction?.dispose();
    this.prediction = null;
    publishGameState({
      reconnecting: false,
      localPlayerId: change.welcome.playerId,
      localEntityId: change.welcome.entityId,
    });
  }

  private reconcileLocal(motion: AuthoritativeMotion, ack: number, exact: boolean): void {
    if (exact) this.resyncAskedAt = null;
    if (!this.prediction && this.createPredictor) {
      this.prediction = new LocalPrediction(this.createPredictor(motion));
      const own = this.ownEquipment;
      if (own) this.prediction.setEquipment(own.equipment, own.stats);
    }
    if (!this.prediction) return;
    this.reconcileCount++;
    this.prediction.setOthers(this.bodies.read(this.mirror.all(), motion), ack);
    this.prediction.reconcile(motion, ack, this.inputs.pending, exact);
    if (!this.prediction.synced) this.askForResync();
  }

  /**
   * Keep prediction's stats and weapon equal to the authority's: the server sends the player's
   * own `EQUIPMENT_CHANGED` (privately) on join, reconnect and every change.
   */
  private receiveEvents(events: readonly SimEvent[]): void {
    const own = this.welcomeMessage?.entityId;
    for (const e of events) {
      if (e.type === 'INPUTS_WAITING' && e.entityId === own) this.pace.waiting(e.ticks);
      if (e.type !== 'EQUIPMENT_CHANGED' || e.entityId !== own) continue;
      this.ownEquipment = { equipment: e.equipment, stats: e.stats };
      this.prediction?.setEquipment(e.equipment, e.stats);
    }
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
    if (message.motion) {
      // Exact motion (MOTION, at most once a second) is reconciled at once: it is the start a
      // later rounded snapshot is checked against, and the inputs after its ack are dropped by
      // the next ack. It supersedes any older deferred reconcile.
      this.deferredAck = null;
      this.reconcileLocal(message.motion, message.ack, true);
    } else {
      // Wire-rounded: read from the mirror when the frame reconciles (`reconcilePending`).
      this.deferredAck = message.ack;
    }
    // Only the slices whose values changed: unchanged entities keep their objects (the mirror
    // shares structure), so selectors over them see nothing new and React does not re-render.
    publishGameState(
      // Against the state as it is now, a running batch's writes included (#406): the store
      // alone is behind until the batch ends.
      changedSlices(gameStateNow(), {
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
