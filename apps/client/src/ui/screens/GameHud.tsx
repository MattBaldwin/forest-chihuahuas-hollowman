import { MAX_PLAYERS } from '@fch/protocol';
import { useEffect, useState } from 'react';
import { touchPrimary } from '../../engine/touch';
import { useApp } from '../app-context';
import { onGameEvents, selectPlayerCount, useGameState } from '../../state/game-store';
import { useViewState } from '../../state/view-store';
import { commsVisible } from './comms/ChatPanel';
import { CommsHud } from './comms/CommsHud';
import styles from './GameHud.module.css';
import { CarvedIcon } from '../icons/CarvedIcon';
import { InteractPrompt } from './InteractPrompt';
import { TouchControls } from '../touch/TouchControls';
import { selectArmed, selectFoeInAim } from '../touch/touch-context';
import { useInteractionState } from '../../state/interaction-store';
import { useInputMode } from '../../input/touch/input-mode';
import { InventoryScreen } from './inventory/InventoryScreen';
import { isTyping, receiveStashEvents, setInventoryOpen, toggleInventory } from './inventory/open';
import { phaseLabel } from './phase-labels';
import { HitMark, LowHealthEdge, useVitals, VitalsHud } from './vitals/VitalsHud';
import { XpHud } from './xp/XpHud';

/** In-game HUD placeholder. The overlay passes the pointer through except on `.ui-interactive`. */
export function GameHud() {
  const goTo = useApp((s) => s.goTo);
  const phase = useGameState((s) => s.phase);
  const clock = useGameState((s) => s.phaseClock);
  const tick = useGameState((s) => s.tick);
  const label = phaseLabel(phase, clock, tick);
  const code = useGameState((s) => s.gameCode);
  const players = useGameState(selectPlayerCount);
  const mode = useGameState((s) => s.mode);
  const reconnecting = useGameState((s) => s.reconnecting);
  const aiming = useViewState((s) => s.aiming);
  // The aim dot's shape and reaction (#296 round 4).
  const armed = useGameState(selectArmed);
  const foe = useGameState(selectFoeInAim);
  const usable = useInteractionState((s) => s.prompt !== null);
  const locked = useViewState((s) => s.pointerLocked);
  const inventoryOpen = useViewState((s) => s.inventoryOpen);
  const xpShown = useViewState((s) => s.xpShown);
  // The top-right row's slot for the chat and ping buttons on touch (#296 round 3).
  const [commsSlot, setCommsSlot] = useState<HTMLElement | null>(null);
  // The hints are for a mouse and keyboard; a finger gets the touch controls instead (#219).
  const [coarse] = useState(touchPrimary);
  const touch = useInputMode() === 'TOUCH' || coarse;
  useInventoryKey();
  // On a touch screen the game code and player count live in the in-game menu once the game has
  // started (#296 round 5 review: the top of a phone is for the game); the lobby shows them too.
  const codeShown = !!code && !touch;
  const vitals = useVitals();
  const vitalsShown = vitals?.shown ?? false;
  const [menuOpen, setMenuOpen] = useState(false);
  // Leaving asks once more (#296 round 4): the menu is one tap from a fight.
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!menuOpen) setLeaving(false);
  }, [menuOpen]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);
  return (
    <div
      data-testid="game-hud"
      // The touch XP bar sits under the game code at the top left (#254).
      style={{
        position: 'absolute',
        inset: 0,
        ['--hud-code-height' as string]: codeShown ? 'var(--hud-code-block)' : '0px',
        ['--hud-xp-height' as string]: xpShown ? 'var(--hud-xp-block)' : '0px',
        ['--hud-vitals-height' as string]: vitalsShown ? 'var(--hud-vitals-block)' : '0px',
      }}
      className={styles.root}
      data-touch={touch ? 'true' : 'false'}
      // The chat and ping buttons are in the top-right row (#296 round 3).
      data-comms={touch && commsVisible(mode) ? 'true' : 'false'}
      data-vitals={vitalsShown ? 'true' : 'false'}
    >
      {/* Under everything: the low-health rim at the screen's edges (#337). */}
      <LowHealthEdge low={vitals?.low ?? false} />
      {/* First, so the rest of the HUD sits above it (#219). Hidden while the menu is open. */}
      {!menuOpen && <TouchControls />}
      <HitMark />
      {vitals && <VitalsHud view={vitals} touch={touch} />}
      <div
        data-testid="reticle"
        className={styles.reticle}
        data-aiming={aiming ? 'true' : 'false'}
        data-touch={touch ? 'true' : 'false'}
        data-armed={armed ? 'true' : 'false'}
        data-target={foe ? 'foe' : usable ? 'use' : 'none'}
        aria-hidden="true"
      />
      {codeShown && (
        <div className={`hud-legible ${styles.code}`} data-testid="game-code">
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
      {!locked && !inventoryOpen && !touch && (
        <div data-testid="lock-hint" className={styles.hint}>
          Click to look around · Right mouse to aim · V to swap shoulder · I for inventory
        </div>
      )}
      <div className={styles.topRight} data-touch={touch ? 'true' : 'false'}>
        <div className={styles.clockSlot}>
          <div
            className={`hud-legible ${styles.clock}`}
            data-testid="phase-clock"
            data-known={label.detail ? 'true' : 'false'}
          >
            <div
              data-testid="phase"
              data-phase={phase}
              style={{ fontWeight: 600, fontSize: 'var(--font-size-lg)' }}
            >
              {label.title}
            </div>
            {label.detail && (
              <div data-testid="phase-time" className={styles.phaseTime}>
                {label.detail}
              </div>
            )}
          </div>
        </div>
        <div className={styles.buttons}>
          {touch && <span ref={setCommsSlot} className={styles.commsSlot} />}
          <button
            type="button"
            className={`btn ui-interactive ${styles.packButton}`}
            onClick={() => toggleInventory()}
            aria-label="Inventory"
            aria-keyshortcuts="I"
            aria-expanded={inventoryOpen}
            data-testid="open-inventory"
          >
            <CarvedIcon name="pack" size={20} />
            <span className={styles.packLabel}>Inventory</span>
            <kbd className={styles.key}>I</kbd>
          </button>
          <button
            type="button"
            className="btn ui-interactive"
            style={{ width: 'auto' }}
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            data-testid="menu"
            onClick={() => setMenuOpen((o) => !o)}
          >
            Menu
          </button>
        </div>
      </div>
      {/* The menu (#296 round 5 review): an opaque panel over the dimmed game, with the chat,
          the action buttons and the stick out of the way while it is open. */}
      {menuOpen && (
        <div
          className={`ui-interactive ${styles.menuScrim}`}
          data-testid="menu-scrim"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
        >
          <div
            className={styles.menuSheet}
            role="dialog"
            aria-modal="true"
            aria-label="Game menu"
            data-testid="game-menu"
          >
            {code && (
              <div className={styles.menuCode} data-testid="menu-code">
                <span className={styles.codeLabel}>Game code</span>
                <span className={styles.codeValue}>{code}</span>
                <span className={styles.codeLabel} data-testid="menu-player-count">
                  {players} / {MAX_PLAYERS} players
                </span>
              </div>
            )}
            {leaving ? (
              <div className={styles.menuConfirm} role="group" aria-label="Leave this game?">
                <p className={styles.menuConfirmText} data-testid="leave-confirm-text">
                  Leave this game?
                </p>
                <button
                  type="button"
                  className={`btn ${styles.menuPrimary}`}
                  autoFocus
                  data-testid="leave-stay"
                  onClick={() => setLeaving(false)}
                >
                  Stay
                </button>
                <button
                  type="button"
                  className={`btn ${styles.menuLeave}`}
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
                  className={`btn ${styles.menuPrimary}`}
                  autoFocus
                  data-testid="menu-back"
                  onClick={() => setMenuOpen(false)}
                >
                  Back to game
                </button>
                <button
                  type="button"
                  className={`btn ${styles.menuQuiet}`}
                  data-testid="leave-game"
                  onClick={() => setLeaving(true)}
                >
                  Leave game
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {!inventoryOpen && !menuOpen && <InteractPrompt />}
      {!menuOpen && <CommsHud dockSlot={touch ? commsSlot : null} />}
      <XpHud />
      {inventoryOpen && <InventoryScreen />}
    </div>
  );
}

/** `I` opens and closes the inventory anywhere in the game (except while typing); so does the stash. */
function useInventoryKey(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyI' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping(e.target)) return;
      e.preventDefault();
      toggleInventory();
    };
    window.addEventListener('keydown', onKey);
    // The camp stash opens the same screen when the authority says this player opened it (#38).
    const stopStash = onGameEvents(receiveStashEvents);
    return () => {
      window.removeEventListener('keydown', onKey);
      stopStash();
      setInventoryOpen(false);
    };
  }, []);
}
