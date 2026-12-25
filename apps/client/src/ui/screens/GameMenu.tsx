import { MAX_PLAYERS } from '@fch/protocol';
import { useEffect, useState } from 'react';
import { useApp } from '../app-context';
import { CarvedEdge } from '../carved/CarvedEdge';
import styles from './GameMenu.module.css';
import { joinLink } from './lobby-labels';
import { SettingsPanel } from './settings/SettingsPanel';

/**
 * The in-game menu (#296 rounds 4 to 6): an opaque panel over the dimmed game, with the chat,
 * the action buttons and the stick out of the way while it is open.
 *
 * Round 6 review ("a generic dialog"): the game's name in its own lettering at the top; in a
 * multiplayer game the code, large, with a button to share it (the system share sheet where
 * there is one, else the join link copied); Back to game, the one filled choice; Settings, the
 * main menu's own panel over the game (it changes only this device's preferences, no game rules);
 * and Leave game, quieter, which asks once more.
 */
export function GameMenu({
  code,
  players,
  multiplayer,
  onClose,
}: {
  code: string | null;
  players: number;
  multiplayer: boolean;
  onClose: () => void;
}) {
  const goTo = useApp((s) => s.goTo);
  const [view, setView] = useState<'MAIN' | 'LEAVE' | 'SETTINGS'>('MAIN');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      // Escape steps back: out of Settings or the question first, then closes.
      if (view === 'MAIN') onClose();
      else setView('MAIN');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, onClose]);
  const shareable = multiplayer && !!code;
  return (
    <div
      className={`ui-interactive ${styles.scrim}`}
      data-testid="menu-scrim"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* The carved edge (#296 round 6) behind the sheet, which scrolls on a short screen. */}
      <CarvedEdge seed={7} sibling />
      <div
        className={`carved ${styles.sheet}`}
        data-view={view}
        data-code={shareable ? 'true' : 'false'}
        role="dialog"
        aria-modal="true"
        aria-label="Game menu"
        data-testid="game-menu"
      >
        <header className={styles.title} data-testid="menu-title">
          <span className={styles.kicker}>Forest Chihuahuas</span>
          <span className={styles.name}>Hollowman</span>
        </header>
        {view === 'SETTINGS' ? (
          <>
            <div className={styles.settings} data-testid="menu-settings-view">
              <SettingsPanel inGame />
            </div>
            <button
              type="button"
              className={`btn ${styles.primary}`}
              autoFocus
              data-testid="menu-settings-done"
              onClick={() => setView('MAIN')}
            >
              Done
            </button>
          </>
        ) : (
          <>
            {shareable && (
              <div className={styles.code} data-testid="menu-code">
                <span className={styles.codeLabel}>Game code</span>
                <span className={styles.codeValue}>{code}</span>
                <span className={styles.codeLabel} data-testid="menu-player-count">
                  {players} / {MAX_PLAYERS} players
                </span>
                <ShareButton code={code} />
              </div>
            )}
            {view === 'LEAVE' ? (
              <div className={styles.confirm} role="group" aria-label="Leave this game?">
                <p className={styles.confirmText} data-testid="leave-confirm-text">
                  Leave this game?
                </p>
                <button
                  type="button"
                  className={`btn ${styles.primary}`}
                  autoFocus
                  data-testid="leave-stay"
                  onClick={() => setView('MAIN')}
                >
                  Stay
                </button>
                <button
                  type="button"
                  className={`btn ${styles.leave}`}
                  data-testid="leave-confirm"
                  onClick={() => goTo('MENU')}
                >
                  Leave
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className={`btn ${styles.primary}`}
                  autoFocus
                  data-testid="menu-back"
                  onClick={onClose}
                >
                  Back to game
                </button>
                <button
                  type="button"
                  className={`btn ${styles.quiet}`}
                  data-testid="menu-open-settings"
                  onClick={() => setView('SETTINGS')}
                >
                  Settings
                </button>
                <button
                  type="button"
                  className={`btn ${styles.quiet}`}
                  data-testid="leave-game"
                  onClick={() => setView('LEAVE')}
                >
                  Leave game
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** How the code is shared here: the system share sheet, or the join link copied. */
export function shareMode(nav: Partial<Pick<Navigator, 'share' | 'clipboard'>>): 'SHARE' | 'COPY' {
  return typeof nav.share === 'function' ? 'SHARE' : 'COPY';
}

/** Share the game: the code and its join link. Says "Link copied" after a copy. */
function ShareButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const mode = shareMode(navigator);
  const link = joinLink(code);
  const share = async () => {
    if (mode === 'SHARE') {
      try {
        await navigator.share({ title: 'Hollowman', text: `Join my game: ${code}`, url: link });
      } catch {
        // Closed without sharing: nothing to do.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt('Copy this link:', link);
    }
  };
  return (
    <button
      type="button"
      className={`btn ${styles.share}`}
      data-testid="menu-share"
      data-mode={mode}
      onClick={() => void share()}
    >
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
        {/* A box with an arrow leaving it: share, on either platform. */}
        <path
          d="M10 2.5v9M6.5 6 10 2.5 13.5 6M6 9.5H4.5v8h11v-8H14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>{copied ? 'Link copied' : mode === 'SHARE' ? 'Share' : 'Copy link'}</span>
    </button>
  );
}
