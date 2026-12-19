import { Client, type Room } from '@colyseus/sdk';
import {
  HOST_GAME_PATH,
  PROTOCOL_VERSION,
  isErrorCode,
  joinGamePath,
  type EventsMessage,
  type GameErrorResponse,
  type InputCommand,
  type Intent,
  type IntentMessage,
  type IntentResultMessage,
  type JoinGameOptions,
  type JoinGameResponse,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import { Emitter } from './emitter';
import { TransportError, type GameTransport } from './transport';

/** Host a new game, or join one by code. */
export type MultiplayerRequest = { host: true } | { host: false; code: string };

export interface ColyseusTransportOptions {
  /** Server base URL, e.g. `http://localhost:2567`. */
  serverUrl: string;
  request: MultiplayerRequest;
  displayName: string;
  /** How long to wait for WELCOME after the socket opens. */
  welcomeTimeoutMs?: number;
  /** Injectable for tests. */
  fetch?: typeof fetch;
}

const DEFAULT_WELCOME_TIMEOUT_MS = 10_000;

/** Multiplayer transport: HTTP host/join by code, then a Colyseus room over WebSocket. */
export class ColyseusTransport implements GameTransport {
  private readonly options: ColyseusTransportOptions;
  private readonly client: Client;
  private room: Room | null = null;
  private closing = false;
  private nextRequestId = 1;
  private readonly snapshots = new Emitter<SnapshotMessage>();
  private readonly events = new Emitter<EventsMessage>();
  private readonly intentResults = new Emitter<IntentResultMessage>();
  private readonly disconnects = new Emitter<TransportError>();
  /** The game code, once connected. */
  code: string | null = null;

  constructor(options: ColyseusTransportOptions) {
    this.options = options;
    this.client = new Client(options.serverUrl);
  }

  async connect(): Promise<WelcomeMessage> {
    const { code, reservation } = await this.requestSeat();
    this.code = code;
    let room: Room;
    try {
      room = await this.client.consumeSeatReservation(reservation as never);
    } catch (error) {
      throw new TransportError('SERVER_UNREACHABLE', String(error));
    }
    this.room = room;

    // Register every handler before yielding, so no message arrives unhandled.
    const welcome = new Promise<WelcomeMessage>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new TransportError('SERVER_UNREACHABLE', 'Timed out waiting for WELCOME')),
        this.options.welcomeTimeoutMs ?? DEFAULT_WELCOME_TIMEOUT_MS,
      );
      room.onMessage('WELCOME', (message: WelcomeMessage) => {
        clearTimeout(timer);
        resolve(message);
      });
      room.onLeave(() => {
        clearTimeout(timer);
        reject(new TransportError('DISCONNECTED'));
      });
    });
    room.onMessage('SNAPSHOT', (m: SnapshotMessage) => this.snapshots.emit(m));
    room.onMessage('EVENTS', (m: EventsMessage) => this.events.emit(m));
    room.onMessage('INTENT_RESULT', (m: IntentResultMessage) => this.intentResults.emit(m));
    room.onMessage('*', () => {}); // tolerate message types newer than this client
    room.onLeave(() => {
      this.room = null;
      if (!this.closing) this.disconnects.emit(new TransportError('DISCONNECTED'));
    });
    return welcome;
  }

  sendInput(commands: readonly InputCommand[]): void {
    if (commands.length === 0) return;
    this.room?.send('INPUT', { type: 'INPUT', commands });
  }

  sendIntent(intent: Intent): number {
    const message: IntentMessage = { type: 'INTENT', requestId: this.nextRequestId++, intent };
    this.room?.send(message.type, message);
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

  onDisconnect(handler: (error: TransportError) => void): () => void {
    return this.disconnects.on(handler);
  }

  disconnect(): void {
    this.closing = true;
    const room = this.room;
    this.room = null;
    void room?.leave(true).catch(() => undefined);
  }

  private async requestSeat(): Promise<JoinGameResponse> {
    const { serverUrl, request, displayName } = this.options;
    const path = request.host ? HOST_GAME_PATH : joinGamePath(request.code);
    const body: JoinGameOptions = { displayName, protocolVersion: PROTOCOL_VERSION };
    let response: Response;
    try {
      response = await (this.options.fetch ?? fetch)(new URL(path, serverUrl), {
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
