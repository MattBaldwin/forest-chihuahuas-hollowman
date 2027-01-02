import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DownedState } from '@fch/protocol';
import { glyphSvg } from '../../../comms/ping-glyphs';
import { CarvedEdge } from '../../carved/CarvedEdge';
import { TAG_CHISEL } from '../../carved/carved-edge';
import { gameStore, onGameEvents, useGameState } from '../../../state/game-store';
import { clockText, secondsLeft } from '../../../scenes/downed/status-markers';
import {
  downedRows,
  downedTeammates,
  selectDownedEntities,
  selectDownedTick,
  URGENT_SECONDS,
  type DownedRow,
} from './downed-rows';
import { downedText, respawnText, type DownedText } from './downed-text';
import styles from './DownedOverlay.module.css';
import { useFitBetween, useLowClear } from './fit-between';
import { setWokeShown, useSideways, wokeGoes } from './woke-shown';
import { WakeFade } from './WakeFade';
import { useLying, useOffBody } from './use-off-body';

/**
 * The downed screen (#42). While the local player is down: the stakes and the seconds they have
 * left. Everyone down: that morning comes at camp. After waking at camp: where their gear is. It
 * draws what the authority says; it decides nothing.
 */
export function DownedOverlay() {
  const down = useGameState((s) =>
    s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.player?.downed,
  );
  // Only while someone is down: not a re-render per snapshot otherwise (#393, React #185).
  const tick = useGameState(selectDownedTick);
  const everyoneDown = useGameState((s) => {
    if (s.mode !== 'MULTIPLAYER') return false;
    const players = Object.values(s.entities).filter((e) => e.player?.connected);
    return players.length > 0 && players.every((e) => e.player?.downed);
  });
  const localEntityId = useGameState((s) => s.localEntityId);
  const [woke, setWoke] = useState<(DownedText & { x: number; z: number }) | null>(null);
  const sideways = useSideways();

  useEffect(
    () =>
      onGameEvents((events) => {
        for (const e of events) {
          if (e.type === 'PLAYER_RESPAWNED' && e.entityId === localEntityId) {
            setWoke({ ...respawnText(e.reason, e.packId !== null), x: e.x, z: e.z });
          }
        }
      }),
    [localEntityId],
  );
  useEffect(() => {
    if (!woke) return;
    const since = performance.now();
    let walked = 0;
    const check = () => {
      if (wokeGoes(walked, performance.now() - since, sideways)) setWoke(null);
    };
    // Checked once a second as well: walked far enough before its least time, it goes after it.
    const timer = setInterval(check, 1000);
    // From where they woke (the event's), not the store's: its snapshot may still be the old one.
    const stop = gameStore.subscribe((s) => {
      const at = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
      if (!at) return;
      walked = Math.max(walked, Math.hypot(at.x - woke.x, at.z - woke.z));
      check();
    });
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [woke, sideways]);
  useEffect(() => {
    if (down) setWoke(null);
  }, [down]);
  // The guide line steps aside while the card shows (#393).
  useEffect(() => {
    setWokeShown(woke !== null);
    return () => setWokeShown(false);
  }, [woke]);

  const entities = useGameState(selectDownedEntities);
  const rows = useMemo(
    () => downedRows(entities, localEntityId, tick),
    [entities, localEntityId, tick],
  );
  const teammatesDown = useMemo(
    () => downedTeammates(entities, localEntityId),
    [entities, localEntityId],
  );

  // #397 review: while down, the card goes low in the picture (`LowCard`), off the fight; the
  // teammates' rows stay at the top. The card after waking stays at the top, under them.
  // Upright under the top rows; sideways low between the stick and the buttons (#397: across the
  // top it cost a quarter of the markers' labels).
  const card = !down && woke ? <WokeCard text={woke} /> : null;
  const fade = (
    <WakeFade
      key="wake-fade"
      localEntityId={localEntityId}
      ticksLeft={down && !everyoneDown ? down.bleedOutEndsTick - tick : undefined}
    />
  );
  const wokeLow = card !== null && sideways;
  if (!down && !card && rows.length === 0) return fade;
  return (
    <>
      {down && <div className={styles.vignette} />}
      {fade}
      {down && (
        <LowCard>
          <DownedCard down={down} everyoneDown={everyoneDown} tick={tick} />
        </LowCard>
      )}
      {wokeLow && <LowCard>{card}</LowCard>}
      <TopStack tight={!!down && rows.length > 0}>
        {rows.length > 0 &&
          (down ? (
            // #296 round 12, G: while the player is down themselves, the most urgent teammate
            // only, and how many more, so the stack keeps clear of the middle of the screen.
            <TeammateRows rows={rows.slice(0, 1)} more={teammatesDown - 1} />
          ) : (
            <TeammateRows rows={rows} />
          ))}
        {!wokeLow && card}
      </TopStack>
    </>
  );
}

/**
 * The top of the screen while anyone is down (#296 round 10): a row for each downed teammate,
 * then the local player's own card. One column under the top bar (upright), or between the
 * health and clock cards (sideways), kept clear of the cards beside it.
 */
function TopStack({ children, tight }: { children: ReactNode; tight: boolean }) {
  const stack = useRef<HTMLDivElement>(null);
  useFitBetween(stack);
  return (
    <div
      ref={stack}
      className={styles.stack}
      data-testid="downed-stack"
      data-tight={tight ? 'true' : 'false'}
    >
      {children}
    </div>
  );
}

/**
 * "You're down", low in the picture (#397 review: at the top it covered the fight; the action
 * buttons are gone by the time it shows). Upright above the stick, sideways between the stick and
 * Light, kept clear of both (`useLowClear`).
 */
function LowCard({ children }: { children: ReactNode }) {
  const low = useRef<HTMLDivElement>(null);
  useLowClear(low);
  return (
    <div ref={low} className={styles.low} data-testid="downed-low">
      {children}
    </div>
  );
}

/**
 * One fixed row per downed teammate (#296 round 10): the fallen figure in a ring that empties as
 * their marker's does, their name, the time they have left and how far they are. The marker on
 * their body has no words; these are its words, always in the same place.
 */
export function TeammateRows({
  rows,
  more = 0,
}: {
  rows: readonly DownedRow[];
  /** Teammates down who have no row here (shown as "+N" on the last row). */
  more?: number;
}) {
  return (
    <ul
      className={styles.rows}
      data-testid="downed-rows"
      data-many={rows.length > 1 ? 'true' : 'false'}
      aria-label="Teammates down"
    >
      {rows.map((r, i) => (
        <li
          key={r.entityId}
          className={`hud-legible carved ${styles.row}`}
          data-testid="downed-row"
          // The down and wake cards, moved off the body, keep off it too (#397 follow-up).
          data-guide-clear
          data-low={r.seconds < URGENT_SECONDS ? 'true' : 'false'}
          data-urgent={r.seconds < URGENT_SECONDS ? 'true' : 'false'}
        >
          <span className={styles.rowMark} aria-hidden="true">
            <svg viewBox="0 0 44 44" className={styles.rowRing}>
              <circle cx="22" cy="22" r="19" className={styles.rowTrack} />
              <circle
                cx="22"
                cy="22"
                r="19"
                className={styles.rowArc}
                pathLength={100}
                strokeDasharray="100"
                strokeDashoffset={(100 * (1 - r.left)).toFixed(1)}
              />
            </svg>
            <span
              className={styles.rowGlyph}
              // Our own fixed SVG, no outside text.
              dangerouslySetInnerHTML={{ __html: glyphSvg('DOWNED', 16) }}
            />
          </span>
          <span className={styles.rowName}>{r.name}</span>
          <span className={styles.rowTime} data-testid="downed-row-time">
            {clockText(r.seconds)}
          </span>
          {r.metres !== null && <span className={styles.rowDistance}>{r.metres} m</span>}
          {more > 0 && i === rows.length - 1 && (
            <span
              className={styles.rowMore}
              data-testid="downed-row-more"
              aria-label={`${more} more down`}
            >
              +{more}
            </span>
          )}
          <CarvedEdge seed={20 + (r.entityId % 7)} chisel={TAG_CHISEL} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The card after waking at camp: where their gear is. It never covers the player getting up (#397
 * follow-up): `useOffBody`.
 */
function WokeCard({ text }: { text: DownedText }) {
  const card = useRef<HTMLDivElement>(null);
  useOffBody(card);
  return (
    <div
      ref={card}
      className={`carved ${styles.card}`}
      data-tone="camp"
      data-testid="woke-at-camp"
      data-keep-clear
      role="status"
    >
      <h2 className={styles.title}>{text.title}</h2>
      <p className={styles.stakes}>{text.stakes}</p>
      <p className={styles.short}>{text.short}</p>
      <CarvedEdge seed={6} />
    </div>
  );
}

/**
 * The card while down: the stakes and the seconds left (or that everyone is down). #397
 * follow-up (the supervisor's fall films): it eases in only once the body lies on the ground
 * (`useLying`: before, it came up with the blow and hid the fall), and never over the body
 * (`useOffBody`). The red edge comes at once; the count runs from the moment they went down.
 */
export function DownedCard({
  down,
  everyoneDown,
  tick,
}: {
  down: DownedState;
  everyoneDown: boolean;
  tick: number;
}) {
  const text = downedText(down, everyoneDown);
  const seconds = secondsLeft(down.bleedOutEndsTick, tick);
  const card = useRef<HTMLDivElement>(null);
  useOffBody(card);
  const lying = useLying();
  return (
    <>
      <div
        ref={card}
        className={`carved ${styles.card} ${lying ? styles.arriving : styles.waiting}`}
        data-lying={lying ? 'true' : 'false'}
        data-testid="downed-screen"
        data-keep-clear
        role="status"
        aria-live="polite"
      >
        <div className={styles.head}>
          <h2 className={styles.title}>{text.title}</h2>
          {!everyoneDown && (
            <span className={styles.count} data-testid="downed-countdown">
              {clockText(seconds)}
            </span>
          )}
        </div>
        <p className={styles.stakes}>{text.stakes}</p>
        {text.hint && <p className={styles.hint}>{text.hint}</p>}
        <p className={styles.short}>{text.short}</p>
        <CarvedEdge seed={5} />
      </div>
    </>
  );
}
