import {
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  SERVER_TICK_HZ,
  TICK_MS,
  fullSnapshotMessage,
  type EventsMessage,
  type InputCommand,
  type Intent,
  type IntentResultMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import type { Sim, StaticWorldData } from '@fch/sim';
import { TickClock } from '../engine/tick-clock';
import { botInput } from '../scenes/test-bots';
import { Emitter } from './emitter';
import type { GameTransport, TransportError } from './transport';

export interface LocalTransportOptions {
  seed: string;
  displayName: string;
  staticWorld?: StaticWorldData;
  /** Scripted test bots to fill the world with (the test scene uses MAX_PLAYERS − 1). */
  bots?: number;
}

const LOCAL_PLAYER_ID = 'local';
/** Never catch up more than this many ticks at once (after a stall or a background tab). */
const MAX_TICKS_PER_UPDATE = 5;

/**
 * Runs the sim on the main thread behind the `GameTransport` interface. Single player moves
 * into a Web Worker with the same protocol (#18); until then this keeps the in-game test scene
 * working with exactly the client code path multiplayer uses. Ticks run on a timer, like the
 * server; the sim is loaded on demand so its WASM stays out of the menu bundle.
 */
export class LocalTransport implements GameTransport {
  private readonly options: LocalTransportOptions;
  private sim: Sim | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private readonly clock = new TickClock(SERVER_TICK_HZ);
  private nextRequestId = 1;
  private readonly snapshots = new Emitter<SnapshotMessage>();
  private readonly events = new Emitter<EventsMessage>();
  private readonly intentResults = new Emitter<IntentResultMessage>();
  private readonly disconnects = new Emitter<TransportError>();

  constructor(options: LocalTransportOptions) {
    this.options = options;
  }

  async connect(): Promise<WelcomeMessage> {
    const { createSim, initSim } = await import('@fch/sim');
    await initSim();
    const sim = createSim({
      seed: this.options.seed,
      mode: 'SINGLE_PLAYER',
      ...(this.options.staticWorld ? { staticWorld: this.options.staticWorld } : {}),
    });
    this.sim = sim;
    const entityId = sim.addPlayer(LOCAL_PLAYER_ID, { displayName: this.options.displayName });
    const bots = Math.min(this.options.bots ?? 0, MAX_PLAYERS - 1);
    for (let b = 1; b <= bots; b++) sim.addPlayer(`bot-${b}`, { displayName: `bot-${b}` });

    this.last = performance.now();
    this.timer = setInterval(() => this.update(), TICK_MS / 2);
    queueMicrotask(() => this.publish());
    return {
      type: 'WELCOME',
      protocolVersion: PROTOCOL_VERSION,
      playerId: LOCAL_PLAYER_ID,
      entityId,
      mode: sim.mode,
      code: null,
      seed: this.options.seed,
      tick: sim.tick,
    };
  }

  private update(): void {
    const sim = this.sim;
    if (!sim) return;
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    const bots = Math.min(this.options.bots ?? 0, MAX_PLAYERS - 1);
    const ticks = Math.min(this.clock.advance(dt), MAX_TICKS_PER_UPDATE);
    for (let t = 0; t < ticks; t++) {
      // Bots get one scripted input per tick, so they move like real players.
      const tick = sim.tick + 1;
      for (let b = 1; b <= bots; b++) sim.applyInput(`bot-${b}`, botInput(b, tick, tick));
      sim.tickOnce();
    }
    if (ticks > 0) this.publish();
  }

  private publish(): void {
    const sim = this.sim;
    if (!sim) return;
    this.snapshots.emit(
      fullSnapshotMessage(sim.snapshot(), sim.lastProcessedInput(LOCAL_PLAYER_ID)),
    );
    const events = sim.events.drain();
    if (events.length > 0) this.events.emit({ type: 'EVENTS', events });
  }

  sendInput(commands: readonly InputCommand[]): void {
    for (const cmd of commands) this.sim?.applyInput(LOCAL_PLAYER_ID, cmd);
  }

  sendIntent(_intent: Intent): number {
    const requestId = this.nextRequestId++;
    queueMicrotask(() =>
      this.intentResults.emit({
        type: 'INTENT_RESULT',
        requestId,
        ok: false,
        reason: 'UNSUPPORTED_INTENT',
      }),
    );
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

  onDisconnect(handler: (error: TransportError) => void): () => void {
    return this.disconnects.on(handler);
  }

  disconnect(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.sim?.dispose();
    this.sim = null;
  }
}
