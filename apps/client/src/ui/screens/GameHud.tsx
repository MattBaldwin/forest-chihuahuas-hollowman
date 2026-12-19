import { useApp } from '../app-context';
import { useGameState } from '../../state/game-store';

/** In-game HUD placeholder. The overlay passes the pointer through except on `.ui-interactive`. */
export function GameHud() {
  const goTo = useApp((s) => s.goTo);
  const phase = useGameState((s) => s.phase);
  return (
    <div data-testid="game-hud" style={{ position: 'absolute', inset: 0 }}>
      <div
        style={{
          position: 'absolute',
          top: 'var(--space-5)',
          right: 'var(--space-5)',
          textAlign: 'right',
        }}
      >
        <div style={{ fontWeight: 600, fontSize: 'var(--font-size-lg)' }}>{phase}</div>
        <button
          className="btn ui-interactive"
          style={{ marginTop: 'var(--space-2)', width: 'auto' }}
          onClick={() => goTo('MENU')}
        >
          Menu
        </button>
      </div>
    </div>
  );
}
