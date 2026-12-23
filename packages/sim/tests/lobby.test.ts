import { DEFAULT_APPEARANCE, DEFAULT_LOBBY_SETTINGS, MAX_PLAYERS } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { Lobby, lateJoinOpen } from '../src/lobby';

function lobbyWith(...ids: string[]): Lobby {
  const lobby = new Lobby();
  for (const id of ids) lobby.join(id, id.toUpperCase());
  return lobby;
}

describe('Lobby', () => {
  it('lists players in join order; the first one hosts', () => {
    const lobby = lobbyWith('a', 'b');
    expect(lobby.state()).toEqual({
      phase: 'LOBBY',
      players: [
        { playerId: 'a', displayName: 'A', ready: false, host: true, connected: true },
        { playerId: 'b', displayName: 'B', ready: false, host: false, connected: true },
      ],
      settings: DEFAULT_LOBBY_SETTINGS,
      acceptingPlayers: true,
    });
    expect(lobby.join('a', 'again')).toBe(false);
  });

  it('cleans display names', () => {
    const lobby = new Lobby();
    lobby.join('a', '   ');
    lobby.join('b', `  ${'x'.repeat(80)}  `);
    const [a, b] = lobby.state().players;
    expect(a?.displayName).toMatch(/\S/);
    expect(b?.displayName.length).toBeLessThanOrEqual(24);
  });

  it('readies players and bumps the version only on change', () => {
    const lobby = lobbyWith('a', 'b');
    const v = lobby.version;
    expect(lobby.setReady('b', true)).toEqual({ ok: true });
    expect(lobby.version).toBe(v + 1);
    lobby.setReady('b', true);
    expect(lobby.version).toBe(v + 1);
    expect(lobby.state().players[1]?.ready).toBe(true);
    expect(lobby.setReady('ghost', true)).toEqual({ ok: false, reason: 'UNKNOWN_PLAYER' });
  });

  it('lets only the host change settings, with validation', () => {
    const lobby = lobbyWith('a', 'b');
    expect(lobby.updateSettings('b', { difficulty: 'HARD' })).toEqual({
      ok: false,
      reason: 'NOT_HOST',
    });
    expect(lobby.updateSettings('a', { difficulty: 'NIGHTMARE' })).toEqual({
      ok: false,
      reason: 'INVALID_SETTINGS',
    });
    expect(lobby.updateSettings('a', { sessionLength: 'LONG', lateJoin: false, extra: 1 })).toEqual(
      { ok: true },
    );
    expect(lobby.settings).toEqual({
      sessionLength: 'LONG',
      difficulty: 'NORMAL',
      lateJoin: false,
      hollowmanListens: true,
    });
    // "The Hollowman listens" (#230): on by default; the host can turn it off.
    expect(lobby.updateSettings('a', { hollowmanListens: false })).toEqual({ ok: true });
    expect(lobby.settings.hollowmanListens).toBe(false);
    expect(lobby.updateSettings('b', { hollowmanListens: true })).toEqual({
      ok: false,
      reason: 'NOT_HOST',
    });
  });

  it('starts only when the host asks and at least one player is ready', () => {
    const lobby = lobbyWith('a', 'b');
    expect(lobby.start('a')).toEqual({ ok: false, reason: 'NO_PLAYERS_READY' });
    lobby.setReady('b', true);
    expect(lobby.start('b')).toEqual({ ok: false, reason: 'NOT_HOST' });
    expect(lobby.start('a')).toEqual({ ok: true });
    expect(lobby.phase).toBe('IN_GAME');
    expect(lobby.start('a')).toEqual({ ok: false, reason: 'ALREADY_STARTED' });
    expect(lobby.setReady('a', true)).toEqual({ ok: false, reason: 'ALREADY_STARTED' });
    expect(lobby.updateSettings('a', { difficulty: 'EASY' })).toEqual({
      ok: false,
      reason: 'ALREADY_STARTED',
    });
  });

  it('passes the host on to the longest-present connected player', () => {
    const lobby = lobbyWith('a', 'b', 'c');
    lobby.setConnected('b', false);
    lobby.leave('a');
    expect(lobby.host).toBe('c');
    lobby.leave('c');
    expect(lobby.host).toBe('b'); // nobody connected: still someone
    lobby.leave('b');
    expect(lobby.host).toBeNull();
    // A disconnected host stays host (they may come back within the window).
    const other = lobbyWith('x', 'y');
    other.setConnected('x', false);
    expect(other.host).toBe('x');
    expect(other.state().players[0]?.connected).toBe(false);
  });

  it('routes lobby intents and ignores the rest', () => {
    const lobby = lobbyWith('a');
    expect(lobby.handleIntent('a', { type: 'SET_READY', ready: true })).toEqual({ ok: true });
    expect(
      lobby.handleIntent('a', { type: 'UPDATE_LOBBY_SETTINGS', settings: { difficulty: 'EASY' } }),
    ).toEqual({ ok: true });
    expect(lobby.handleIntent('a', { type: 'START_GAME' })).toEqual({ ok: true });
    expect(lobby.handleIntent('a', { type: 'CHAT', text: 'hi' })).toBeNull();
  });

  it('allows appearance changes only before the start', () => {
    const lobby = lobbyWith('a', 'b');
    const change = { type: 'SET_APPEARANCE', appearance: DEFAULT_APPEARANCE } as const;
    expect(lobby.handleIntent('b', change)).toEqual({ ok: true });
    expect(lobby.changeAppearance('ghost')).toEqual({ ok: false, reason: 'UNKNOWN_PLAYER' });
    lobby.setReady('a', true);
    lobby.start('a');
    expect(lobby.handleIntent('b', change)).toEqual({ ok: false, reason: 'ALREADY_STARTED' });
  });

  it('closes to new players when full, or late after the start', () => {
    const full = lobbyWith(...Array.from({ length: MAX_PLAYERS }, (_, i) => `p${i}`));
    expect(full.acceptingPlayers).toBe(false);
    expect(full.join('late', 'Late')).toBe(false);

    const lobby = lobbyWith('a');
    lobby.setReady('a', true);
    lobby.start('a');
    expect(lobby.acceptingPlayers).toBe(true); // late join on by default
    const v = lobby.version;
    lobby.setProgress({ day: 2, phase: 'NIGHT' });
    expect(lobby.acceptingPlayers).toBe(true);
    expect(lobby.version).toBe(v);
    lobby.setProgress({ day: 2, phase: 'DAWN' });
    expect(lobby.acceptingPlayers).toBe(false);
    expect(lobby.version).toBe(v + 1);
    expect(lobby.join('late', 'Late')).toBe(false);
  });
});

describe('lateJoinOpen', () => {
  const on = { ...DEFAULT_LOBBY_SETTINGS, lateJoin: true };
  const off = { ...DEFAULT_LOBBY_SETTINGS, lateJoin: false };
  it('is always open in the lobby', () => {
    expect(lateJoinOpen('LOBBY', off, { day: 9, phase: 'DAWN' })).toBe(true);
  });
  it('follows the host setting and closes at the end of Night 2', () => {
    expect(lateJoinOpen('IN_GAME', off, { day: 1, phase: 'DAY' })).toBe(false);
    expect(lateJoinOpen('IN_GAME', on, { day: 1, phase: 'DAWN' })).toBe(true);
    expect(lateJoinOpen('IN_GAME', on, { day: 2, phase: 'NIGHT' })).toBe(true);
    expect(lateJoinOpen('IN_GAME', on, { day: 2, phase: 'DAWN' })).toBe(false);
    expect(lateJoinOpen('IN_GAME', on, { day: 3, phase: 'DAY' })).toBe(false);
    expect(lateJoinOpen('IN_GAME', on, { day: 3, phase: 'DAY' }, 3)).toBe(true);
  });
});
