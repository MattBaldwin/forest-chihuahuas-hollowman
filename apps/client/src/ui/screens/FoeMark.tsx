import { useEffect, useRef } from 'react';
import { onFoeMark } from '../../state/foe-mark';
import styles from './GameHud.module.css';

/**
 * The target look on the foe a swing would land on (#296 round 12 review): an ember diamond on
 * that enemy, moved each frame by the game scene's point (`state/foe-mark`) without a render.
 * Hidden when no blow would land.
 */
export function FoeMark({ armed }: { armed: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      onFoeMark((p) => {
        const el = ref.current;
        if (!el) return;
        el.dataset.shown = p ? 'true' : 'false';
        if (p) el.style.translate = `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px`;
      }),
    [],
  );
  return (
    <div
      ref={ref}
      data-testid="foe-mark"
      className={styles.foeMark}
      data-armed={armed ? 'true' : 'false'}
      data-shown="false"
      aria-hidden="true"
    />
  );
}
