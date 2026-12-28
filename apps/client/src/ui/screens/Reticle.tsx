import { useEffect, useRef } from 'react';
import { foeMark } from '../../state/foe-mark';
import { reticleDrawn } from '../aim/aim-clear';
import { hudCards, markerParts } from '../aim/hud-cards';
import styles from './GameHud.module.css';

/**
 * The aim dot or ring at the crosshair. Not drawn where it would lie on a HUD card or a world
 * marker, nor while the diamond marks a foe (#393 review): checked each frame, without a React render, since the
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
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = requestAnimationFrame(check);
      const el = ref.current;
      if (!el) return;
      const marked = document.querySelector<HTMLElement>('[data-testid="foe-mark"]');
      const foeMarked = foeMark() !== null && marked?.dataset.shown === 'true';
      const r = el.getBoundingClientRect();
      const clear = reticleDrawn(
        { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
        [...hudCards(), ...markerParts()],
        foeMarked,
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
