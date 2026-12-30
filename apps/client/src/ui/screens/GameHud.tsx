import { MAX_PLAYERS } from '@fch/protocol';
import { lazy, Suspense, useEffect, useState } from 'react';
import { touchPrimary } from '../../engine/touch';
import { useApp } from '../app-context';
import { onGameEvents, selectPlayerCount, useGameState } from '../../state/game-store';
import { useInteractionState } from '../../state/interaction-store';
import { useViewState } from '../../state/view-store';
import { ChihuahuaHud, PartyList } from './chihuahuas/ChihuahuaHud';
import { CommsHud } from './comms/CommsHud';
import { DownedOverlay } from './downed/DownedOverlay';
import styles from './GameHud.module.css';
import { Icon } from './inventory/icons';
import { InteractPrompt } from './InteractPrompt';
import { TouchControls } from '../touch/TouchControls';
import { useInputMode } from '../../input/touch/input-mode';
import { InventoryScreen } from './inventory/InventoryScreen';
import { isTyping, receiveStashEvents, setInventoryOpen, toggleInventory } from './inventory/open';
import { phaseLabel } from './phase-labels';
import { HudBoundary } from '../hud-boundary';
import { releaseTouchInput } from '../../input/touch/touch-bridge';
import { XpHud } from './xp/XpHud';
import { DEV_CONSOLE } from '../../dev/dev-flag';

/**
 * The developer console (#30), its own chunk: only a build with the console fetches it, so a
 * deployed build never loads it.
 */
const DevConsole = DEV_CONSOLE
  ? lazy(() => import('../dev/DevConsole').then((m) => ({ default: m.DevConsole })))
  : null;

/** In-game HUD placeholder. The overlay passes the pointer through except on `.ui-interactive`. */
export function GameHud() {
  const goTo = useApp((s) => s.goTo);
  const code = useGameState((s) => s.gameCode);
  const players = useGameState(selectPlayerCount);
  const reconnecting = useGameState((s) => s.reconnecting);
  const aiming = useViewState((s) => s.aiming);
  const locked = useViewState((s) => s.pointerLocked);
  const inventoryOpen = useViewState((s) => s.inventoryOpen);
  const madeCount = useInteractionState((s) => s.madeCount);
  // The hints are for a mouse and keyboard; a finger gets the touch controls instead (#219).
  const [coarse] = useState(touchPrimary);
  const touch = useInputMode() === 'TOUCH' || coarse;
  useInventoryKey();
  return (
    <div
      data-testid="game-hud"
      // The touch XP bar sits under the game code at the top left (#254).
      style={{
        position: 'absolute',
        inset: 0,
        ['--hud-code-height' as string]: code ? '76px' : '0px',
      }}
    >
      {/* First, so the rest of the HUD sits above it (#219). Its own boundary, which always tries
          again: a broken label never takes the controls away (#404). */}
      <HudBoundary name="touch-controls" always onFailure={releaseTouchInput}>
        <TouchControls />
      </HudBoundary>
      <div
        data-testid="reticle"
        className={styles.reticle}
        data-aiming={aiming ? 'true' : 'false'}
        data-touch={touch ? 'true' : 'false'}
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
      {!locked && !inventoryOpen && !touch && (
        <div data-testid="lock-hint" className={styles.hint}>
          Click to look around · Right mouse to aim · V to swap shoulder · I for inventory
        </div>
      )}
      <div className={styles.topRight} data-touch={touch ? 'true' : 'false'}>
        <HudBoundary name="phase">
          <PhaseClock />
        </HudBoundary>
        <div className={styles.buttons}>
          <button
            type="button"
            className={`btn ui-interactive ${styles.packButton}`}
            onClick={() => toggleInventory()}
            aria-label="Inventory"
            aria-keyshortcuts="I"
            aria-expanded={inventoryOpen}
            data-testid="open-inventory"
          >
            <Icon name="pack" size={20} />
            <span className={styles.packLabel}>Inventory</span>
            {madeCount > 0 && (
              <span
                key={madeCount}
                className={styles.packPulse}
                aria-hidden="true"
                data-testid="pack-pulse"
              />
            )}
            <kbd className={styles.key}>I</kbd>
          </button>
          <button
            type="button"
            className="btn ui-interactive"
            style={{ width: 'auto' }}
            onClick={() => goTo('MENU')}
          >
            Menu
          </button>
        </div>
        <HudBoundary name="party">
          <PartyList />
        </HudBoundary>
      </div>
      {/* Each part in its own boundary (#404): one that throws is left out for a moment and tried
          again, and the rest, the Menu button with it, keeps working. */}
      {!inventoryOpen && (
        <HudBoundary name="interact-prompt">
          <InteractPrompt />
        </HudBoundary>
      )}
      {!inventoryOpen && (
        <HudBoundary name="chihuahuas">
          <ChihuahuaHud />
        </HudBoundary>
      )}
      <HudBoundary name="comms">
        <CommsHud />
      </HudBoundary>
      <HudBoundary name="xp">
        <XpHud />
      </HudBoundary>
      <HudBoundary name="downed">
        <DownedOverlay />
      </HudBoundary>
      {DevConsole && (
        <HudBoundary name="dev-console">
          <Suspense fallback={null}>
            <DevConsole />
          </Suspense>
        </HudBoundary>
      )}
      {inventoryOpen && (
        // A broken inventory closes, so the game and the Menu button are back in view.
        <HudBoundary name="inventory" onFailure={() => setInventoryOpen(false)}>
          <InventoryScreen />
        </HudBoundary>
      )}
    </div>
  );
}

/** The day or night and the time left in it. */
function PhaseClock() {
  const phase = useGameState((s) => s.phase);
  const clock = useGameState((s) => s.phaseClock);
  const tick = useGameState((s) => s.tick);
  const label = phaseLabel(phase, clock, tick);
  return (
    <>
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
    </>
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
