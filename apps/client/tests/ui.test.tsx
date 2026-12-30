import { renderToStaticMarkup } from 'react-dom/server';
import type { LobbyState } from '@fch/protocol';
import { DEFAULT_LOBBY_SETTINGS } from '@fch/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetGameState } from '../src/state/game-store';
import { LobbyView } from '../src/ui/screens/LobbyScreen';
import { joinLink } from '../src/ui/screens/lobby-labels';
import { DEFAULT_SETTINGS, createAppStore, type Settings } from '../src/state/app-store';
import { App } from '../src/ui/App';
import {
  SCENE_LOADING_DELAY_MS,
  SCENE_LOADING_STEPS,
  SceneLoading,
  sceneLoadingLine,
} from '../src/ui/screens/SceneLoading';
import { AppStoreContext } from '../src/ui/app-context';

function render(store = createAppStore()) {
  return renderToStaticMarkup(
    <AppStoreContext.Provider value={store}>
      <App />
    </AppStoreContext.Provider>,
  );
}

describe('UI', () => {
  it('renders the main menu with its four entries', () => {
    const html = render();
    for (const id of ['menu-single-player', 'menu-host', 'menu-join', 'menu-settings']) {
      expect(html).toContain(`data-testid="${id}"`);
    }
    expect(html).toContain('Hollowman');
    expect(html).not.toContain('join-panel');
  });

  it('shows the no-GPU notice only while the software default is in effect (#178)', () => {
    const notice = 'data-testid="software-notice"';
    const software = (settings: Partial<Settings> = {}) =>
      render(
        createAppStore({
          softwareRenderer: true,
          settings: { ...DEFAULT_SETTINGS, quality: 'LOW', ...settings },
        }),
      );
    const html = software();
    expect(html).toContain(notice);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Close the GPU notice"');
    expect(html).toContain('data-testid="software-notice-settings"');
    expect(render()).not.toContain(notice);
    expect(software({ softwareNoticeDismissed: true })).not.toContain(notice);
    expect(software({ qualityChosen: true })).not.toContain(notice);
  });

  it('opens the join panel pre-filled from /join/:code', () => {
    const html = render(createAppStore({ joinCode: 'ABCDEF' }));
    expect(html).toContain('data-testid="join-panel"');
    expect(html).toContain('value="ABCDEF"');
  });

  it('renders a screen per scene', () => {
    expect(render(createAppStore({ scene: 'GAME' }))).toContain('game-hud');
  });

  it('shows the lock hint and a hidden reticle before the pointer is locked', () => {
    const game = () => render(createAppStore({ scene: 'GAME' }));
    expect(game()).toContain('data-testid="lock-hint"');
    expect(game()).toContain('data-aiming="false"');
    expect(render(createAppStore({ scene: 'BUILDER' }))).toContain('Character');
    expect(render(createAppStore({ scene: 'ENDING' }))).toContain('Dawn');
  });

  it('keeps the screen that started a change up, guarded, then says it is loading (#353)', () => {
    // The first frame of a change from the menu: the menu stays (no flash for a quick change),
    // under a guard that takes no taps through and says nothing yet.
    const fromMenu = render(createAppStore({ loading: true, loadingTo: 'GAME' }));
    expect(fromMenu).toContain('data-testid="menu-single-player"');
    expect(fromMenu).toContain('data-testid="scene-loading"');
    expect(fromMenu).toContain('data-shown="false"');
    expect(fromMenu).toContain('aria-busy="true"');
    expect(fromMenu).not.toContain('scene-loading-line');
    // Leaving a game, its HUD goes at once: only the guard.
    const fromGame = render(createAppStore({ scene: 'GAME', loading: true, loadingTo: 'MENU' }));
    expect(fromGame).not.toContain('game-hud');
    expect(fromGame).toContain('data-testid="scene-loading"');
    // Once shown, the line in place of the screen.
    const shown = renderToStaticMarkup(<SceneLoading to="GAME" shown />);
    expect(shown).toContain('data-testid="scene-loading-line"');
    expect(shown).toContain('Into the forest…');
    expect(shown).toContain('role="status"');
    // In: the tapped screen's words go first, then the night and the words, then the picture: a
    // short dip. Out (#388 round 3): the words and marks first, the lights out, then mist rises,
    // the picture goes under it once it is whole (650 ms), and it thins over the game (1250 ms in
    // all); the cover's own last 34 ms takes what is left.
    expect(shown).toContain('--held-fade:90ms');
    expect(shown).toContain('--fade-in:100ms');
    expect(shown).toContain('--words-in:80ms');
    expect(shown).toContain('--picture-in:240ms');
    expect(shown).toContain('--words-out:200ms');
    expect(shown).toContain('--lights-out:300ms');
    expect(shown).toContain('--mist:1250ms');
    expect(shown).toContain('--mist-cover:650ms');
    expect(shown).toContain('data-testid="scene-loading-curtain"');
    expect(shown).toContain('--fade-out:34ms');
    // Into a game, the marks are seen all lit for a moment before the words go; not elsewhere.
    expect(shown).toContain('--hold:120ms');
    expect(renderToStaticMarkup(<SceneLoading to="LOBBY" shown />)).toContain('--hold:0ms');
    expect(shown).not.toContain('data-leaving');
    // The picture for the way the phone is held; before it has arrived, the plain night only.
    expect(shown).toContain('data-testid="scene-loading-picture"');
    expect(shown).toContain('data-orientation="portrait"');
    expect(shown).toContain('data-ready="false"');
    // Not coming in before it is decoded and painted once (#388).
    expect(shown).not.toContain('data-in');
    expect(shown).not.toContain('background-image');
    // A mark for each real load step, none lit before the load has done any.
    expect(SCENE_LOADING_STEPS).toEqual(['worldgen', 'scenery', 'loaded']);
    expect(shown.match(/data-step=/g)).toHaveLength(3);
    expect(shown).not.toContain('data-done="true"');
    // The first step is under way: its mark alone pulses.
    expect(shown.match(/data-current="true"/g)).toHaveLength(1);
    expect(shown).toMatch(/data-step="worldgen" data-done="false" data-current="true"/);
    // Other scenes have no steps to show.
    expect(renderToStaticMarkup(<SceneLoading to="LOBBY" shown />)).not.toContain('data-step=');
    // Melting out over the next scene: still the line, no longer busy.
    const leaving = renderToStaticMarkup(<SceneLoading to="GAME" shown leaving />);
    expect(leaving).toContain('data-leaving="true"');
    expect(leaving).toContain('aria-busy="false"');
    expect(leaving).toContain('Into the forest…');
    expect(sceneLoadingLine('LOBBY')).toBe('Loading…');
    expect(sceneLoadingLine(null)).toBe('Loading…');
    expect(SCENE_LOADING_DELAY_MS).toBe(300);
    // Not loading: no guard.
    expect(render()).not.toContain('scene-loading');
  });

  it('shows no mouse and keyboard hint on a touch screen (#198)', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' }));
    try {
      const html = render(createAppStore({ scene: 'GAME' }));
      expect(html).toContain('game-hud');
      expect(html).not.toContain('data-testid="lock-hint"');
      expect(html).not.toMatch(/mouse|click/i);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('lobby screen', () => {
  afterEach(() => resetGameState());
  const lobby = (readyB: boolean): LobbyState => ({
    phase: 'LOBBY',
    settings: { ...DEFAULT_LOBBY_SETTINGS, difficulty: 'HARD' },
    acceptingPlayers: true,
    players: [
      { playerId: 'a', displayName: 'Ana', ready: false, host: true, connected: true },
      { playerId: 'b', displayName: 'Bo', ready: readyB, host: false, connected: false },
    ],
  });
  const lobbyHtml = (me: string, readyB = false) =>
    renderToStaticMarkup(
      <AppStoreContext.Provider value={createAppStore({ scene: 'LOBBY' })}>
        <LobbyView lobby={lobby(readyB)} code="ABCDEF" me={me} />
      </AppStoreContext.Provider>,
    );

  it('shows the code, copy buttons, players with host badge and ready state', () => {
    const html = lobbyHtml('a');
    expect(html).toContain('data-testid="lobby-code">ABCDEF<');
    expect(html).toContain('data-testid="copy-code"');
    expect(html).toContain('data-testid="copy-link"');
    expect(html).toMatch(/Ana<span[^>]*> \(you\)<\/span><\/span><span[^>]*>Host</);
    expect(html).toContain('data-ready="false" data-connected="false"');
    expect(html).toContain('Reconnecting');
    expect(html).toContain('<option value="HARD" selected="">Hard</option>');
    expect(html).toContain('data-testid="lobby-character"');
  });

  it('gives the host settings and a start button that needs a ready player', () => {
    const host = lobbyHtml('a');
    expect(host).toMatch(/data-testid="lobby-start" disabled=""/);
    expect(host).not.toMatch(/data-testid="setting-difficulty" disabled=""/);
    expect(lobbyHtml('a', true)).not.toMatch(/data-testid="lobby-start" disabled=""/);
    const guest = lobbyHtml('b');
    expect(guest).not.toContain('lobby-start');
    expect(guest).toContain('Waiting for the host');
    expect(guest).toMatch(/data-testid="setting-difficulty" disabled=""/);
  });

  it('has "The Hollowman listens" on by default, for the host, and a privacy link (#230, #244)', () => {
    const host = lobbyHtml('a');
    expect(host).toMatch(/data-testid="setting-hollowman-listens" checked=""/);
    expect(host).not.toMatch(/data-testid="setting-hollowman-listens"[^>]*disabled=""/);
    // The AI disclosure lives in the privacy notice now (owner decision, #244), not the lobby.
    expect(host).not.toContain('hollowman-notice');
    expect(host).not.toContain('AI service');
    const guest = lobbyHtml('b');
    expect(guest).toMatch(/data-testid="setting-hollowman-listens"[^>]*disabled=""/);
    for (const html of [host, guest]) expect(html).toContain('data-testid="lobby-privacy"');
  });

  it('renders nothing until connected, and builds share links', () => {
    expect(render(createAppStore({ scene: 'LOBBY' }))).toBe('');
    expect(joinLink('ABCDEF', 'https://play.example.com')).toBe(
      'https://play.example.com/join/ABCDEF',
    );
  });
});
