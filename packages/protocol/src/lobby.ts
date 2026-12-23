import { SESSION_LENGTHS, type SessionLength } from './constants';

/**
 * The pre-game lobby, as every client sees it. The server (rules in `@fch/sim`) owns it and
 * sends a fresh `LOBBY` message on every change; clients change it only through intents
 * (`SET_READY`, `UPDATE_LOBBY_SETTINGS`, `START_GAME`).
 */

/** Difficulty tiers (agent's choice: three, named plainly). Tuning arrives with balance work. */
export const DIFFICULTIES = ['EASY', 'NORMAL', 'HARD'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** Host-chosen settings for the game, fixed once it starts. */
export interface LobbySettings {
  sessionLength: SessionLength;
  difficulty: Difficulty;
  /** Whether new players may join after the game has started (until the end of Night 2). */
  lateJoin: boolean;
  /**
   * "The Hollowman listens" (#230): he may join the game's text chat. While on, recent chat
   * (display names and text) is sent to an AI service to write his replies. On by default
   * (owner decision); the host can turn it off before the game starts.
   */
  hollowmanListens: boolean;
}

export const DEFAULT_LOBBY_SETTINGS: Readonly<LobbySettings> = {
  sessionLength: 'STANDARD',
  difficulty: 'NORMAL',
  lateJoin: true,
  hollowmanListens: true,
};

/** `LOBBY`: gathering and readying up. `IN_GAME`: started; clients switch to the game. */
export const LOBBY_PHASES = ['LOBBY', 'IN_GAME'] as const;
export type LobbyPhase = (typeof LOBBY_PHASES)[number];

export interface LobbyPlayer {
  playerId: string;
  displayName: string;
  ready: boolean;
  host: boolean;
  /** False while the player's connection is dropped (reconnect window). */
  connected: boolean;
}

export interface LobbyState {
  phase: LobbyPhase;
  /** In join order. */
  players: LobbyPlayer[];
  settings: LobbySettings;
  /** Whether a new player could join right now (late join rules). */
  acceptingPlayers: boolean;
}

export interface LobbyMessage {
  type: 'LOBBY';
  lobby: LobbyState;
}

/** Keep only well-formed fields of an untrusted settings patch. */
export function sanitizeLobbySettingsPatch(raw: unknown): Partial<LobbySettings> {
  const patch: Partial<LobbySettings> = {};
  if (!raw || typeof raw !== 'object') return patch;
  const r = raw as Record<string, unknown>;
  if ((SESSION_LENGTHS as readonly unknown[]).includes(r.sessionLength)) {
    patch.sessionLength = r.sessionLength as SessionLength;
  }
  if ((DIFFICULTIES as readonly unknown[]).includes(r.difficulty)) {
    patch.difficulty = r.difficulty as Difficulty;
  }
  if (typeof r.lateJoin === 'boolean') patch.lateJoin = r.lateJoin;
  if (typeof r.hollowmanListens === 'boolean') patch.hollowmanListens = r.hollowmanListens;
  return patch;
}
