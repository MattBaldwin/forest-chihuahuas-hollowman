/**
 * The client's only link to the authority. Single player (worker) and multiplayer (Colyseus)
 * implement the same interface, so every client system above it is shared (bible: Transport
 * abstraction). Messages use the `@fch/protocol` types in both directions.
 */
import {
  ERROR_MESSAGES,
  type ErrorCode,
  type EventsMessage,
  type InputCommand,
  type Intent,
  type IntentResultMessage,
  type LobbyMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';

/**
 * A multiplayer connection dropped and is being restored (`RECONNECTING`), or was restored
 * (`RECONNECTED`, with the server's fresh WELCOME). Transports that cannot drop never emit.
 */
export type ConnectionChange =
  { state: 'RECONNECTING' } | { state: 'RECONNECTED'; welcome: WelcomeMessage };

export interface GameTransport {
  /** Open the session. Resolves with the WELCOME message; rejects with a `TransportError`. */
  connect(): Promise<WelcomeMessage>;
  /** Send the most recent unacknowledged inputs (oldest first). */
  sendInput(commands: readonly InputCommand[]): void;
  /** Ask the authority to do something. Returns the request id echoed in `INTENT_RESULT`. */
  sendIntent(intent: Intent): number;
  /**
   * Ask for the local player's exact motion with an upcoming snapshot (`RESYNC`, ADR 0027):
   * prediction disagreed with a rounded snapshot. Optional: transports without it never round.
   */
  requestResync?(): void;
  /**
   * Pause or resume the authority (single player only, #36: an open inventory pauses single
   * player but never multiplayer). Transports without a pausable authority leave it out.
   */
  setPaused?(paused: boolean): void;
  onSnapshot(handler: (message: SnapshotMessage) => void): () => void;
  onEvent(handler: (message: EventsMessage) => void): () => void;
  onIntentResult(handler: (message: IntentResultMessage) => void): () => void;
  /** Lobby state (multiplayer only; single player has no lobby and never emits). */
  onLobby(handler: (message: LobbyMessage) => void): () => void;
  /** The connection dropped or came back; the game continues across these. */
  onConnectionChange(handler: (change: ConnectionChange) => void): () => void;
  /** The session ended without `disconnect()` being called (server closed, reconnect failed). */
  onDisconnect(handler: (error: TransportError) => void): () => void;
  /** Close the session. Safe to call more than once. */
  disconnect(): void;
}

/** A connection failure with a protocol error code (mapped to text for the player). */
export class TransportError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, detail?: string) {
    super(detail ?? ERROR_MESSAGES[code]);
    this.name = 'TransportError';
    this.code = code;
  }

  /** Player-facing text. */
  get playerMessage(): string {
    return ERROR_MESSAGES[this.code];
  }
}
