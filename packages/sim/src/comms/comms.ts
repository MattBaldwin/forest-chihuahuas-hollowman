import {
  MAX_DISPLAY_NAME_LENGTH,
  sanitizeChatText,
  sanitizePlainText,
  type ChatStyle,
  type EntityId,
  type PingRemovalReason,
  type PingView,
  type SimEvent,
} from '@fch/protocol';
import { PingTypeType, type ContentRegistry } from '@fch/content';
import { defaultContent } from '../content';
import { DEFAULT_COMMS, type CommsConfig } from './config';
import { TokenBucket } from './token-bucket';

/** What a ping type means to the rules (from `ping-type` content). */
export interface PingTypeRule {
  id: string;
  lifetimeMs: number;
  /** Farthest from the player, horizontally, metres. */
  maxRange: number;
  /** The type a `PING` without one places. */
  default?: boolean;
}

/** Why a chat message or ping was refused (sent back as the intent result reason). */
export type CommsRefusal =
  | 'EMPTY_MESSAGE'
  | 'DUPLICATE_MESSAGE'
  | 'RATE_LIMITED'
  | 'UNKNOWN_PING_TYPE'
  | 'INVALID_POSITION'
  | 'OUT_OF_RANGE'
  | 'NOT_IN_GAME';

/** On success, the events every client should get. */
export type CommsResult = { ok: true; events: SimEvent[] } | { ok: false; reason: CommsRefusal };

/** When something happens: the authority's wall clock (ms) and its sim tick (for the event). */
export interface CommsTime {
  nowMs: number;
  tick: number;
}

/** Where the pinging player is, and their entity. Null while they have no body (the lobby). */
export interface PingOrigin {
  entityId: EntityId;
  x: number;
  y: number;
  z: number;
}

interface LivePing extends Omit<PingView, 'remainingMs'> {
  expiresAtMs: number;
}

interface Speaker {
  chat: TokenBucket;
  ping: TokenBucket;
  lastText: string;
  lastTextMs: number;
}

/** Positions on the wire are rounded to centimetres (a marker needs no more). */
const round = (v: number) => Math.round(v * 100) / 100;

/**
 * The rules for text chat and world pings (#87). Like `Lobby`, it is pure state the server room
 * owns and feeds (time included), and it works in the lobby and in game alike; the room only
 * routes intents here and sends the events back out. Single player has no comms.
 *
 * - Chat: sanitized plain text up to `MAX_CHAT_LENGTH`, rate limited per player by a token
 *   bucket, and the same text twice in a row inside `duplicateWindowSeconds` is refused.
 * - Pings: in game only, of a known type, at a finite point within the type's range of the
 *   player (and `maxPingRise` above or below). Rate limited per player; each player has at most
 *   `maxPingsPerPlayer` live, and another replaces their oldest. A ping expires after its type's
 *   lifetime: clients drop it on their own, and the room forgets it.
 */
export class Comms {
  private readonly config: CommsConfig;
  private readonly types = new Map<string, PingTypeRule>();
  private readonly defaultType: PingTypeRule | undefined;
  private readonly speakers = new Map<string, Speaker>();
  /** Live pings, oldest first. */
  private pings: LivePing[] = [];
  private nextMessageId = 1;
  private nextPingId = 1;

  constructor(pingTypes: readonly PingTypeRule[], config: Partial<CommsConfig> = {}) {
    this.config = { ...DEFAULT_COMMS, ...config };
    for (const t of pingTypes) this.types.set(t.id, t);
    this.defaultType = pingTypes.find((t) => t.default) ?? pingTypes[0];
  }

  /** A player says something. `displayName` is the sender's, as the lobby knows it. */
  chat(playerId: string, displayName: string, text: unknown, at: CommsTime): CommsResult {
    const clean = sanitizeChatText(text);
    if (clean.length === 0) return { ok: false, reason: 'EMPTY_MESSAGE' };
    const speaker = this.speaker(playerId);
    const windowMs = this.config.duplicateWindowSeconds * 1000;
    if (clean === speaker.lastText && at.nowMs - speaker.lastTextMs < windowMs) {
      return { ok: false, reason: 'DUPLICATE_MESSAGE' };
    }
    if (!speaker.chat.take(at.nowMs)) return { ok: false, reason: 'RATE_LIMITED' };
    speaker.lastText = clean;
    speaker.lastTextMs = at.nowMs;
    const event: SimEvent = {
      type: 'CHAT_MESSAGE',
      tick: at.tick,
      messageId: this.nextMessageId++,
      playerId,
      displayName: sanitizePlainText(displayName, MAX_DISPLAY_NAME_LENGTH) || 'Camper',
      text: clean,
    };
    return { ok: true, events: [event] };
  }

  /**
   * A line the authority itself puts in chat as a speaker that is not a player (#230: the
   * Hollowman). No rate limits or duplicate check (its own rules limit it), but the same
   * sanitizing and the same message id sequence, so the event is shaped exactly like a player's.
   * `style` is added only when given. Null when nothing is left to say after sanitizing.
   */
  say(
    playerId: string,
    displayName: string,
    text: string,
    at: CommsTime,
    style?: ChatStyle,
  ): SimEvent | null {
    const clean = sanitizeChatText(text);
    if (clean.length === 0) return null;
    return {
      type: 'CHAT_MESSAGE',
      tick: at.tick,
      messageId: this.nextMessageId++,
      playerId,
      displayName: sanitizePlainText(displayName, MAX_DISPLAY_NAME_LENGTH) || 'Camper',
      text: clean,
      ...(style ? { style } : {}),
    };
  }

  /**
   * A player places a ping. `origin` is where their body is (null before the game starts);
   * `request` is the untrusted intent payload.
   */
  ping(playerId: string, origin: PingOrigin | null, request: unknown, at: CommsTime): CommsResult {
    if (!origin) return { ok: false, reason: 'NOT_IN_GAME' };
    const r = (request ?? {}) as { x?: unknown; y?: unknown; z?: unknown; pingType?: unknown };
    const type = r.pingType === undefined ? this.defaultType : this.typeOf(r.pingType);
    if (!type) return { ok: false, reason: 'UNKNOWN_PING_TYPE' };
    const { x, y, z } = r;
    if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) {
      return { ok: false, reason: 'INVALID_POSITION' };
    }
    const dx = x - origin.x;
    const dz = z - origin.z;
    if (dx * dx + dz * dz > type.maxRange * type.maxRange) {
      return { ok: false, reason: 'OUT_OF_RANGE' };
    }
    if (Math.abs(y - origin.y) > this.config.maxPingRise) {
      return { ok: false, reason: 'OUT_OF_RANGE' };
    }
    if (!this.speaker(playerId).ping.take(at.nowMs)) return { ok: false, reason: 'RATE_LIMITED' };
    this.prune(at.nowMs);
    const events: SimEvent[] = [];
    const mine = this.pings.filter((p) => p.playerId === playerId);
    const excess = mine.length + 1 - this.config.maxPingsPerPlayer;
    for (const old of mine.slice(0, Math.max(0, excess))) {
      events.push(this.remove(old.pingId, 'REPLACED', at.tick));
    }
    const ping: LivePing = {
      pingId: this.nextPingId++,
      playerId,
      entityId: origin.entityId,
      pingType: type.id,
      x: round(x),
      y: round(y),
      z: round(z),
      expiresAtMs: at.nowMs + type.lifetimeMs,
    };
    this.pings.push(ping);
    events.push({ type: 'PING_PLACED', tick: at.tick, ping: view(ping, at.nowMs) });
    return { ok: true, events };
  }

  /** Every live ping (`PING_SYNC`), for a client that just arrived or a game that just began. */
  sync(at: CommsTime): SimEvent {
    this.prune(at.nowMs);
    return { type: 'PING_SYNC', tick: at.tick, pings: this.pings.map((p) => view(p, at.nowMs)) };
  }

  /** A player left for good: their pings go, and so does their rate-limit state. */
  removePlayer(playerId: string, at: CommsTime): SimEvent[] {
    this.speakers.delete(playerId);
    this.prune(at.nowMs);
    return this.pings
      .filter((p) => p.playerId === playerId)
      .map((p) => this.remove(p.pingId, 'PLAYER_LEFT', at.tick));
  }

  /** Live pings at `nowMs` (tests, diagnostics). */
  livePings(nowMs: number): PingView[] {
    this.prune(nowMs);
    return this.pings.map((p) => view(p, nowMs));
  }

  private typeOf(id: unknown): PingTypeRule | undefined {
    // A Map lookup, so prototype keys such as `__proto__` are simply unknown.
    return typeof id === 'string' ? this.types.get(id) : undefined;
  }

  private speaker(playerId: string): Speaker {
    let s = this.speakers.get(playerId);
    if (!s) {
      const c = this.config;
      s = {
        chat: new TokenBucket(c.chatBurst, c.chatRefillSeconds * 1000),
        ping: new TokenBucket(c.pingBurst, c.pingRefillSeconds * 1000),
        lastText: '',
        lastTextMs: Number.NEGATIVE_INFINITY,
      };
      this.speakers.set(playerId, s);
    }
    return s;
  }

  private remove(pingId: number, reason: PingRemovalReason, tick: number): SimEvent {
    this.pings = this.pings.filter((p) => p.pingId !== pingId);
    return { type: 'PING_REMOVED', tick, pingId, reason };
  }

  /** Forget expired pings (clients drop them on their own at the same moment). */
  private prune(nowMs: number): void {
    if (this.pings.some((p) => p.expiresAtMs <= nowMs)) {
      this.pings = this.pings.filter((p) => p.expiresAtMs > nowMs);
    }
  }
}

function view(p: LivePing, nowMs: number): PingView {
  const { expiresAtMs, ...rest } = p;
  return { ...rest, remainingMs: Math.max(0, Math.round(expiresAtMs - nowMs)) };
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Ping rules from `ping-type` content definitions. */
export function pingTypeRules(
  defs: readonly {
    id: string;
    lifetimeSeconds: number;
    maxRangeMeters: number;
    default?: boolean | undefined;
  }[],
): PingTypeRule[] {
  return defs.map((d) => ({
    id: d.id,
    lifetimeMs: d.lifetimeSeconds * 1000,
    maxRange: d.maxRangeMeters,
    ...(d.default ? { default: true } : {}),
  }));
}

/** The game's comms rules, with its `ping-type` content. */
export function createComms(
  content: ContentRegistry = defaultContent(),
  config: Partial<CommsConfig> = {},
): Comms {
  return new Comms(pingTypeRules(content.all(PingTypeType)), config);
}
