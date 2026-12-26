import { useEffect, useRef, useState } from 'react';
import type { DownedState } from '@fch/protocol';
import { gameStore, onGameEvents, useGameState } from '../../../state/game-store';
import { secondsLeft } from '../../../scenes/downed/status-markers';
import { downedText, respawnText, type DownedText } from './downed-text';
import styles from './DownedOverlay.module.css';
import { useFitBetween } from './fit-between';

/**
 * The card after waking at camp stays up until the player walks this far from where they woke
 * (they have read it and are on their way), or for `WOKE_MS` at most.
 */
const WOKE_WALK_M = 2;
const WOKE_MS = 20_000;

/**
 * The downed screen (#42). While the local player is down: the stakes and the seconds they have
 * left. Everyone down: that morning comes at camp. After waking at camp: where their gear is. It
 * draws what the authority says; it decides nothing.
 */
export function DownedOverlay() {
  const down = useGameState((s) =>
    s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.player?.downed,
  );
  const tick = useGameState((s) => s.tick);
  const everyoneDown = useGameState((s) => {
    if (s.mode !== 'MULTIPLAYER') return false;
    const players = Object.values(s.entities).filter((e) => e.player?.connected);
    return players.length > 0 && players.every((e) => e.player?.downed);
  });
  const localEntityId = useGameState((s) => s.localEntityId);
  const [woke, setWoke] = useState<(DownedText & { x: number; z: number }) | null>(null);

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
    const timer = setTimeout(() => setWoke(null), WOKE_MS);
    // From where they woke (the event's), not the store's: its snapshot may still be the old one.
    const stop = gameStore.subscribe((s) => {
      const at = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
      if (at && Math.hypot(at.x - woke.x, at.z - woke.z) > WOKE_WALK_M) setWoke(null);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [woke]);
  useEffect(() => {
    if (down) setWoke(null);
  }, [down]);

  if (down) return <DownedCard down={down} everyoneDown={everyoneDown} tick={tick} />;
  if (woke) return <WokeCard text={woke} />;
  return null;
}

/** The card after waking at camp: where their gear is. */
function WokeCard({ text }: { text: DownedText }) {
  const card = useRef<HTMLDivElement>(null);
  useFitBetween(card);
  return (
    <div
      ref={card}
      className={styles.card}
      data-tone="camp"
      data-testid="woke-at-camp"
      role="status"
    >
      <h2 className={styles.title}>{text.title}</h2>
      <p className={styles.stakes}>{text.stakes}</p>
    </div>
  );
}

/** The card while down: the stakes and the seconds left (or that everyone is down). */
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
  useFitBetween(card);
  return (
    <>
      <div className={styles.vignette} />
      <div
        ref={card}
        className={styles.card}
        data-testid="downed-screen"
        data-keep-clear
        role="status"
        aria-live="polite"
      >
        <div className={styles.head}>
          <h2 className={styles.title}>{text.title}</h2>
          {!everyoneDown && (
            <span className={styles.count} data-testid="downed-countdown">
              {seconds}
              <span className={styles.unit}>s</span>
            </span>
          )}
        </div>
        <p className={styles.stakes}>{text.stakes}</p>
        {text.hint && <p className={styles.hint}>{text.hint}</p>}
      </div>
    </>
  );
}
