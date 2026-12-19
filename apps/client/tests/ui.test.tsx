import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createAppStore } from '../src/state/app-store';
import { App } from '../src/ui/App';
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

  it('opens the join panel pre-filled from /join/:code', () => {
    const html = render(createAppStore({ joinCode: 'ABCDEF' }));
    expect(html).toContain('data-testid="join-panel"');
    expect(html).toContain('value="ABCDEF"');
  });

  it('renders a screen per scene and nothing while loading', () => {
    expect(render(createAppStore({ scene: 'GAME' }))).toContain('game-hud');
  });

  it('shows the lock hint and a hidden reticle before the pointer is locked', () => {
    const game = () => render(createAppStore({ scene: 'GAME' }));
    expect(game()).toContain('data-testid="lock-hint"');
    expect(game()).toContain('data-aiming="false"');
    expect(render(createAppStore({ scene: 'LOBBY' }))).toContain('Lobby');
    expect(render(createAppStore({ scene: 'BUILDER' }))).toContain('Character');
    expect(render(createAppStore({ scene: 'ENDING' }))).toContain('Dawn');
    expect(render(createAppStore({ loading: true }))).toBe('');
  });
});
