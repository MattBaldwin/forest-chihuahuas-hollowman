import { useEffect, useRef } from 'react';
import { onFoeMark, setFoeMarkShown } from '../../state/foe-mark';
import { foeMarkDrop } from '../aim/aim-clear';
import { hudCards } from '../aim/hud-cards';
import styles from './GameHud.module.css';

/**
 * The target look on the foe a swing would land on (#296 round 12 review): an ember diamond on
 * that enemy, moved each frame by the game scene's point (`state/foe-mark`) without a render.
 * Hidden when no blow would land. Under a HUD card it drops below the card onto the foe's head,
 * or, too far below its point to be on the foe, is not drawn (#393). Dimmed while its foe is
 * hidden behind something (#397 blind review: the diamond on a lantern's roof).
 */
export function FoeMark({ armed }: { armed: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = onFoeMark((p) => {
      const el = ref.current;
      if (!el) return;
      // At the picture's edge (#484) it is an arrow out to them, in a place clear of the cards.
      const drop = p === null ? null : p.edge ? 0 : foeMarkDrop(diamondAt(p.x, p.y), hudCards());
      el.dataset.edge = p?.edge ? (p.edge > 0 ? 'right' : 'left') : 'none';
      el.dataset.shown = drop !== null ? 'true' : 'false';
      // The Attack button's gold reads this (#397 (c)): one condition for both.
      setFoeMarkShown(drop !== null && !p?.astray);
      el.dataset.covered = p?.covered ? 'true' : 'false';
      if (p) el.style.translate = `${p.x.toFixed(1)}px ${(p.y + (drop ?? 0)).toFixed(1)}px`;
    });
    return () => {
      off();
      setFoeMarkShown(false);
    };
  }, []);
  return (
    <div
      ref={ref}
      data-testid="foe-mark"
      className={styles.foeMark}
      data-armed={armed ? 'true' : 'false'}
      data-shown="false"
      data-covered="false"
      data-edge="none"
      aria-hidden="true"
    />
  );
}

/** The diamond's drawn half-width, px: 14 px turned 45° and scaled 1.3 (`.foeMark`). */
export const DIAMOND_HALF = Math.ceil(7 * Math.SQRT2 * 1.3);

const diamondAt = (x: number, y: number) => ({
  left: x - DIAMOND_HALF,
  top: y - DIAMOND_HALF,
  right: x + DIAMOND_HALF,
  bottom: y + DIAMOND_HALF,
});
