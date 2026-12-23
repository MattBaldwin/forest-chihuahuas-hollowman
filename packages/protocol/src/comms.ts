import type { EntityId } from './snapshot';

/**
 * Text chat and world pings (#87; bible: text chat and pings only, no voice). Multiplayer only:
 * the server's comms rules (`Comms` in `@fch/sim`) decide every limit, and clients only send the
 * `CHAT` and `PING` intents and show the events that come back. Single player has no comms.
 *
 * Chat and pings are events, never per-tick snapshot bytes: a message costs bytes once, when it
 * is sent, and nothing after.
 */

/** Longest chat message, in code points after sanitizing (the server cuts anything longer). */
export const MAX_CHAT_LENGTH = 140;

/** Most chat messages a client keeps for display (older ones scroll away). */
export const MAX_CHAT_HISTORY = 50;

/**
 * Characters that never reach another player's screen:
 * - C0 and C1 control characters (and DEL), except that tabs and newlines become spaces first;
 * - bidirectional overrides, embeddings, isolates and marks (U+202A–U+202E, U+2066–U+2069,
 *   U+200E, U+200F, U+061C), which can make text read in an order it was not written;
 * - invisible formatting that hides text or spoofs names: zero-width space, word joiner and the
 *   invisible operators (U+200B, U+2060–U+2064), the BOM (U+FEFF), soft hyphen (U+00AD),
 *   line and paragraph separators (U+2028, U+2029), interlinear annotation (U+FFF9–U+FFFB),
 *   Mongolian vowel separator (U+180E) and the Hangul fillers (U+115F, U+1160, U+3164, U+FFA0);
 * - lone surrogates and noncharacters (U+FFFE, U+FFFF).
 *
 * Zero-width joiner and non-joiner (U+200C, U+200D) stay: emoji sequences and several scripts
 * need them.
 */
const UNSAFE_CHARS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufeff\uffa0\ufff9-\ufffb\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** At most this many combining marks may follow one base character ("Zalgo" text is cut). */
export const MAX_COMBINING_MARKS = 3;
const COMBINING_RUN = new RegExp(`(\\p{M}{${MAX_COMBINING_MARKS}})\\p{M}+`, 'gu');

/**
 * Plain, safe, single-line text: normalized (NFC), unsafe characters removed (see above), runs of
 * combining marks capped, whitespace collapsed to single spaces and trimmed, then cut to
 * `maxLength` code points. Never HTML: clients render it as a text node, so `<b>` shows as typed.
 */
export function sanitizePlainText(input: unknown, maxLength: number): string {
  if (typeof input !== 'string') return '';
  const cleaned = input
    .normalize('NFC')
    .replace(/[\t\n\v\f\r\u0085]/g, ' ')
    .replace(UNSAFE_CHARS, '')
    .replace(COMBINING_RUN, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, Math.max(0, maxLength)).join('').trim();
}

/** A chat message as the server accepts it, or '' (nothing left to send). */
export function sanitizeChatText(input: unknown): string {
  return sanitizePlainText(input, MAX_CHAT_LENGTH);
}

/** A ping as every client sees it. */
export interface PingView {
  /** Unique within the room. */
  pingId: number;
  /** The player who placed it. */
  playerId: string;
  /** Their player entity (for colour and name lookups). */
  entityId: EntityId | null;
  /** A `ping-type` content id (`ping-type.danger`, ...). */
  pingType: string;
  x: number;
  y: number;
  z: number;
  /** Milliseconds the ping has left from when the message was sent (it then expires). */
  remainingMs: number;
}

/**
 * How a chat line's author name or text may look out of the ordinary (#230): the Hollowman's
 * tells late in his chat arc. A closed set the client draws; content (`infiltrator-arc`) picks
 * among them. Ordinary player messages never carry a style.
 */
export const CHAT_NAME_EFFECTS = ['NONE', 'FLICKER', 'REVEALED'] as const;
export type ChatNameEffect = (typeof CHAT_NAME_EFFECTS)[number];
export const CHAT_TEXT_EFFECTS = ['NONE', 'GLITCH', 'WHISPER'] as const;
export type ChatTextEffect = (typeof CHAT_TEXT_EFFECTS)[number];

/** A chat line's look. Absent on every ordinary message. */
export interface ChatStyle {
  name: ChatNameEffect;
  text: ChatTextEffect;
}

/** Why a ping went away before it expired. */
export const PING_REMOVAL_REASONS = ['REPLACED', 'PLAYER_LEFT'] as const;
export type PingRemovalReason = (typeof PING_REMOVAL_REASONS)[number];

/**
 * Comms events, added to `SimEventPayloads` by declaration merging (the room sends them in
 * `EVENTS` like the sim's own). All public.
 */
declare module './messages' {
  interface SimEventPayloads {
    /** A player said something. `text` is sanitized plain text (`sanitizeChatText`). */
    CHAT_MESSAGE: {
      messageId: number;
      playerId: string;
      /** The sender's display name when they sent it, sanitized the same way. */
      displayName: string;
      text: string;
      /**
       * Only on the Hollowman's lines once his tells show (#230). Until then his messages carry
       * exactly the fields a player's do.
       */
      style?: ChatStyle;
    };
    /** A ping appeared. Clients drop it themselves after `ping.remainingMs`. */
    PING_PLACED: { ping: PingView };
    /** A ping went away early (its owner placed one too many, or left the game). */
    PING_REMOVED: { pingId: number; reason: PingRemovalReason };
    /** Every live ping, for a client that just arrived (join, reconnect, game start). */
    PING_SYNC: { pings: PingView[] };
  }
}
