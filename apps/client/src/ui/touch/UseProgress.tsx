import { useState } from 'react';
import type { ActiveChannel } from '../../state/interaction-store';
import styles from './TouchControls.module.css';

/**
 * A channel's progress round Use (#296 round 12 blind review): a revive, a search or a gather
 * runs from Use, and on a phone its name goes beside Use, not on a tag at the object, so the
 * tag's progress bar was never drawn and holding Use showed nothing filling. This ring fills round
 * the button over the channel's length, by CSS animation, started where the channel already is
 * (it may have begun a frame or two before this render).
 *
 * The start offset is read once, when the ring mounts: the animation then runs on its own clock.
 * Recomputing it on a later render counted the elapsed time twice (the running animation's own
 * time plus the new offset), and the ring filled about twice as fast as the channel.
 */
export function UseProgress({ channel, now }: { channel: ActiveChannel; now: number }) {
  return <Ring key={channel.startedAt} channel={channel} now={now} />;
}

function Ring({ channel, now }: { channel: ActiveChannel; now: number }) {
  const [elapsed] = useState(() =>
    Math.min(Math.max(0, now - channel.startedAt), channel.durationMs),
  );
  return (
    <svg
      className={styles.useProgress}
      viewBox="0 0 100 100"
      aria-hidden="true"
      data-testid="use-progress"
    >
      <circle cx="50" cy="50" r="46" className={styles.useProgressTrack} />
      <circle
        cx="50"
        cy="50"
        r="46"
        pathLength={100}
        className={styles.useProgressArc}
        style={{
          animationDuration: `${channel.durationMs}ms`,
          animationDelay: `-${elapsed.toFixed(0)}ms`,
        }}
      />
    </svg>
  );
}
