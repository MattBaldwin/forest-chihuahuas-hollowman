import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SERVER_TICK_HZ } from '@fch/protocol';
import { onGameEvents } from '../../../state/game-store';
import styles from './WakeFade.module.css';

/** The picture closes over the last of the count (s): the body is about to be somewhere else. */
export const CLOSES = 0.3;
/** It stays closed this long after waking, while the camera comes to rest, and then opens (s). */
export const SHUT = 0.5;
export const OPENS = 0.35;
/** If nobody wakes after all (the connection went, say), it opens again by itself after this long (s). */
export const GIVES_UP = 2;

/** How dark it is, `t` seconds after the count ran low or after waking (0 to 1). */
export function wakeDark(t: number, woke: boolean): number {
  const opens = 1 - (t - (woke ? SHUT : GIVES_UP)) / OPENS;
  return Math.min(1, Math.max(0, woke ? opens : Math.min(t / CLOSES, opens)));
}

/**
 * Waking at camp is a cut (#326): body, camera and place change from one picture to the next. This
 * closes over it, for the picture only: nothing it covers waits for it, and it always opens again.
 * (Its place among what is around it may change at the very moment of waking, so whoever draws it
 * gives it a key: made anew then, it would not know that the player woke, and open at once.)
 * By the clock and the frames the scene itself goes by, so a slow phone never shows the cut either.
 */
export function WakeFade({
  localEntityId,
  ticksLeft,
}: {
  localEntityId: number | null;
  /** Until the player wakes at camp; undefined while they are up. */
  ticksLeft: number | undefined;
}) {
  // (Counted, so a second waking plays it again.)
  const [woke, setWoke] = useState(0);
  const black = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      onGameEvents((events) => {
        for (const e of events)
          if (e.type === 'PLAYER_RESPAWNED' && e.entityId === localEntityId) setWoke((n) => n + 1);
      }),
    [localEntityId],
  );
  const closing = ticksLeft !== undefined && ticksLeft <= CLOSES * SERVER_TICK_HZ;
  const shows = woke > 0 || closing;
  useLayoutEffect(() => {
    if (!shows) return;
    const from = performance.now();
    let frame = 0;
    const draw = () => {
      const t = (performance.now() - from) / 1000;
      if (black.current) black.current.style.opacity = String(wakeDark(t, woke > 0));
      if (woke > 0 && t >= SHUT + OPENS) setWoke(0);
      else frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [shows, woke]);

  if (!shows) return null;
  return <div ref={black} className={styles.black} data-testid="wake-fade" aria-hidden="true" />;
}
