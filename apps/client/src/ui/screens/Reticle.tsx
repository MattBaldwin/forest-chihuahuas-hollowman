import { useEffect, useRef } from 'react';
import { foeMark } from '../../state/foe-mark';
import { foeHidesRing, reticleDrawn } from '../aim/aim-clear';
import { hudCards, markerParts } from '../aim/hud-cards';
import styles from './GameHud.module.css';

/**
 * The aim dot or ring at the crosshair. Not drawn where it would lie on a HUD card or a world
 * marker, nor while the diamond marks a foe (#393 review), nor with a weapon in hand while any foe is
 * marked (#397 review, `foeHidesRing`): checked each frame, without a React render, since the
 * crosshair's height moves with the camera.
 */
export function Reticle({
  aiming,
  touch,
  armed,
  target,
}: {
  aiming: boolean;
  touch: boolean;
  armed: boolean;
  target: 'use' | 'none';
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Read each frame by the check below, which runs outside React.
  const armedNow = useRef(armed);
  armedNow.current = armed;
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = requestAnimationFrame(check);
      const el = ref.current;
      if (!el) return;
      const marked = document.querySelector<HTMLElement>('[data-testid="foe-mark"]');
      const foeMarked = foeHidesRing(
        foeMark() !== null,
        marked?.dataset.shown === 'true',
        armedNow.current,
      );
      const r = el.getBoundingClientRect();
      const clear = reticleDrawn(
        { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
        hudCards(),
        foeMarked,
        markerParts(),
      );
      const value = clear ? 'false' : 'true';
      if (el.dataset.covered !== value) el.dataset.covered = value;
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div
      ref={ref}
      data-testid="reticle"
      className={styles.reticle}
      data-aiming={aiming ? 'true' : 'false'}
      data-touch={touch ? 'true' : 'false'}
      data-armed={armed ? 'true' : 'false'}
      data-target={target}
      data-covered="false"
      aria-hidden="true"
    />
  );
}
