/**
 * Error codes the server can send, plus client-side connection failures
 * (`SERVER_UNREACHABLE`, `DISCONNECTED`). Clients map them to clear, human-readable messages.
 */
export const ERROR_CODES = [
  'ROOM_FULL',
  'INVALID_CODE',
  'LATE_JOIN_CLOSED',
  'RECONNECT_EXPIRED',
  'VERSION_MISMATCH',
  'INVALID_MESSAGE',
  'NOT_HOST',
  'RATE_LIMITED',
  'INTERNAL',
  'SERVER_UNREACHABLE',
  'DISCONNECTED',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Default English text for each code (UI may override). */
export const ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = {
  ROOM_FULL: 'That game is full (10 players max).',
  INVALID_CODE: 'No game found with that code. Check it and try again.',
  LATE_JOIN_CLOSED: 'That game is no longer accepting new players.',
  RECONNECT_EXPIRED: 'Your seat in that game has expired.',
  VERSION_MISMATCH: 'Your game is out of date. Refresh the page to update.',
  INVALID_MESSAGE: 'The server rejected a malformed message.',
  NOT_HOST: 'Only the host can do that.',
  RATE_LIMITED: 'Too many requests. Slow down.',
  INTERNAL: 'Something went wrong on the server.',
  SERVER_UNREACHABLE: 'Could not reach the game server. Check your connection and try again.',
  DISCONNECTED: 'Lost connection to the game.',
};

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}
