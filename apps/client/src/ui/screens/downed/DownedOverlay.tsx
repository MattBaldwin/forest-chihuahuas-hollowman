import { useEffect, useState } from 'react';
import type { DownedState } from '@fch/protocol';
import { onGameEvents, useGameState } from '../../../state/game-store';
import { secondsLeft } from '../../../scenes/downed/status-markers';
import { downedText, respawnText, type DownedText } from './downed-text';
import styles from './DownedOverlay.module.css';

/** How long the card after waking at camp stays up, ms. */
const WOKE_MS = 7000;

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
  const [woke, setWoke] = useState<DownedText | null>(null);

  useEffect(
    () =>
      onGameEvents((events) => {
        for (const e of events) {
          if (e.type === 'PLAYER_RESPAWNED' && e.entityId === localEntityId) {
            setWoke(respawnText(e.reason, e.packId !== null));
          }
        }
      }),
    [localEntityId],
  );
  useEffect(() => {
    if (!woke) return;
    const timer = setTimeout(() => setWoke(null), WOKE_MS);
    return () => clearTimeout(timer);
  }, [woke]);
  useEffect(() => {
    if (down) setWoke(null);
  }, [down]);

  if (down) return <DownedCard down={down} everyoneDown={everyoneDown} tick={tick} />;
  if (woke) {
    return (
      <div className={styles.card} data-tone="camp" data-testid="woke-at-camp" role="status">
        <h2 className={styles.title}>{woke.title}</h2>
        <p className={styles.stakes}>{woke.stakes}</p>
      </div>
    );
  }
  return null;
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
  return (
    <>
      <div className={styles.vignette} />
      <div className={styles.card} data-testid="downed-screen" role="status" aria-live="polite">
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
