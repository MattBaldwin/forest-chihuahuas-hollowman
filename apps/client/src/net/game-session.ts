import type {
  EntityId,
  InputCommand,
  SnapshotMessage,
  TransformState,
  WelcomeMessage,
} from '@fch/protocol';
import {
  bindIntentSink,
  publishEvents,
  publishGameState,
  resetGameState,
} from '../state/game-store';
import { EntityMirror, type MirrorChanges } from './entity-mirror';
import { InputSender } from './input-sender';
import { ServerClock } from './server-clock';
import type { GameTransport, TransportError } from './transport';

export interface GameSessionOptions {
  /** How far behind the estimated server time remote entities are drawn. */
  interpolationDelayMs: number;
  /** Local clock in ms (injectable for tests). */
  now?: () => number;
}

/**
 * One connected game, whatever the transport: feeds snapshots into the entity mirror and the
 * UI store, sends inputs with resend-until-acked, and gives the renderer an interpolated view.
 */
export class GameSession {
  readonly mirror = new EntityMirror();
  readonly clock = new ServerClock();
  readonly inputs = new InputSender();
  private readonly transport: GameTransport;
  private readonly options: GameSessionOptions;
  private readonly now: () => number;
  private readonly unsubscribe: (() => void)[] = [];
  private changeListeners = new Set<(changes: MirrorChanges) => void>();
  private welcomeMessage: WelcomeMessage | null = null;

  constructor(transport: GameTransport, options: GameSessionOptions) {
    this.transport = transport;
    this.options = options;
    this.now = options.now ?? (() => performance.now());
  }

  /** Connect and start mirroring. Rejects with a `TransportError`. */
  async start(): Promise<WelcomeMessage> {
    // Subscribe first: a transport may deliver the first snapshot before connect() resolves.
    this.unsubscribe.push(
      this.transport.onSnapshot((m) => this.receiveSnapshot(m)),
      this.transport.onEvent((m) => publishEvents(m.events)),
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
      publishGameState({ connected: false });
      listener(error);
    });
    this.unsubscribe.push(off);
    return off;
  }

  /** Queue a newly sampled command and send the unacknowledged batch. */
  sendInput(command: InputCommand): void {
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

  stop(): void {
    for (const off of this.unsubscribe.splice(0)) off();
    this.changeListeners.clear();
    this.transport.disconnect();
    bindIntentSink(null);
    resetGameState();
    this.mirror.clear();
  }

  private receiveSnapshot(message: SnapshotMessage): void {
    const changes = this.mirror.apply(message);
    if (this.mirror.tick !== message.tick) return; // stale
    this.clock.observe(message.timeMs, this.now());
    this.inputs.ack(message.ack);
    publishGameState({
      tick: message.tick,
      phase: message.phase,
      entities: this.mirror.toRecord(),
    });
    if (changes.added.length > 0 || changes.removed.length > 0) {
      for (const listener of this.changeListeners) listener(changes);
    }
  }
}
