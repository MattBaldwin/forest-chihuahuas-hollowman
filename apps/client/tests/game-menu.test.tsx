import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createAppStore } from '../src/state/app-store';
import { AppStoreContext } from '../src/ui/app-context';
import { GameMenu, shareMode } from '../src/ui/screens/GameMenu';
import { SettingsPanel } from '../src/ui/screens/settings/SettingsPanel';

/*
 * #296 round 6 review: the menu was "a generic dialog". Now the game's name in its own lettering,
 * the code large with a share button (multiplayer only), Back to game, Settings and Leave game.
 */

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <AppStoreContext.Provider value={createAppStore()}>{node}</AppStoreContext.Provider>,
  );

describe('the in-game menu', () => {
  it('in multiplayer: the title, the code with a share button, then the three choices', () => {
    const html = render(<GameMenu code="HKM234" players={3} multiplayer onClose={() => {}} />);
    expect(html).toContain('data-testid="menu-title"');
    expect(html).toContain('Hollowman');
    expect(html).toContain('HKM234');
    expect(html).toContain('3 / ');
    expect(html).toContain('data-testid="menu-share"');
    const order = ['menu-code', 'menu-back', 'menu-open-settings', 'leave-game'].map((id) =>
      html.indexOf(`data-testid="${id}"`),
    );
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('in single player: no code and nothing to share', () => {
    const html = render(
      <GameMenu code={null} players={1} multiplayer={false} onClose={() => {}} />,
    );
    expect(html).not.toContain('data-testid="menu-code"');
    expect(html).not.toContain('data-testid="menu-share"');
    expect(html).toContain('data-testid="menu-open-settings"');
  });

  it('shares with the system sheet where there is one, else copies the join link', () => {
    expect(shareMode({ share: async () => {} })).toBe('SHARE');
    expect(shareMode({})).toBe('COPY');
  });

  it('opens the main menu’s settings over the game, without the choices that leave it', () => {
    const full = render(<SettingsPanel />);
    const inGame = render(<SettingsPanel inGame />);
    for (const id of ['settings-quality', 'settings-controls', 'settings-combat']) {
      expect(inGame).toContain(`data-testid="${id}`);
    }
    for (const id of ['settings-content-warning', 'settings-run-benchmark']) {
      expect(full).toContain(`data-testid="${id}"`);
      expect(inGame).not.toContain(`data-testid="${id}"`);
    }
  });
});
