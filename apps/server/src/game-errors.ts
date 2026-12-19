import { ERROR_MESSAGES, type ErrorCode } from '@fch/protocol';
import { ServerError } from '@colyseus/core';

/** HTTP status for each protocol error code returned by the host/join endpoints. */
export const HTTP_STATUS: Readonly<Record<ErrorCode, number>> = {
  ROOM_FULL: 409,
  INVALID_CODE: 404,
  LATE_JOIN_CLOSED: 409,
  RECONNECT_EXPIRED: 410,
  VERSION_MISMATCH: 426,
  INVALID_MESSAGE: 400,
  NOT_HOST: 403,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  // Client-side codes; the server never answers with these.
  SERVER_UNREACHABLE: 503,
  DISCONNECTED: 410,
};

/**
 * A rejection carrying a protocol `ErrorCode`. Extends Colyseus' `ServerError` so it also
 * travels through Colyseus' own matchmaking routes; the message is the protocol code, which
 * clients map to text with `ERROR_MESSAGES`.
 */
export class GameError extends ServerError {
  readonly errorCode: ErrorCode;
  constructor(errorCode: ErrorCode) {
    super(HTTP_STATUS[errorCode], errorCode);
    this.name = 'GameError';
    this.errorCode = errorCode;
  }

  toBody(): { error: { code: ErrorCode; message: string } } {
    return { error: { code: this.errorCode, message: ERROR_MESSAGES[this.errorCode] } };
  }
}
