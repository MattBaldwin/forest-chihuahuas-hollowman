import { MAX_PLAYERS } from '@fch/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { setPauseReason } from '../../state/game-store';
import { useApp } from '../app-context';
import { CarvedEdge } from '../carved/CarvedEdge';
import { CarvedIcon } from '../icons/CarvedIcon';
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
  // Open, the menu pauses single player (#406's `MENU` reason), as the bag does; multiplayer
  // never pauses. Its own reason: closing it never lifts another pause (the bag, the background).
  useEffect(() => {
    setPauseReason('MENU', true);
    return () => {
      setPauseReason('MENU', false);
    };
  }, []);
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
  // Only where there is a keyboard and a mouse does a panel put focus on its first choice: a
  // phone would show the focus look on a button nobody touched (#296 round 7: Done paler).
  const [keyboardFirst] = useState(
    () =>
      typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches,
  );
  const more = useMoreBelow();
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
            <h2 className={styles.heading} data-testid="menu-settings-heading">
              Settings
            </h2>
            <button
              type="button"
              className={`btn carved ${styles.primary} ${styles.done}`}
              autoFocus={keyboardFirst}
              data-testid="menu-settings-done"
              onClick={() => setView('MAIN')}
            >
              <CarvedEdge seed={81} />
              Done
            </button>
            <div
              className={styles.settingsWrap}
              data-more={more.below ? 'true' : 'false'}
              data-above={more.above ? 'true' : 'false'}
              style={{ ['--fade-cut' as string]: `${more.fadeBottom}px` }}
            >
              <div
                className={styles.settings}
                data-testid="menu-settings-view"
                ref={more.ref}
                onScroll={more.update}
              >
                <SettingsPanel inGame />
              </div>
              {/* There is more below: a mark at the foot of the fade (#296 round 7). */}
              <svg
                className={styles.moreMark}
                data-testid="menu-settings-more"
                viewBox="0 0 20 12"
                width="20"
                height="12"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M3 3l7 6 7-6" />
              </svg>
            </div>
          </>
        ) : (
          <>
            {shareable && (
              <div className={styles.code} data-testid="menu-code">
                <span className={styles.codeLabel}>Game code</span>
                <span className={styles.codeValue}>{code}</span>
                <span
                  className={`${styles.codeLabel} ${styles.count}`}
                  data-testid="menu-player-count"
                >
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
                  className={`btn carved ${styles.primary}`}
                  autoFocus={keyboardFirst}
                  data-testid="leave-stay"
                  onClick={() => setView('MAIN')}
                >
                  <CarvedEdge seed={82} />
                  Stay
                </button>
                <button
                  type="button"
                  className={`btn carved ${styles.leave}`}
                  data-testid="leave-confirm"
                  onClick={() => goTo('MENU')}
                >
                  <CarvedEdge seed={83} />
                  Leave
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className={`btn carved ${styles.primary}`}
                  autoFocus={keyboardFirst}
                  data-testid="menu-back"
                  onClick={onClose}
                >
                  <CarvedEdge seed={84} />
                  Back to game
                </button>
                <button
                  type="button"
                  className={`btn carved ${styles.quiet}`}
                  data-testid="menu-open-settings"
                  onClick={() => setView('SETTINGS')}
                >
                  <CarvedEdge seed={85} />
                  Settings
                </button>
                <button
                  type="button"
                  className={`btn carved ${styles.quiet} ${styles.apart}`}
                  data-testid="leave-game"
                  onClick={() => setView('LEAVE')}
                >
                  <CarvedEdge seed={86} />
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

/** A row cut by the list's edge shows at least this share of itself (#296 round 12, H). */
const PEEK_MIN = 0.3;
/** Whole rows the list keeps in view when it is capped for a cut row (#296 round 8: four). */
const PEEK_KEEP_WHOLE = 4;

/**
 * Whether a scrolling box has more below what is shown: `below` for its fade and mark, kept up to
 * date as it scrolls and as it or its content changes size.
 */
function useMoreBelow(): {
  ref: (el: HTMLDivElement | null) => void;
  update: () => void;
  below: boolean;
  /** Scrolled down: rows are cut off at the top too (#296 round 10: they fade there as well). */
  above: boolean;
  /**
   * How far up from the box's bottom the fade starts, px: from the last whole row's bottom
   * (#296 round 11 review: a fixed band dimmed the lower half of a whole row's FULL pill).
   */
  fadeBottom: number;
} {
  const [below, setBelow] = useState(false);
  const [above, setAbove] = useState(false);
  const [fadeBottom, setFadeBottom] = useState(0);
  const el = useRef<HTMLDivElement | null>(null);
  const update = useCallback(() => {
    const box = el.current;
    const more = !!box && box.scrollHeight - box.scrollTop - box.clientHeight > 2;
    setBelow(more);
    setAbove(!!box && box.scrollTop > 2);
    if (!box || !more) return setFadeBottom(0);
    const b = box.getBoundingClientRect();
    let whole = b.top;
    for (const row of box.querySelectorAll('[data-settings-row]')) {
      const r = row.getBoundingClientRect();
      if (r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5) whole = Math.max(whole, r.bottom);
    }
    setFadeBottom(Math.round(Math.max(0, b.bottom - whole)));
  }, []);
  /*
   * #296 round 12, H: when there is more below, a row is seen cut by the edge, hinting at it. If
   * the list happens to end level with a row's foot (nothing peeks), its height is capped through
   * the last whole row's middle, as long as `PEEK_KEEP_WHOLE` whole rows still show (round 8).
   * Measured unscrolled, when the box is laid out or the window changes size; never as it scrolls.
   */
  const fit = useCallback(() => {
    const box = el.current;
    if (!box) return;
    box.style.maxHeight = '';
    const top = box.getBoundingClientRect().top - box.scrollTop;
    const height = box.clientHeight;
    if (box.scrollHeight - height > 2) {
      const rows = Array.from(box.querySelectorAll('[data-settings-row]'))
        .map((r) => r.getBoundingClientRect())
        .filter((r) => r.height > 0)
        .map((r) => ({ top: r.top - top, bottom: r.bottom - top, height: r.height }));
      const next = rows.findIndex((r) => r.bottom > height + 0.5);
      const row = rows[next];
      if (row && height - row.top < PEEK_MIN * row.height && next - 1 >= PEEK_KEEP_WHOLE) {
        const last = rows[next - 1]!;
        box.style.maxHeight = `${Math.round(last.top + last.height / 2)}px`;
      }
    }
    update();
  }, [update]);
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [fit]);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      observer.current?.disconnect();
      el.current = node;
      if (node && typeof ResizeObserver === 'function') {
        observer.current = new ResizeObserver(update);
        observer.current.observe(node);
        if (node.firstElementChild) observer.current.observe(node.firstElementChild);
      }
      fit();
    },
    [update, fit],
  );
  return { ref, update, below, above, fadeBottom };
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
      className={`btn carved ${styles.share}`}
      data-testid="menu-share"
      data-mode={mode}
      onClick={() => void share()}
    >
      <CarvedEdge seed={87} />
      {/* Two chain links: the join link, cut like every glyph (#296 round 7). */}
      <CarvedIcon name="share" size={20} />
      <span>{copied ? 'Link copied' : mode === 'SHARE' ? 'Share' : 'Copy link'}</span>
    </button>
  );
}
