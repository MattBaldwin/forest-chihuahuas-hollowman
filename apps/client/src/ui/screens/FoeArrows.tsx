import { useEffect, useRef } from 'react';
import { onFoeArrow } from '../../state/foe-mark';
import styles from './GameHud.module.css';

/**
 * Arrows at the picture's edge out to enemies the player knows of or who come for them (#484,
 * `FoesBehind`): the target's own arrow (`FoeMark`), for those no blow is meant for. Moved by the game
 * scene without a render. One that goes fades where it stood.
 */
export function FoeArrows() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      onFoeArrow((place, p) => {
        const el = ref.current?.children[place] as HTMLElement | undefined;
        if (!el) return;
        el.dataset.shown = p ? 'true' : 'false';
        if (!p) return;
        el.dataset.edge = (p.edge ?? 1) > 0 ? 'right' : 'left';
        el.style.translate = `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px`;
      }),
    [],
  );
  const arrow = (
    <div
      data-testid="foe-arrow"
      className={`${styles.foeMark} ${styles.foeArrow}`}
      data-armed="false"
      data-shown="false"
      data-edge="right"
    />
  );
  return (
    <div ref={ref} aria-hidden="true">
      {arrow}
      {arrow}
    </div>
  );
}
