/**
 * Health, stamina and where a hit came from (#337), in the panel style of #300. Everything shown
 * comes from the authority (see `vitals-model.ts`); this only draws it. #91 adds the party, Dread,
 * the Mark and Pack Bond around it.
 */
import { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../../../audio/audio-system';
import { playHeartbeat } from '../../../audio/heartbeat';
import { playerOnScreen } from '../../../camera/player-screen';
import { useGameState, type ClientGameState } from '../../../state/game-store';
import { useThreat } from '../../touch/touch-context';
import { hudCards } from '../../aim/hud-cards';
import { CarvedEdge } from '../../carved/CarvedEdge';
import { CarvedIcon } from '../../icons/CarvedIcon';
import { TAG_CHISEL } from '../../carved/carved-edge';
import styles from './VitalsHud.module.css';
import {
  FADE_AFTER_MS,
  HIT_MS,
  hitSlashPath,
  hitBearing,
  hitRingPath,
  hitSide,
  LOST_MS,
  ringAbove,
  ringBelow,
  vitalsView,
  type VitalsView,
} from './vitals-model';

/** Seconds between heartbeats while health is low. */
const HEARTBEAT_EVERY_MS = 1300;

const selectHealth = (s: ClientGameState) =>
  s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.combat?.health;
const selectHealthMax = (s: ClientGameState) =>
  s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.combat?.healthMax;
const selectStamina = (s: ClientGameState) =>
  s.localEntityId === null ? null : (s.entities[s.localEntityId]?.player?.stamina ?? null);
const selectStaminaMax = (s: ClientGameState) => s.stats?.STAMINA_MAX ?? null;

/** `performance.now()`, refreshed every `everyMs` while `active`. */
function useNow(active: boolean, everyMs = 200): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!active) return;
    setNow(performance.now());
    const id = setInterval(() => setNow(performance.now()), everyMs);
    return () => clearInterval(id);
  }, [active, everyMs]);
  return now;
}

/** The local player's vitals, or null before they have a body. */
export function useVitals(): VitalsView | null {
  const health = useGameState(selectHealth);
  const healthMax = useGameState(selectHealthMax);
  const stamina = useGameState(selectStamina);
  const staminaMax = useGameState(selectStaminaMax);
  const exhausted = useGameState((s) => s.exhausted);
  const lastHit = useGameState((s) => s.lastHit);
  const inFight = useThreat();
  // Tick while something times out: the amount lost, the hit mark, the fade after a hit.
  const [recent, setRecent] = useState(false);
  useEffect(() => {
    if (!lastHit) return;
    setRecent(true);
    const t = setTimeout(() => setRecent(false), FADE_AFTER_MS + 100);
    return () => clearTimeout(t);
  }, [lastHit]);
  const now = useNow(recent);
  if (health === undefined || healthMax === undefined) return null;
  return vitalsView({
    health,
    healthMax,
    stamina,
    staminaMax,
    exhausted,
    inFight,
    lastHit,
    now: recent ? Math.max(now, lastHit?.at ?? 0) : Infinity,
  });
}

/**
 * A heart drawn by hand: a stitched patch, not a phone icon. Low health opens a crack; at 0 it is
 * broken (#296 round 10 review: whole at 0 read as healed), split from notch to point.
 */
function HeartMark({ low, broken }: { low: boolean; broken: boolean }) {
  return (
    <svg
      className={styles.heart}
      viewBox="0 0 24 24"
      aria-hidden="true"
      data-low={low}
      data-broken={broken}
      data-testid="health-heart"
    >
      <path
        className={styles.heartBody}
        d="M12 20.2c-.6-.5-7.6-5.3-8.3-10.1C3.2 6.6 5.6 4 8.3 4.3c1.7.2 2.9 1.4 3.6 2.7.8-1.4 2-2.6 3.8-2.7 2.8-.2 5 2.5 4.4 5.9-.8 4.6-7.4 9.4-8.1 10z"
      />
      {/* The stitches across it, and the crack low health opens. */}
      <path
        className={styles.heartStitch}
        d="M7.2 9.4l1.6 1.2M10.6 12.6l1.5 1.1M14.4 9.6l1.7-1.1"
      />
      {low && !broken && <path className={styles.heartCrack} d="M12 7.4l-1.3 3 2.1 1.6-1.6 3.4" />}
      {broken && (
        <>
          {/* The split, in the card's colour, cut right through; then its edges. */}
          <path className={styles.heartSplit} d="M12 6.2l-1.5 3.9 2.3 1.8-1.9 3.9 1.1 4.6" />
          <path className={styles.heartCrack} d="M12 6.2l-1.5 3.9 2.3 1.8-1.9 3.9 1.1 4.6" />
        </>
      )}
    </svg>
  );
}

/** Stamina's mark: a gust, cut like every glyph (#296 round 7: no stock parts). */
function StaminaMark() {
  return (
    <span className={styles.staminaMark} aria-hidden="true" data-testid="stamina-mark">
      <CarvedIcon name="stamina" size={20} />
    </span>
  );
}

export function VitalsHud({ view, touch }: { view: VitalsView; touch: boolean }) {
  const lastHit = useGameState((s) => s.lastHit);
  // The heartbeat: while low, a beat now and then, quiet, on the UI bus.
  useEffect(() => {
    if (!view.low) return;
    playHeartbeat(audioEngine());
    const id = setInterval(() => playHeartbeat(audioEngine()), HEARTBEAT_EVERY_MS);
    return () => clearInterval(id);
  }, [view.low]);
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
  // #296 round 12: the stamina row folds away (the card shrinks with it) rather than vanish, so
  // its last look is kept while it folds.
  const lastStamina = useRef(view.stamina);
  if (view.stamina) lastStamina.current = view.stamina;
  const stamina = view.stamina ?? lastStamina.current;
  return (
    <section
      className={`hud-legible carved ${styles.vitals}`}
      data-testid="vitals"
      data-keep-clear
      data-shown={view.shown ? 'true' : 'false'}
      data-low={view.low ? 'true' : 'false'}
      data-touch={touch ? 'true' : 'false'}
      data-lost={view.lost ? 'true' : 'false'}
      aria-label="Vitals"
    >
      <div className={styles.healthRow}>
        <HeartMark low={view.low} broken={view.health <= 0} />
        <div className={styles.trackBox}>
          <div
            className={styles.healthTrack}
            role="meter"
            aria-label="Health"
            aria-valuemin={0}
            aria-valuemax={view.healthMax}
            aria-valuenow={view.health}
            data-testid="health-bar"
          >
            <div className={styles.healthFill} style={{ width: pct(view.fraction) }} />
            {view.lost && (
              <div
                key={lastHit?.seq}
                className={styles.lostChip}
                data-testid="health-lost-chip"
                style={{
                  left: pct(view.lost.to),
                  width: pct(view.lost.from - view.lost.to),
                  animationDuration: `${LOST_MS}ms`,
                }}
              />
            )}
          </div>
        </div>
        {/* #296 round 12 review: the number always shows, never swapped or faded, and what the
            hit took ("−N") stands beside it while it shows, never over the bar. The end column
            widens for it (both rows, so the bars stay one length) and narrows back after. */}
        <span className={styles.healthEnd}>
          {view.lost && (
            <span
              key={lastHit?.seq}
              className={`carved ${styles.lostValue}`}
              data-testid="health-lost"
              style={{ animationDuration: `${LOST_MS}ms` }}
            >
              −{view.lost.amount}
              <CarvedEdge seed={8 + ((lastHit?.seq ?? 0) % 5)} chisel={TAG_CHISEL} />
            </span>
          )}
          <span className={styles.healthValue} data-testid="health-value">
            {view.health}
          </span>
        </span>
      </div>
      <div className={styles.staminaFold} data-open={view.stamina ? 'true' : 'false'}>
        <div className={styles.staminaClip}>
          {stamina && (
            <div
              className={styles.staminaRow}
              data-testid="stamina"
              data-open={view.stamina ? 'true' : 'false'}
              data-tired={stamina.tired ? 'true' : 'false'}
            >
              <StaminaMark />
              <div
                className={styles.staminaTrack}
                role="meter"
                aria-label="Stamina"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(stamina.fraction * 100)}
              >
                <div className={styles.staminaFill} style={{ width: pct(stamina.fraction) }} />
              </div>
              {/* #296 round 7: inside the card, on the stamina row, where health's number stands
              above it. Plain text, never over the bar. Round 10: one word, so it fits the
              narrower end column and the two bars stay one length. */}
              {stamina.tired ? (
                <span
                  className={styles.tired}
                  data-testid="too-tired"
                  role="status"
                  aria-label="Too tired"
                >
                  Tired
                </span>
              ) : (
                <span className={styles.end} aria-hidden="true" />
              )}
            </div>
          )}
        </div>
      </div>
      <CarvedEdge seed={1} />
    </section>
  );
}

/**
 * Low health at the edges of the screen (#337): a dim red rim that breathes slowly (held still
 * with reduced motion). The middle stays clear, so it never hides an enemy.
 */
export function LowHealthEdge({ low }: { low: boolean }) {
  if (!low) return null;
  return <div className={styles.lowEdge} data-testid="low-health-edge" aria-hidden="true" />;
}

/** The aim point's height on screen, px (`--crosshair-y`, a percentage of the screen). */
function crosshairY(): number {
  const v = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--crosshair-y'),
  );
  return (Number.isFinite(v) ? v / 100 : 0.5) * window.innerHeight;
}

/** The safe area's bottom inset, px (read when a hit lands, which is rare). */
function safeBottom(): number {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;bottom:0;height:0;padding-bottom:env(safe-area-inset-bottom);visibility:hidden';
  document.body.appendChild(probe);
  const inset = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
  probe.remove();
  return inset;
}

/** Room kept under the ring's lowest point for the arrowhead and the screen's edge, px. */
const RING_FLOOR_GAP = 22;

/**
 * Where the newest hit came from (#337): an arc on a ring round the aim point, toward the attacker
 * as the camera turns, behind included. The ring's lower half bends round the player, never across
 * them (`ringBelow`). Gone after `HIT_MS`.
 */
export function HitMark() {
  const hit = useGameState((s) => s.lastHit);
  const me = useGameState((s) =>
    s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform,
  );
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!hit?.source) return;
    setLive(true);
    const t = setTimeout(() => setLive(false), HIT_MS);
    return () => clearTimeout(t);
  }, [hit]);
  if (!live || !hit?.source || !me) return null;
  const deg = hitBearing(me, hit.source);
  const cy = crosshairY();
  const player = playerOnScreen();
  const below = ringBelow(cy, player, window.innerHeight - safeBottom() - RING_FLOOR_GAP);
  const cx = window.innerWidth / 2;
  // #397 review: clear of the cards at the top, as of the player below.
  const cards = hudCards();
  const above = ringAbove(cx, cy, cards);
  const slash = hitSlashPath(deg, cx, cy, below, player, above, cards, {
    width: window.innerWidth,
    height: window.innerHeight,
  });
  // The slash may have turned round the ring, clear of the player and the cards: the arc follows.
  const ring = hitRingPath(deg, cx, cy, below, player, above, cards);
  return (
    <div
      key={hit.seq}
      className={styles.hitMark}
      data-testid="hit-mark"
      data-side={hitSide(deg)}
      data-angle={Math.round(deg)}
      data-centre={`${Math.round(cx)},${Math.round(cy)}`}
      data-above={Math.round(above)}
      data-blocked={hit.blocked ? 'true' : 'false'}
      style={{ animationDuration: `${HIT_MS}ms` }}
      aria-hidden="true"
    >
      <svg>
        <path className={styles.hitRing} d={ring} data-testid="hit-ring" />
        <path className={styles.hitSlash} d={slash} data-testid="hit-slash" />
      </svg>
    </div>
  );
}
