import { levelProgress, type ProgressionState } from '@fch/protocol';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { gameContent } from '../../../content';
import { useInputMode } from '../../../input/touch/input-mode';
import { useGameState, type XpGainView } from '../../../state/game-store';
import { viewStore } from '../../../state/view-store';
import { CarvedEdge } from '../../carved/CarvedEdge';
import { useNamingShown } from '../chihuahuas/naming-shown';
import styles from './XpHud.module.css';
import { gainLabel, gainNote, perkLines, xpDetail, xpLine } from './xp-labels';

/**
 * The HUD is quiet until it matters (art direction → HUD): the bar shows for this long after each
 * change, and as long when the player spawns, then it is gone completely (#296 round 3). The
 * level lives in the pack screen; a key press or a touch no longer brings the bar back.
 */
export const XP_QUIET_MS = 4000;
/** How long the level-up banner stays up. */
export const LEVEL_UP_MS = 3600;

const SIDEWAYS = '(orientation: landscape)';

/** Whether the screen is sideways, by the same media query the name card's CSS goes by. */
function useSideways(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const q = globalThis.matchMedia?.(SIDEWAYS);
      q?.addEventListener('change', changed);
      return () => q?.removeEventListener('change', changed);
    },
    () => globalThis.matchMedia?.(SIDEWAYS).matches ?? false,
    () => false,
  );
}

/**
 * The local player's level and XP bar (bottom left, with the vitals), the XP each award gave,
 * and a level-up banner (#43). Display only: everything comes from the authority's `XP_CHANGED`.
 */
export function XpHud() {
  const progression = useGameState((s) => s.progression);
  // #296 round 12, H: an award of nothing ("+0 XP") is not shown and does not wake the bar.
  const gain = useGameState((s) => (s.lastXpGain && s.lastXpGain.gained > 0 ? s.lastXpGain : null));
  const awake = useAwake(gain?.seq ?? 0);
  const touch = useInputMode() === 'TOUCH';
  // #296 round 11: while anyone is down, the top of the screen is the downed rows' and card's
  // (they sat over the waking bar sideways); the XP bar waits, the level is in the pack screen.
  const anyoneDown = useGameState((s) =>
    Object.values(s.entities).some((e) => e.player?.connected && e.player.downed),
  );
  // Sideways the card to name a recruit has the top centre, where this card sits (#397 follow-up,
  // item 9: it lay on the name card; moved under it, the name card covered the player's head).
  const naming = useNamingShown();
  const sideways = useSideways();
  const shown = awake && !!progression && !anyoneDown && !(naming && sideways);
  useEffect(() => {
    viewStore.setState({ xpShown: shown });
  }, [shown]);
  useEffect(() => () => viewStore.setState({ xpShown: false }), []);
  if (!progression) return null;
  return <XpHudView progression={progression} gain={gain} shown={shown} touch={touch} />;
}

export interface XpHudViewProps {
  progression: ProgressionState;
  /** The newest award, if any. */
  gain: XpGainView | null;
  /** Whether the bar (and the award note) shows, or has faded out. */
  shown: boolean;
  /**
   * The touch controls are up (#254): the bar moves to the top left, so the bottom of the screen
   * is the stick's and the buttons' alone.
   */
  touch?: boolean;
}

/** The XP HUD from its inputs (the store-free part, for tests and captures). */
export function XpHudView({ progression, gain: award, shown, touch = false }: XpHudViewProps) {
  const fill = levelProgress(progression);
  // Never "+0 XP" (#296 round 12, H).
  const gain = award && award.gained > 0 ? award : null;
  return (
    <>
      <div
        className={`hud-legible carved ${styles.xp}`}
        data-testid="xp-bar"
        data-level={progression.level}
        data-shown={shown ? 'true' : 'false'}
        // The guide card steps down under it while it shows (#397: in multiplayer upright the XP
        // card sits under the button row, where the guide card went).
        data-guide-clear={shown ? '' : undefined}
        data-touch={touch ? 'true' : 'false'}
        aria-label={`Level ${progression.level}, ${xpDetail(progression)}`}
        title={xpDetail(progression)}
        role="group"
      >
        <div className={styles.row} data-testid="xp-row">
          <span className={styles.level} data-testid="xp-level">
            Level {progression.level}
          </span>
          <span className={styles.amount} data-testid="xp-amount">
            {xpLine(progression)}
          </span>
        </div>
        <div className={styles.trackRow}>
          <div
            className={styles.track}
            role="progressbar"
            aria-label="Experience to next level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(fill * 100)}
          >
            <div className={styles.fill} style={{ transform: `scaleX(${fill})` }} />
          </div>
          {/* Touch (#296 round 4): the award sits inside the bar, after the fill, and fades
              with it. */}
          {touch && gain && shown && (
            <span className={styles.rowGain} data-testid="xp-gain" role="status" key={gain.seq}>
              {gainLabel(gain)}
            </span>
          )}
        </div>
        {!touch && gain && shown && <GainNote key={gain.seq} gain={gain} />}
        <CarvedEdge seed={5} />
      </div>
      {gain && gain.levelsGained > 0 && <LevelUp key={gain.seq} gain={gain} />}
    </>
  );
}

function GainNote({ gain }: { gain: XpGainView }) {
  const note = gainNote(gain);
  return (
    <div className={styles.gain} data-testid="xp-gain" role="status">
      <span className={styles.gainAmount}>{gainLabel(gain)}</span>
      {note && (
        <span className={styles.gainNote} data-bonus={gain.multiplier > 1 ? 'true' : 'false'}>
          {note}
        </span>
      )}
    </div>
  );
}

function LevelUp({ gain }: { gain: XpGainView }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDone(true), LEVEL_UP_MS);
    return () => clearTimeout(t);
  }, []);
  const perks = useMemo(
    () => perkLines(gameContent(), gain.level, gain.levelsGained),
    [gain.level, gain.levelsGained],
  );
  if (done) return null;
  return (
    <div className={styles.levelUp} data-testid="level-up" role="status" aria-live="polite">
      <div className={styles.eyebrow}>Level up</div>
      <div className={styles.levelTitle}>Level {gain.level}</div>
      {perks.length > 0 && (
        <ul className={styles.perks}>
          {perks.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Whether the bar is showing: for `XP_QUIET_MS` from the spawn (the HUD mounting) and after each
 * change (`seq`), then not at all.
 */
/** Whether the bar shows at `now`, woken (spawned or changed) at `wokeAt`. */
export function xpAwake(now: number, wokeAt: number): boolean {
  return now - wokeAt < XP_QUIET_MS;
}

function useAwake(seq: number): boolean {
  const [wokeAt, setWokeAt] = useState(() => Date.now());
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    setWokeAt(Date.now());
  }, [seq]);
  useEffect(() => {
    setAwake(true);
    const t = setTimeout(() => setAwake(false), XP_QUIET_MS);
    return () => clearTimeout(t);
  }, [wokeAt]);
  return awake;
}
