import {
  DEFAULT_LATE_JOIN_UNTIL_NIGHT,
  DEFAULT_LOBBY_SETTINGS,
  MAX_PLAYERS,
  normalizeDisplayName,
  sanitizeLobbySettingsPatch,
  type Intent,
  type LobbyPhase,
  type LobbySettings,
  type LobbyState,
  type Phase,
} from '@fch/protocol';

/** Where the game is in its day/night cycle (late join closes after Night 2). */
export interface GameProgress {
  /** 1-based day number; Night N belongs to day N. */
  day: number;
  phase: Phase;
}

/** Why a lobby request was refused (sent to the client as the intent result reason). */
export type LobbyRefusal =
  'UNKNOWN_PLAYER' | 'NOT_HOST' | 'ALREADY_STARTED' | 'NO_PLAYERS_READY' | 'INVALID_SETTINGS';

export type LobbyResult = { ok: true } | { ok: false; reason: LobbyRefusal };

interface Member {
  playerId: string;
  displayName: string;
  ready: boolean;
  connected: boolean;
}

const OK: LobbyResult = { ok: true };
const refuse = (reason: LobbyRefusal): LobbyResult => ({ ok: false, reason });

/**
 * Late join is open while the game is in its lobby, and after the start only if the host
 * allows it and the game has not passed the end of Night `untilNight` (Dawn of that day).
 */
export function lateJoinOpen(
  phase: LobbyPhase,
  settings: LobbySettings,
  progress: GameProgress,
  untilNight = DEFAULT_LATE_JOIN_UNTIL_NIGHT,
): boolean {
  if (phase === 'LOBBY') return true;
  if (!settings.lateJoin) return false;
  if (progress.day < untilNight) return true;
  return progress.day === untilNight && progress.phase !== 'DAWN';
}

/**
 * The pre-game lobby rules: who is in, who is host, who is ready, the host's settings and
 * when the game starts. Pure state; the server room (or a test) feeds it membership changes
 * and intents and broadcasts `state()` whenever `version` changes.
 *
 * - The first player to join hosts. If the host leaves for good, the longest-present
 *   connected player (else the longest-present player) becomes host.
 * - Only the host changes settings or starts the game, and only before it starts.
 * - The game starts when the host asks and at least one player is ready.
 */
export class Lobby {
  private readonly members: Member[] = [];
  private hostId: string | null = null;
  private phaseValue: LobbyPhase = 'LOBBY';
  private settingsValue: LobbySettings;
  private progress: GameProgress = { day: 1, phase: 'DAY' };
  /** Bumped on every change, so the owner knows when to publish. */
  version = 0;

  constructor(settings: Partial<LobbySettings> = {}) {
    this.settingsValue = { ...DEFAULT_LOBBY_SETTINGS, ...sanitizeLobbySettingsPatch(settings) };
  }

  get phase(): LobbyPhase {
    return this.phaseValue;
  }

  get settings(): Readonly<LobbySettings> {
    return this.settingsValue;
  }

  get host(): string | null {
    return this.hostId;
  }

  /** Whether a new player may join now. */
  get acceptingPlayers(): boolean {
    return (
      this.members.length < MAX_PLAYERS &&
      lateJoinOpen(this.phaseValue, this.settingsValue, this.progress)
    );
  }

  has(playerId: string): boolean {
    return this.members.some((m) => m.playerId === playerId);
  }

  /** Add a player (call only when `acceptingPlayers`). Returns false if they cannot join. */
  join(playerId: string, displayName: string): boolean {
    if (this.has(playerId) || !this.acceptingPlayers) return false;
    this.members.push({
      playerId,
      displayName: normalizeDisplayName(displayName),
      ready: false,
      connected: true,
    });
    this.hostId ??= playerId;
    this.changed();
    return true;
  }

  /** Remove a player for good (left, or their reconnect window ran out). */
  leave(playerId: string): void {
    const index = this.members.findIndex((m) => m.playerId === playerId);
    if (index < 0) return;
    this.members.splice(index, 1);
    if (this.hostId === playerId) {
      const next = this.members.find((m) => m.connected) ?? this.members[0];
      this.hostId = next?.playerId ?? null;
    }
    this.changed();
  }

  setConnected(playerId: string, connected: boolean): void {
    const member = this.member(playerId);
    if (!member || member.connected === connected) return;
    member.connected = connected;
    this.changed();
  }

  /** The game's day/night position, which decides whether late join is still open. */
  setProgress(progress: GameProgress): void {
    if (progress.day === this.progress.day && progress.phase === this.progress.phase) return;
    const before = this.acceptingPlayers;
    this.progress = { ...progress };
    if (this.acceptingPlayers !== before) this.changed();
  }

  setReady(playerId: string, ready: boolean): LobbyResult {
    const member = this.member(playerId);
    if (!member) return refuse('UNKNOWN_PLAYER');
    if (this.phaseValue !== 'LOBBY') return refuse('ALREADY_STARTED');
    if (member.ready !== ready) {
      member.ready = ready;
      this.changed();
    }
    return OK;
  }

  updateSettings(playerId: string, raw: unknown): LobbyResult {
    if (!this.has(playerId)) return refuse('UNKNOWN_PLAYER');
    if (playerId !== this.hostId) return refuse('NOT_HOST');
    if (this.phaseValue !== 'LOBBY') return refuse('ALREADY_STARTED');
    const patch = sanitizeLobbySettingsPatch(raw);
    if (Object.keys(patch).length === 0) return refuse('INVALID_SETTINGS');
    const next = { ...this.settingsValue, ...patch };
    if (JSON.stringify(next) !== JSON.stringify(this.settingsValue)) {
      this.settingsValue = next;
      this.changed();
    }
    return OK;
  }

  start(playerId: string): LobbyResult {
    if (!this.has(playerId)) return refuse('UNKNOWN_PLAYER');
    if (playerId !== this.hostId) return refuse('NOT_HOST');
    if (this.phaseValue !== 'LOBBY') return refuse('ALREADY_STARTED');
    if (!this.members.some((m) => m.ready)) return refuse('NO_PLAYERS_READY');
    this.phaseValue = 'IN_GAME';
    this.changed();
    return OK;
  }

  /**
   * Whether a player may change their look: only in the lobby (once the game starts, the
   * character is fixed). The look itself lives in the sim (`Sim.setPlayerAppearance`).
   */
  changeAppearance(playerId: string): LobbyResult {
    if (!this.has(playerId)) return refuse('UNKNOWN_PLAYER');
    if (this.phaseValue !== 'LOBBY') return refuse('ALREADY_STARTED');
    return OK;
  }

  /** Apply a lobby intent from a player. Returns null if the intent is not a lobby intent. */
  handleIntent(playerId: string, intent: Intent): LobbyResult | null {
    switch (intent.type) {
      case 'SET_READY':
        return this.setReady(playerId, intent.ready === true);
      case 'UPDATE_LOBBY_SETTINGS':
        return this.updateSettings(playerId, intent.settings);
      case 'START_GAME':
        return this.start(playerId);
      case 'SET_APPEARANCE':
        return this.changeAppearance(playerId);
      default:
        return null;
    }
  }

  state(): LobbyState {
    return {
      phase: this.phaseValue,
      players: this.members.map((m) => ({
        playerId: m.playerId,
        displayName: m.displayName,
        ready: m.ready,
        host: m.playerId === this.hostId,
        connected: m.connected,
      })),
      settings: { ...this.settingsValue },
      acceptingPlayers: this.acceptingPlayers,
    };
  }

  private member(playerId: string): Member | undefined {
    return this.members.find((m) => m.playerId === playerId);
  }

  private changed(): void {
    this.version++;
  }
}
