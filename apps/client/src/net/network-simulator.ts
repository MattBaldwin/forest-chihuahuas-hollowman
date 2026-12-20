import type {
  EventsMessage,
  InputCommand,
  Intent,
  IntentResultMessage,
  LobbyMessage,
  SnapshotMessage,
  WelcomeMessage,
} from '@fch/protocol';
import { Emitter } from './emitter';
import type { ConnectionChange, GameTransport, TransportError } from './transport';

/** Dev-only network conditions applied on top of any transport. */
export interface NetworkConditions {
  /** Added round-trip time in ms; each direction gets half. */
  latencyMs: number;
  /** Extra random one-way delay in [0, jitterMs]. */
  jitterMs: number;
  /** Probability in [0, 1] that an INPUT or SNAPSHOT message (or an ACK) is dropped. */
  loss: number;
  /**
   * Apply the conditions to the raw messages inside the multiplayer transport, below the snapshot
   * decoder (`?netsim=wire`), so the delta and acknowledgement chain sees the loss and the delay
   * (ADR 0027). Otherwise they apply to decoded messages, around any transport.
   */
  wire?: boolean;
}

export const NO_NETWORK_CONDITIONS: NetworkConditions = { latencyMs: 0, jitterMs: 0, loss: 0 };

/**
 * Read `?lag=150&jitter=20&loss=0.05` (ms, ms, 0..1), and `&netsim=wire` for the wire layer.
 * Returns null when none of lag, jitter and loss are set, so the simulator is skipped entirely.
 */
export function parseNetworkConditions(search: string): NetworkConditions | null {
  const params = new URLSearchParams(search);
  if (!['lag', 'jitter', 'loss'].some((k) => params.has(k))) return null;
  const num = (key: string, max: number) => {
    const v = Number(params.get(key));
    return Number.isFinite(v) ? Math.min(Math.max(v, 0), max) : 0;
  };
  const conditions: NetworkConditions = {
    latencyMs: num('lag', 5000),
    jitterMs: num('jitter', 2000),
    loss: num('loss', 1),
  };
  if (params.get('netsim') === 'wire') conditions.wire = true;
  return conditions;
}

export interface SimulatorClock {
  now(): number;
  schedule(fn: () => void, delayMs: number): void;
  random(): number;
}

export const browserClock: SimulatorClock = {
  now: () => performance.now(),
  schedule: (fn, delay) => void setTimeout(fn, delay),
  // Client-only dev tooling: not part of the deterministic sim.
  random: () => Math.random(),
};

/**
 * One direction of a link. Messages are delayed by half the latency plus jitter and never
 * reordered (WebSockets run over TCP, so jitter shows up as bunching, not reordering).
 * Only messages marked `droppable` can be lost; the rest model TCP's reliable delivery.
 */
export class NetworkLink {
  private lastDelivery = 0;
  private readonly conditions: NetworkConditions;
  private readonly clock: SimulatorClock;

  constructor(conditions: NetworkConditions, clock: SimulatorClock) {
    this.conditions = conditions;
    this.clock = clock;
  }

  send(deliver: () => void, droppable: boolean): void {
    const { latencyMs, jitterMs, loss } = this.conditions;
    if (droppable && loss > 0 && this.clock.random() < loss) return;
    const now = this.clock.now();
    const at = Math.max(this.lastDelivery, now + latencyMs / 2 + this.clock.random() * jitterMs);
    this.lastDelivery = at;
    this.clock.schedule(deliver, at - now);
  }
}

/** Wraps a transport and degrades it: latency, jitter and loss in both directions. */
export class SimulatedNetworkTransport implements GameTransport {
  private readonly inner: GameTransport;
  private readonly up: NetworkLink;
  private readonly down: NetworkLink;
  private readonly snapshots = new Emitter<SnapshotMessage>();
  private readonly events = new Emitter<EventsMessage>();
  private readonly intentResults = new Emitter<IntentResultMessage>();
  private readonly unsubscribe: (() => void)[] = [];
  private closed = false;
  private nextRequestId = 1;
  /** Inner request id → the id this transport returned to the caller. */
  private readonly requestIds = new Map<number, number>();

  constructor(
    inner: GameTransport,
    conditions: NetworkConditions,
    clock: SimulatorClock = browserClock,
  ) {
    this.inner = inner;
    this.up = new NetworkLink(conditions, clock);
    this.down = new NetworkLink(conditions, clock);
    const relay =
      <T>(emitter: Emitter<T>, droppable: boolean) =>
      (message: T) =>
        this.down.send(() => {
          if (!this.closed) emitter.emit(message);
        }, droppable);
    this.unsubscribe.push(
      inner.onSnapshot(relay(this.snapshots, true)),
      inner.onEvent(relay(this.events, false)),
      inner.onIntentResult((message) => {
        const requestId = this.requestIds.get(message.requestId);
        if (requestId === undefined) return;
        this.requestIds.delete(message.requestId);
        relay(this.intentResults, false)({ ...message, requestId });
      }),
    );
  }

  connect(): Promise<WelcomeMessage> {
    return this.inner.connect();
  }

  sendInput(commands: readonly InputCommand[]): void {
    const batch = [...commands];
    this.up.send(() => {
      if (!this.closed) this.inner.sendInput(batch);
    }, true);
  }

  /** Pausing is local control, not game traffic: it is never delayed or dropped. */
  setPaused(paused: boolean): void {
    if (!this.closed) this.inner.setPaused?.(paused);
  }

  requestResync(): void {
    this.up.send(() => {
      if (!this.closed) this.inner.requestResync?.();
    }, false);
  }

  sendIntent(intent: Intent): number {
    // The caller needs an id now; the inner transport only assigns one when the delayed send
    // happens, so results are mapped back to this id.
    const requestId = this.nextRequestId++;
    this.up.send(() => {
      if (!this.closed) this.requestIds.set(this.inner.sendIntent(intent), requestId);
    }, false);
    return requestId;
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

  onLobby(handler: (message: LobbyMessage) => void): () => void {
    return this.inner.onLobby(handler);
  }

  onConnectionChange(handler: (change: ConnectionChange) => void): () => void {
    return this.inner.onConnectionChange(handler);
  }

  onDisconnect(handler: (error: TransportError) => void): () => void {
    return this.inner.onDisconnect(handler);
  }

  disconnect(): void {
    this.closed = true;
    for (const off of this.unsubscribe) off();
    this.inner.disconnect();
  }
}
