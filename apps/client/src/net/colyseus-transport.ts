import { Client, MatchMakeError, ServerError, type Room } from '@colyseus/sdk';
import {
  HOST_GAME_PATH,
  decodeMotion,
  PROTOCOL_VERSION,
  RECONNECT_WINDOW_MS,
  isErrorCode,
  joinGamePath,
  type Appearance,
  type EventsMessage,
  type GameErrorResponse,
  type InputCommand,
  type Intent,
  type InputMessage,
  type IntentMessage,
  type IntentResultMessage,
  type JoinGameOptions,
  type JoinGameResponse,
  type LobbyMessage,
  type RosterMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import { sameWorldVersion, type WorldVersion } from '@fch/worldgen';
import { clientWorldVersion } from '../world-version';
import { Emitter } from './emitter';
import {
  browserClock,
  NetworkLink,
  type NetworkConditions,
  type SimulatorClock,
} from './network-simulator';
import { SnapshotReceiver } from './snapshot-receiver';
import { clearResumeTicket, saveResumeTicket, type ResumeTicket } from './resume-ticket';
import { TransportError, type ConnectionChange, type GameTransport } from './transport';

/** An HTTP endpoint under the server URL, keeping any path it has (`/ws` + `/games`). */
export function serverEndpoint(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** Host a new game, join one by code, or take back this tab's seat after a reload. */
export type MultiplayerRequest =
  { host: true } | { host: false; code: string } | { resume: ResumeTicket };

/** The part of the Colyseus client this transport uses (a fake in tests). */
export type ColyseusClientLike = Pick<Client, 'consumeSeatReservation' | 'reconnect'>;

/**
 * Automatic reconnection: retry with exponential backoff from 250 ms up to every 5 s, for as
 * long as the server holds the seat. The SDK's own default gives up after ~1 minute and not at
 * all in a room's first 5 s, both shorter than `RECONNECT_WINDOW_MS`.
 */
export const RECONNECT_MIN_DELAY_MS = 250;
export const RECONNECT_MAX_DELAY_MS = 5_000;
/** Keep trying a little past the server's window, so a late retry is not cut short. */
const RECONNECT_GRACE_MS = 5_000;

export interface ColyseusTransportOptions {
  /** Server base URL, e.g. `http://localhost:2567`. */
  serverUrl: string;
  request: MultiplayerRequest;
  displayName: string;
  appearance?: Appearance;
  /** How long to wait for WELCOME after the socket opens. */
  welcomeTimeoutMs?: number;
  /** How long the server keeps a dropped seat. */
  reconnectWindowMs?: number;
  /**
   * Dev and test builds only (`?netsim=wire`): delay and drop the room's raw messages, below the
   * snapshot decoder. Snapshots, inputs and acks can be lost; everything else is only delayed.
   */
  network?: NetworkConditions;
  /** Injectable for tests. */
  networkClock?: SimulatorClock;
  /** Injectable for tests. */
  fetch?: typeof fetch;
  client?: ColyseusClientLike;
  /** This build's worldgen version and content hash (#149); defaults to `clientWorldVersion()`. */
  worldVersion?: WorldVersion;
}

const DEFAULT_WELCOME_TIMEOUT_MS = 10_000;

/**
 * Multiplayer transport: HTTP host/join by code, then a Colyseus room over WebSocket.
 * A dropped connection is retried automatically while the server holds the seat; the
 * reconnection token is also kept in `sessionStorage`, so a reload can resume the game.
 */
export class ColyseusTransport implements GameTransport {
  private readonly options: ColyseusTransportOptions;
  private readonly client: ColyseusClientLike;
  private room: Room | null = null;
  private closing = false;
  private welcomed = false;
  /** Set while a dropped connection is being retried; fires when the seat is surely gone. */
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private expired = false;
  /** Counts dropped connections, so a message delayed on the simulated wire knows its own. */
  private epoch = 0;
  private readonly connectionChanges = new Emitter<ConnectionChange>();
  private readonly lobbies = new Emitter<LobbyMessage>();
  /** The newest lobby state, replayed to late subscribers (it can arrive with WELCOME). */
  private lastLobby: LobbyMessage | null = null;
  private nextRequestId = 1;
  private readonly snapshots = new Emitter<SnapshotMessage>();
  private readonly events = new Emitter<EventsMessage>();
  private readonly intentResults = new Emitter<IntentResultMessage>();
  private readonly disconnects = new Emitter<TransportError>();
  /** Decodes the binary snapshots and acknowledges them (ADR 0027). */
  private readonly receiver = new SnapshotReceiver(
    (tick) => {
      if (!this.reconnecting) this.send('ACK', { type: 'ACK', tick }, true);
    },
    undefined,
    () => this.incompatible(),
  );
  /** The simulated wire (`network`), one link per direction; null on a real connection. */
  private readonly wire: { up: NetworkLink; down: NetworkLink } | null;
  /** The game code, once connected. */
  code: string | null = null;

  constructor(options: ColyseusTransportOptions) {
    this.options = options;
    this.client = options.client ?? new Client(options.serverUrl);
    const { network, networkClock = browserClock } = options;
    this.wire = network
      ? { up: new NetworkLink(network, networkClock), down: new NetworkLink(network, networkClock) }
      : null;
  }

  /** Deliver a received message, through the simulated wire when there is one. */
  private inbound<T>(handler: (message: T) => void, droppable = false): (message: T) => void {
    const wire = this.wire;
    if (!wire) return handler;
    return (message) =>
      wire.down.send(() => {
        if (!this.closing) handler(message);
      }, droppable);
  }

  /**
   * Send a message, through the simulated wire when there is one.
   *
   * A droppable message (INPUT, ACK) only ever goes out on the open connection it was sent on.
   * The SDK queues anything sent while its socket is not open and replays it after a reconnect,
   * but the server restarts input numbering on reconnect (ADR 0007): a replayed old INPUT, with a
   * high `seq`, would make it ignore the new numbering's inputs until they catch up. Dropping is
   * safe: unacknowledged commands go again in the next INPUT, and a newer ACK supersedes.
   */
  private send(type: string, message: unknown, droppable: boolean): void {
    const epoch = this.epoch;
    const go = () => {
      if (this.closing) return;
      if (droppable && (epoch !== this.epoch || !this.connectionOpen())) return;
      this.room?.send(type, message);
    };
    if (this.wire) this.wire.up.send(go, droppable);
    else go();
  }

  private connectionOpen(): boolean {
    const room = this.room;
    return room !== null && !room.reconnection.isReconnecting && room.connection.isOpen;
  }

  async connect(): Promise<WelcomeMessage> {
    const room = await this.openRoom();
    this.room = room;
    Object.assign(room.reconnection, {
      minUptime: 0,
      maxRetries: Number.MAX_SAFE_INTEGER,
      delay: RECONNECT_MIN_DELAY_MS / 2,
      minDelay: RECONNECT_MIN_DELAY_MS,
      maxDelay: RECONNECT_MAX_DELAY_MS,
    });

    // Register every handler before yielding, so no message arrives unhandled.
    const welcome = new Promise<WelcomeMessage>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new TransportError('SERVER_UNREACHABLE', 'Timed out waiting for WELCOME')),
        this.options.welcomeTimeoutMs ?? DEFAULT_WELCOME_TIMEOUT_MS,
      );
      // The server sends WELCOME on join and again on every reconnect.
      room.onMessage('WELCOME', (message: WelcomeMessage) => {
        clearTimeout(timer);
        // The server checked our versions at join; this covers a resumed seat and any server
        // that let a mismatch through. A different world from the same seed would desync
        // silently, so end the game with a clear message instead (#149).
        if (!sameWorldVersion(this.worldVersion(), message)) {
          if (this.welcomed) this.incompatible();
          else {
            reject(new TransportError('VERSION_MISMATCH')); // before leaving reports DISCONNECTED
            this.disconnect();
          }
          return;
        }
        this.code = message.code ?? this.code;
        saveResumeTicket({ token: room.reconnectionToken, code: this.code ?? '' });
        if (!this.welcomed) {
          this.welcomed = true;
          resolve(message);
        } else {
          // A new connection: its snapshot stream starts over (keyframe, full roster).
          this.receiver.reset();
          this.connectionChanges.emit({ state: 'RECONNECTED', welcome: message });
        }
      });
      room.onLeave(() => {
        clearTimeout(timer);
        reject(new TransportError('DISCONNECTED'));
      });
    });
    room.onMessage(
      'ROSTER',
      this.inbound((m: RosterMessage) => this.receiver.roster(m)),
    );
    room.onMessage(
      'MOTION',
      this.inbound((bytes: Uint8Array) => {
        try {
          this.receiver.exactMotion(decodeMotion(bytes));
        } catch {
          // Malformed, or another version: snapshots report that (VERSION_MISMATCH).
        }
      }),
    );
    room.onMessage(
      'SNAPSHOT',
      this.inbound((bytes: Uint8Array) => {
        const message = this.receiver.snapshot(bytes);
        if (message) this.snapshots.emit(message);
      }, true),
    );
    room.onMessage(
      'EVENTS',
      this.inbound((m: EventsMessage) => this.events.emit(m)),
    );
    room.onMessage(
      'INTENT_RESULT',
      this.inbound((m: IntentResultMessage) => this.intentResults.emit(m)),
    );
    room.onMessage(
      'LOBBY',
      this.inbound((m: LobbyMessage) => {
        this.lastLobby = m;
        this.lobbies.emit(m);
      }),
    );
    room.onMessage('*', () => {}); // tolerate message types newer than this client
    room.onDrop(() => this.dropped(room));
    room.onReconnect(() => this.clearExpiry());
    room.onLeave(() => {
      const wasReconnecting = this.expiryTimer !== null || this.expired;
      this.clearExpiry();
      this.room = null;
      clearResumeTicket();
      if (this.closing) return;
      // Leaving while reconnecting means the seat could not be taken back.
      this.disconnects.emit(
        new TransportError(wasReconnecting ? 'RECONNECT_EXPIRED' : 'DISCONNECTED'),
      );
    });
    return welcome;
  }

  sendInput(commands: readonly InputCommand[]): void {
    if (commands.length === 0 || this.reconnecting) return;
    const ackTick = this.receiver.takeAck();
    const message: InputMessage = { type: 'INPUT', commands: [...commands] };
    if (ackTick !== undefined) message.ackTick = ackTick;
    this.send(message.type, message, true);
  }

  /** True while a dropped connection is being retried. */
  get reconnecting(): boolean {
    return this.room?.reconnection.isReconnecting ?? false;
  }

  requestResync(): void {
    if (!this.reconnecting) this.send('RESYNC', { type: 'RESYNC' }, false);
  }

  sendIntent(intent: Intent): number {
    const message: IntentMessage = { type: 'INTENT', requestId: this.nextRequestId++, intent };
    this.send(message.type, message, false);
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

  onLobby(handler: (message: LobbyMessage) => void): () => void {
    if (this.lastLobby) handler(this.lastLobby);
    return this.lobbies.on(handler);
  }

  onConnectionChange(handler: (change: ConnectionChange) => void): () => void {
    return this.connectionChanges.on(handler);
  }

  onDisconnect(handler: (error: TransportError) => void): () => void {
    return this.disconnects.on(handler);
  }

  /** Leave the game for good: the server frees the seat at once, and the tab forgets it. */
  disconnect(): void {
    this.closing = true;
    this.receiver.dispose();
    this.clearExpiry();
    clearResumeTicket();
    const room = this.room;
    this.room = null;
    void room?.leave(true).catch(() => undefined);
  }

  private worldVersion(): WorldVersion {
    return this.options.worldVersion ?? clientWorldVersion();
  }

  /** The server speaks another snapshot format: this client is out of date. End the game once. */
  private incompatible(): void {
    if (this.closing) return;
    this.disconnect();
    this.disconnects.emit(new TransportError('VERSION_MISMATCH'));
  }

  /** The connection dropped; the SDK is retrying. Give up once the server's window is over. */
  private dropped(room: Room): void {
    if (this.closing || this.expiryTimer) return;
    this.epoch++;
    this.connectionChanges.emit({ state: 'RECONNECTING' });
    const windowMs = this.options.reconnectWindowMs ?? RECONNECT_WINDOW_MS;
    this.expiryTimer = setTimeout(() => {
      this.expiryTimer = null;
      this.expired = true;
      void room.leave(true).catch(() => undefined);
    }, windowMs + RECONNECT_GRACE_MS);
  }

  private clearExpiry(): void {
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
  }

  private async openRoom(): Promise<Room> {
    const { request } = this.options;
    if ('resume' in request) {
      this.code = request.resume.code;
      try {
        return await this.client.reconnect(request.resume.token);
      } catch (error) {
        clearResumeTicket();
        // The server answered (seat gone, room closed): expired. Otherwise it was not reached.
        const answered = error instanceof ServerError || error instanceof MatchMakeError;
        throw new TransportError(answered ? 'RECONNECT_EXPIRED' : 'SERVER_UNREACHABLE');
      }
    }
    const { code, reservation } = await this.requestSeat(request);
    this.code = code;
    try {
      return await this.client.consumeSeatReservation(reservation as never);
    } catch (error) {
      throw new TransportError('SERVER_UNREACHABLE', String(error));
    }
  }

  private async requestSeat(
    request: Exclude<MultiplayerRequest, { resume: ResumeTicket }>,
  ): Promise<JoinGameResponse> {
    const { serverUrl, displayName, appearance } = this.options;
    const path = request.host ? HOST_GAME_PATH : joinGamePath(request.code);
    const body: JoinGameOptions = {
      displayName,
      protocolVersion: PROTOCOL_VERSION,
      ...this.worldVersion(),
      ...(appearance ? { appearance } : {}),
    };
    let response: Response;
    try {
      response = await (this.options.fetch ?? fetch)(serverEndpoint(serverUrl, path), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (error) {
      throw new TransportError('SERVER_UNREACHABLE', String(error));
    }
    const json: unknown = await response.json().catch(() => null);
    if (response.ok && json && typeof json === 'object' && 'reservation' in json) {
      return json as JoinGameResponse;
    }
    const code = (json as GameErrorResponse | null)?.error?.code;
    throw new TransportError(isErrorCode(code) ? code : 'INTERNAL');
  }
}
