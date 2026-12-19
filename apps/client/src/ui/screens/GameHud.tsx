import { MAX_PLAYERS } from '@fch/protocol';
import { useApp } from '../app-context';
import { selectPlayerCount, useGameState } from '../../state/game-store';
import { useViewState } from '../../state/view-store';
import styles from './GameHud.module.css';

/** In-game HUD placeholder. The overlay passes the pointer through except on `.ui-interactive`. */
export function GameHud() {
  const goTo = useApp((s) => s.goTo);
  const phase = useGameState((s) => s.phase);
  const code = useGameState((s) => s.gameCode);
  const players = useGameState(selectPlayerCount);
  const reconnecting = useGameState((s) => s.reconnecting);
  const aiming = useViewState((s) => s.aiming);
  const locked = useViewState((s) => s.pointerLocked);
  return (
    <div data-testid="game-hud" style={{ position: 'absolute', inset: 0 }}>
      <div
        data-testid="reticle"
        className={styles.reticle}
        data-aiming={aiming ? 'true' : 'false'}
        aria-hidden="true"
      />
      {code && (
        <div className={styles.code} data-testid="game-code">
          <span className={styles.codeLabel}>Game code</span>
          <span className={styles.codeValue}>{code}</span>
          <span className={styles.codeLabel} data-testid="player-count">
            {players} / {MAX_PLAYERS} players
          </span>
        </div>
      )}
      {reconnecting && (
        <div className={styles.reconnecting} role="status" data-testid="reconnecting">
          Connection lost · Reconnecting…
        </div>
      )}
      {!locked && (
        <div data-testid="lock-hint" className={styles.hint}>
          Click to look around · Right mouse to aim · V to swap shoulder
        </div>
      )}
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
