import type {
  ClientMessage,
  EventsMessage,
  InputCommand,
  InputMessage,
  Intent,
  IntentMessage,
  IntentResultMessage,
  SnapshotMessage,
  WelcomeMessage,
} from '@fch/protocol';
import { simTimings } from '../engine/perf/sim-timings';
import { Emitter } from './emitter';
import type { LocalGameOptions } from './local-host';
import { SnapshotReceiver } from './snapshot-receiver';
import { TransportError, type GameTransport } from './transport';
import type { FromWorker, ToWorker } from './worker/messages';
import { ALIVE_EVERY_MS } from './worker/outbox';
import { batchGameState } from '../state/game-store';
import { simMessages } from './sim-messages';

/** The part of a `Worker` the transport uses (a fake in tests). */
export interface WorkerPort {
  postMessage(message: ToWorker): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<FromWorker>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent<FromWorker>) => void): void;
  removeEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

let nextGameId = 1;

/**
 * Single player: the same sim, hosted in a Web Worker, behind the same `GameTransport`
 * interface and protocol messages as multiplayer. Nothing above the transport can tell the
 * difference. Works with no network once the worker has loaded.
 */
export class WorkerTransport implements GameTransport {
  private readonly worker: WorkerPort;
  private readonly options: LocalGameOptions;
  private readonly release: (worker: WorkerPort) => void;
  private readonly gameId = nextGameId++;
  private readonly onMessage = (event: MessageEvent<FromWorker>) => this.receive(event.data);
  private readonly onError = (event: ErrorEvent) => this.fail(String(event.message));
  private nextRequestId = 1;
  private closed = false;
  /** The worker reported FATAL or an error: it is never handed back for another game (#161). */
  private broken = false;
  private unfollowTimings: (() => void) | null = null;
  /** Says the page is alive every `ALIVE_EVERY_MS` (#406); it stops when the page stalls. */
  private aliveTimer: ReturnType<typeof setInterval> | null = null;
  private welcome: ((message: WelcomeMessage) => void) | null = null;
  private failure: ((error: TransportError) => void) | null = null;
  private readonly snapshots = new Emitter<SnapshotMessage>();
  private readonly events = new Emitter<EventsMessage>();
  private readonly intentResults = new Emitter<IntentResultMessage>();
  private readonly disconnects = new Emitter<TransportError>();
  /** Decodes the binary snapshots the worker posts and acknowledges them (ADR 0027). */
  private readonly receiver = new SnapshotReceiver((tick) => {
    if (!this.closed) this.post({ type: 'ACK', tick });
  });

  /**
   * `release` hands the worker back when the game ends (the pool keeps it for the next game,
   * which also keeps single player working offline); by default it is terminated.
   */
  constructor(
    worker: WorkerPort,
    options: LocalGameOptions,
    release: (worker: WorkerPort) => void = (w) => w.terminate(),
  ) {
    this.worker = worker;
    this.options = options;
    this.release = release;
    worker.addEventListener('message', this.onMessage);
    worker.addEventListener('error', this.onError);
  }

  connect(): Promise<WelcomeMessage> {
    return new Promise((resolve, reject) => {
      this.welcome = resolve;
      this.failure = reject;
      this.worker.postMessage({ type: 'START', gameId: this.gameId, options: this.options });
      this.profile(simTimings.wanted);
      this.unfollowTimings = simTimings.onWanted((on) => this.profile(on));
      this.aliveTimer = setInterval(() => {
        if (!this.closed) this.worker.postMessage({ type: 'ALIVE', gameId: this.gameId });
      }, ALIVE_EVERY_MS);
    });
  }

  sendInput(commands: readonly InputCommand[]): void {
    if (commands.length > 0 && !this.closed) {
      const message: InputMessage = { type: 'INPUT', commands: [...commands] };
      const ackTick = this.receiver.takeAck();
      if (ackTick !== undefined) message.ackTick = ackTick;
      this.post(message);
    }
  }

  requestResync(): void {
    if (!this.closed) this.post({ type: 'RESYNC' });
  }

  setPaused(paused: boolean): void {
    if (!this.closed) this.worker.postMessage({ type: 'PAUSE', gameId: this.gameId, paused });
  }

  sendIntent(intent: Intent): number {
    const message: IntentMessage = { type: 'INTENT', requestId: this.nextRequestId++, intent };
    if (!this.closed) this.post(message);
    return message.requestId;
  }

  onSnapshot(handler: (message: SnapshotMessage) => void): () => void {
    return this.snapshots.on(handler);
  }

  onEvent(handler: (message: EventsMessage) => void): () => void {
    return this.events.on(handler);
  }

  onIntentResult(handler: (message: IntentResultMessage) => void): () => void {
    return this.intentResults.on(handler);
  }

  /** Single player has no lobby. */
  onLobby(): () => void {
    return () => undefined;
  }

  /** The worker is in this page: there is no connection to lose. */
  onConnectionChange(): () => void {
    return () => undefined;
  }

  onDisconnect(handler: (error: TransportError) => void): () => void {
    return this.disconnects.on(handler);
  }

  disconnect(): void {
    if (this.closed) return;
    this.closed = true;
    this.receiver.dispose();
    simTimings.set(null);
    this.unfollowTimings?.();
    this.unfollowTimings = null;
    if (this.aliveTimer !== null) clearInterval(this.aliveTimer);
    this.aliveTimer = null;
    this.worker.postMessage({ type: 'STOP', gameId: this.gameId });
    this.worker.removeEventListener('message', this.onMessage);
    this.worker.removeEventListener('error', this.onError);
    // A worker whose sim failed (a failed Rapier load, a crash) would fail every later game too.
    if (this.broken) this.worker.terminate();
    else this.release(this.worker);
  }

  private profile(on: boolean): void {
    if (!this.closed) this.worker.postMessage({ type: 'PROFILE', gameId: this.gameId, on });
  }

  private post(message: ClientMessage): void {
    this.worker.postMessage({ type: 'CLIENT', gameId: this.gameId, message });
  }

  private receive(data: FromWorker): void {
    const from = performance.now();
    this.take(data);
    simMessages.busyMs += performance.now() - from;
  }

  private take(data: FromWorker): void {
    if (this.closed || data.type === 'READY' || data.gameId !== this.gameId) return;
    if (data.type === 'FATAL') {
      this.fail(data.message);
      return;
    }
    if (data.type === 'PERF') {
      if (simTimings.wanted) simTimings.set(data.timings);
      return;
    }
    if (data.type === 'BATCH') {
      // Held while the page was silent (#406): every message is handled, in order, and the UI
      // hears the result as one store write.
      // One message that throws is reported and skipped: the rest are still handled.
      batchGameState(() => {
        for (const m of data.messages) {
          try {
            this.receive(m);
          } catch (error) {
            reportBatchError(error);
          }
        }
      });
      return;
    }
    const message = data.message;
    if (simMessages.drop && message.type !== 'WELCOME' && message.type !== 'INTENT_RESULT') return;
    switch (message.type) {
      case 'WELCOME':
        this.welcome?.(message);
        this.welcome = this.failure = null;
        break;
      case 'SNAPSHOT': {
        const snapshot = this.receiver.snapshot(message.bytes);
        if (snapshot) this.snapshots.emit(snapshot);
        break;
      }
      case 'ROSTER':
        this.receiver.roster(message);
        break;
      case 'MOTION':
        this.receiver.exactMotion(message);
        break;
      case 'EVENTS':
        this.events.emit(message);
        break;
      case 'INTENT_RESULT':
        this.intentResults.emit(message);
        break;
      default:
        break; // ERROR: not sent by the local host
    }
  }

  private fail(detail: string): void {
    this.broken = true;
    const error = new TransportError('INTERNAL', detail);
    if (this.failure) {
      this.failure(error);
      this.welcome = this.failure = null;
    } else {
      this.disconnects.emit(error);
    }
  }
}

/** A message in a held batch threw (#406): said once, in the console, and the batch goes on. */
function reportBatchError(error: unknown): void {
  const e = error instanceof Error ? error : new Error(String(error));
  console.error(`[transport] a held message threw: ${e.message}`, e.stack ?? '');
}
