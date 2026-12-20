import type { Appearance } from './appearance';
import { MAX_DISPLAY_NAME_LENGTH } from './constants';
import type { ErrorCode } from './errors';

/** Colyseus room type that hosts one multiplayer game. */
export const GAME_ROOM_NAME = 'game';

/** HTTP endpoints for hosting and joining by code (relative to the server URL). */
export const HOST_GAME_PATH = '/games';
export function joinGamePath(code: string): string {
  return `/games/${encodeURIComponent(code)}/join`;
}

/** Body of a host or join request. */
export interface JoinGameOptions {
  displayName: string;
  /** Must equal `PROTOCOL_VERSION`; otherwise the server answers `VERSION_MISMATCH`. */
  protocolVersion: number;
  /**
   * The client's worldgen version and the hash of the content worldgen reads (`WorldVersion` in
   * `@fch/worldgen`, #149). Clients rebuild the world from WELCOME's seed, so both must equal the
   * server's; otherwise the server answers `VERSION_MISMATCH` instead of letting the worlds drift.
   */
  worldgenVersion: number;
  worldContentHash: string;
  /** How the player looks; sanitized by the server (`sanitizeAppearance`). Default if absent. */
  appearance?: Appearance;
}

/**
 * Successful host/join response: the canonical game code plus an opaque Colyseus
 * seat reservation the client consumes to open the WebSocket.
 */
export interface JoinGameResponse {
  code: string;
  reservation: unknown;
}

/** Error response body for host/join requests. */
export interface GameErrorResponse {
  error: { code: ErrorCode; message: string };
}

const DEFAULT_DISPLAY_NAME = 'Camper';

/**
 * Display names are free text: collapse whitespace, strip control characters, trim, and cut
 * to `MAX_DISPLAY_NAME_LENGTH` code points. Empty input becomes a default name.
 */
export function normalizeDisplayName(input: unknown): string {
  if (typeof input !== 'string') return DEFAULT_DISPLAY_NAME;
  const printable = Array.from(input)
    .filter((ch) => {
      const cp = ch.codePointAt(0) ?? 0;
      return cp >= 0x20 && cp !== 0x7f;
    })
    .join('');
  const cleaned = printable.replace(/\s+/g, ' ').trim();
  const clipped = Array.from(cleaned).slice(0, MAX_DISPLAY_NAME_LENGTH).join('').trim();
  return clipped.length > 0 ? clipped : DEFAULT_DISPLAY_NAME;
}
