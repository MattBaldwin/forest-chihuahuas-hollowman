/** Game-wide constants shared by client, server and sim (bible Non-Negotiables #5, #6, #10). */

/** Bump when a message shape changes incompatibly. Clients and server must match. */
export const PROTOCOL_VERSION = 4;

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 10;
export const MAX_PARTY_SIZE = 4;

export const SERVER_TICK_HZ = 20;
export const TICK_MS = 1000 / SERVER_TICK_HZ;
export const TICK_SECONDS = 1 / SERVER_TICK_HZ;

export const RECONNECT_WINDOW_MS = 180_000;

export const GAME_CODE_LENGTH = 6;
/** No 0/O/1/I/L, so codes can be read aloud and typed without confusion. */
export const GAME_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Share link format: `/join/{CODE}`. */
export const JOIN_PATH_PREFIX = '/join/';

/** Display names are free text, trimmed and length-limited (no accounts). */
export const MAX_DISPLAY_NAME_LENGTH = 24;

/** Most input commands a client may batch into one INPUT message (resends cover packet loss). */
export const MAX_INPUTS_PER_MESSAGE = 8;

export const PHASES = ['DAY', 'DUSK', 'NIGHT', 'DAWN'] as const;
export type Phase = (typeof PHASES)[number];

export const SESSION_LENGTHS = ['SHORT', 'STANDARD', 'LONG'] as const;
export type SessionLength = (typeof SESSION_LENGTHS)[number];

export const GAME_MODES = ['MULTIPLAYER', 'SINGLE_PLAYER'] as const;
export type GameMode = (typeof GAME_MODES)[number];

/** Late join is allowed until the end of this night by default; the host can disable it. */
export const DEFAULT_LATE_JOIN_UNTIL_NIGHT = 2;
