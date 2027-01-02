import { MAX_PLAYERS, type Phase } from '@fch/protocol';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { touchPrimary } from '../../engine/touch';
import { onGameEvents, selectPlayerCount, useGameState } from '../../state/game-store';
import { useInteractionState } from '../../state/interaction-store';
import { useViewState } from '../../state/view-store';
import { commsVisible } from './comms/ChatPanel';
import { ChihuahuaHud, PartyList } from './chihuahuas/ChihuahuaHud';
import { CommsHud } from './comms/CommsHud';
import { DownedOverlay } from './downed/DownedOverlay';
import styles from './GameHud.module.css';
import { CarvedIcon } from '../icons/CarvedIcon';
import { GameMenu } from './GameMenu';
import { CarvedEdge } from '../carved/CarvedEdge';
import { InteractPrompt } from './InteractPrompt';
import { TouchControls } from '../touch/TouchControls';
import { selectArmed, selectDowned } from '../touch/touch-context';
import { CrewGrowlSign } from './chihuahuas/CrewGrowlSign';
import { FoeArrows } from './FoeArrows';
import { FoeMark } from './FoeMark';
import { Reticle } from './Reticle';
import { useInputMode } from '../../input/touch/input-mode';
import { InventoryScreen } from './inventory/InventoryScreen';
import { isTyping, receiveStashEvents, setInventoryOpen, toggleInventory } from './inventory/open';
import { selectPhaseDetail, selectPhaseTitle } from './phase-labels';
import { SkyGlyph } from './sky-glyph';
import { countHudRender } from './hud-renders';
import { HitMark, LowHealthEdge, useVitals, VitalsHud } from './vitals/VitalsHud';
import { HudBoundary } from '../hud-boundary';
import { releaseTouchInput } from '../../input/touch/touch-bridge';
import { XpHud } from './xp/XpHud';
import { GuideLine } from '../guide/GuideLine';
import { useGuideAsks } from '../guide/guide-asks';
import { guideOn } from '../guide/guide-switch';

interface VitalsFlags {
  readonly shown: boolean;
  readonly low: boolean;
}
const NO_VITALS: VitalsFlags = { shown: false, low: false };

/**
 * The health and stamina card, with its own subscription to the game (#412: in the HUD, each
 * snapshot that moved stamina rendered the whole HUD). It tells the HUD only the two things the
 * HUD itself draws from: whether the card shows, and whether health is low.
 */
function VitalsSlot({
  touch,
  onFlags,
}: {
  touch: boolean;
  onFlags: (set: (was: VitalsFlags) => VitalsFlags) => void;
}) {
  const vitals = useVitals();
  const shown = vitals?.shown ?? false;
  const low = vitals?.low ?? false;
  useLayoutEffect(() => {
    onFlags((was) => (was.shown === shown && was.low === low ? was : { shown, low }));
  }, [shown, low, onFlags]);
  // Gone (its boundary caught a fault): no card, and no low-health rim, in the HUD.
  useLayoutEffect(() => () => onFlags(() => NO_VITALS), [onFlags]);
  return vitals ? <VitalsHud view={vitals} touch={touch} /> : null;
}

/** In-game HUD placeholder. The overlay passes the pointer through except on `.ui-interactive`. */
export function GameHud() {
  countHudRender();
  const guide = useMemo(() => guideOn(), []);
  const phase = useGameState((s) => s.phase);
  const code = useGameState((s) => s.gameCode);
  const players = useGameState(selectPlayerCount);
  const mode = useGameState((s) => s.mode);
  const reconnecting = useGameState((s) => s.reconnecting);
  const aiming = useViewState((s) => s.aiming);
  // The aim dot's shape and reaction (#296 round 4).
  const armed = useGameState(selectArmed);
  // Anything in the hand: with empty hands and nothing to use, the touch aim dot is not drawn.
  const holding = useGameState((s) => s.equipment?.MAIN_HAND != null);
  // Down, nothing can be aimed (#296 round 11 review: the crosshair showed cut by the card).
  const down = useGameState(selectDowned);
  const usable = useInteractionState((s) => s.prompt !== null);
  const locked = useViewState((s) => s.pointerLocked);
  const inventoryOpen = useViewState((s) => s.inventoryOpen);
  const asks = useGuideAsks();
  const xpShown = useViewState((s) => s.xpShown);
  // The top-right row's slot for the chat and ping buttons on touch (#296 round 3).
  const [commsSlot, setCommsSlot] = useState<HTMLElement | null>(null);
  const madeCount = useInteractionState((s) => s.madeCount);
  // The hints are for a mouse and keyboard; a finger gets the touch controls instead (#219).
  const [coarse] = useState(touchPrimary);
  const touch = useInputMode() === 'TOUCH' || coarse;
  useInventoryKey();
  // On a touch screen the game code and player count live in the in-game menu once the game has
  // started (#296 round 5 review: the top of a phone is for the game); the lobby shows them too.
  const codeShown = !!code && !touch;
  // Only whether the card shows and health is low: the card renders on its own with each change
  // of health or stamina, not the whole HUD (#412).
  const [vitalsFlags, setVitalsFlags] = useState(NO_VITALS);
  const vitalsShown = vitalsFlags.shown;
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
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
      // While the menu is open, it is the only thing on the screen (#296 round 7).
      data-menu={menuOpen ? 'open' : undefined}
      // The chat and ping buttons are in the top-right row (#296 round 3).
      data-comms={touch && commsVisible(mode) ? 'true' : 'false'}
      data-vitals={vitalsShown ? 'true' : 'false'}
    >
      {/* Under everything: the low-health rim at the screen's edges (#337). */}
      <LowHealthEdge low={vitalsFlags.low} />
      {/* First, so the rest of the HUD sits above it (#219). Hidden while the menu is open. */}
      {/* Its own boundary, which always tries again: a broken label never takes the controls away
          (#404). */}
      {!menuOpen && (
        <HudBoundary name="touch-controls" always onFailure={releaseTouchInput}>
          <TouchControls />
        </HudBoundary>
      )}
      {/* Down, nothing can be aimed: no hit mark round the crosshair (#296 round 11). */}
      {!down && <HitMark />}
      <HudBoundary name="vitals">
        <VitalsSlot touch={touch} onFlags={setVitalsFlags} />
      </HudBoundary>
      {!down && !menuOpen && <FoeMark armed={armed} />}
      {!down && !menuOpen && <FoeArrows />}
      {!down && !menuOpen && <CrewGrowlSign />}
      {!down && (
        <Reticle
          aiming={aiming}
          touch={touch}
          armed={armed}
          holding={holding}
          // #296 round 12: a foe in reach is marked on the foe itself (`FoeMark`), not here.
          target={usable ? 'use' : 'none'}
        />
      )}
      {codeShown && (
        <div
          className={`hud-legible carved ${styles.code}`}
          data-testid="game-code"
          data-guide-clear
        >
          <span className={styles.codeLabel}>Game code</span>
          <span className={styles.codeValue}>{code}</span>
          <span className={styles.codeLabel} data-testid="player-count">
            {players} / {MAX_PLAYERS} players
          </span>
          <CarvedEdge seed={4} />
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
          <HudBoundary name="phase">
            <PhaseClock phase={phase} />
          </HudBoundary>
        </div>
        {/* The downed card keeps off these (#296 round 9), as it does the clock. */}
        <div className={styles.buttons} data-keep-clear data-keep-clear-control>
          {touch && <span ref={setCommsSlot} className={styles.commsSlot} />}
          <button
            type="button"
            className={`btn ui-interactive ${styles.packButton}`}
            onClick={() => toggleInventory()}
            aria-label="Inventory"
            aria-keyshortcuts="I"
            aria-expanded={inventoryOpen}
            data-testid="open-inventory"
            // #397 rule 5: lit while the guide asks the player to open the pack.
            data-guide={asks === 'PACK' ? 'guided' : undefined}
          >
            <CarvedIcon name="pack" size={20} />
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
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            data-testid="menu"
            onClick={() => setMenuOpen((o) => !o)}
          >
            Menu
          </button>
        </div>
        <HudBoundary name="party">
          <PartyList />
        </HudBoundary>
      </div>
      {menuOpen && (
        <GameMenu
          code={code}
          players={players}
          multiplayer={mode === 'MULTIPLAYER'}
          onClose={closeMenu}
        />
      )}
      {/* Each part in its own boundary (#404): one that throws is left out for a moment and tried
          again, and the rest, the Menu button with it, keeps working. */}
      {!inventoryOpen && !menuOpen && (
        <HudBoundary name="interact-prompt">
          <InteractPrompt />
        </HudBoundary>
      )}
      {!inventoryOpen && !menuOpen && (
        <HudBoundary name="chihuahuas">
          <ChihuahuaHud />
        </HudBoundary>
      )}
      {!menuOpen && (
        <HudBoundary name="comms">
          <CommsHud dockSlot={touch ? commsSlot : null} />
        </HudBoundary>
      )}
      <HudBoundary name="xp">
        <XpHud />
      </HudBoundary>
      {guide && (
        <HudBoundary name="guide">
          <GuideLine hidden={inventoryOpen || menuOpen} />
        </HudBoundary>
      )}
      <HudBoundary name="downed">
        <DownedOverlay />
      </HudBoundary>
      {inventoryOpen && (
        // A broken inventory closes, so the game and the Menu button are back in view.
        <HudBoundary name="inventory" onFailure={() => setInventoryOpen(false)}>
          <InventoryScreen />
        </HudBoundary>
      )}
    </div>
  );
}

/**
 * The clock card (its own boundary, #404). It reads the card's text, not the tick: that changes
 * once a second (#393, React #185).
 */
function PhaseClock({ phase }: { phase: Phase }) {
  const title = useGameState(selectPhaseTitle);
  const detail = useGameState(selectPhaseDetail);
  return (
    <div
      className={`hud-legible carved ${styles.clock}`}
      data-testid="phase-clock"
      data-known={detail ? 'true' : 'false'}
      data-keep-clear
    >
      <SkyGlyph phase={phase} className={styles.sky} />
      <div className={styles.clockText}>
        <div
          data-testid="phase"
          data-phase={phase}
          style={{ fontWeight: 600, fontSize: 'var(--font-size-lg)' }}
        >
          {title}
        </div>
        {detail && (
          <div data-testid="phase-time" className={styles.phaseTime}>
            {detail}
          </div>
        )}
      </div>
      <CarvedEdge seed={2} />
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
