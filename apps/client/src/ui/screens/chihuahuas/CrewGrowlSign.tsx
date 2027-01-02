import { useEffect, useRef } from 'react';
import { onGrowlSign, type GrowlSignFrame } from '../../../state/growl-sign';
import { hudCards } from '../../aim/hud-cards';
import {
  edgeMarkerBox,
  growlWords,
  placeSign,
  SectorHold,
  SIGN_SECONDS,
  WordsHold,
  type Box,
} from './growl-sign';
import styles from './ChihuahuaHud.module.css';

/** Whatever the sign keeps clear of besides the cards: controls, crew chips, Use's name, markers. */
const CONTROLS =
  '[data-touch-button][data-visible="true"], [data-testid="touch-stick"], ' +
  '[data-testid="party-list"], [data-testid="touch-use-name"], [data-testid="touch-revive-name"], ' +
  // The world's markers (disc, name, stem): the words sat on CAMP FIRE's name in a still.
  '[data-part="badge"], [data-part="label"], [data-part="stem"]';
/** An edge marker's disc: its arrow points out past the rim, so the box is grown to hold it. */
const EDGE_DISCS = '[data-edge="true"] [data-part="badge"]';
const CONTROLS_MS = 250;
/** How far in from the screen's edge the sign stays, px (past the notch's safe area). */
const EDGE = 12;
/** The sign fades over its last this many seconds. */
const FADE = 0.4;
/** The arrow fades over this many seconds once the owner sees the threat. */
const HAND_OVER = 0.4;

/**
 * A crew member's growl (#465): its words by the player's figure and, while the threat is off the
 * screen, an arrow round the figure pointing at it. Moved each picture from `state/growl-sign`
 * without a React render; the rules are in `growl-sign.ts`.
 */
export function CrewGrowlSign() {
  const root = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLDivElement>(null);
  const who = useRef<HTMLSpanElement>(null);
  const where = useRef<HTMLSpanElement>(null);
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const hold = new SectorHold();
    let controls: Box[] = [];
    let readAt = -Infinity;
    let size = { width: 0, height: 0, text: '' };
    let seen: { id: number; age: number } | null = null;
    const spot = new WordsHold();
    const draw = (f: GrowlSignFrame | null) => {
      const el = root.current;
      if (!el || !arrow.current || !words.current || !who.current || !where.current) return;
      el.dataset.shown = f ? 'true' : 'false';
      if (!f) {
        spot.clear();
        return;
      }
      const [first, second] = growlWords(f.name, hold.say(f.id, f.angle, f.heading));
      const text = `${first}\n${second}`;
      if (size.text !== text) {
        who.current.textContent = first;
        where.current.textContent = second;
        const r = words.current.getBoundingClientRect();
        size = { width: r.width, height: r.height, text };
      }
      const now = performance.now();
      if (now - readAt >= CONTROLS_MS) {
        readAt = now;
        controls = Array.from(document.querySelectorAll<HTMLElement>(CONTROLS), (c) =>
          c.getBoundingClientRect(),
        )
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }))
          .concat(
            Array.from(document.querySelectorAll<HTMLElement>(EDGE_DISCS), (c) =>
              c.getBoundingClientRect(),
            )
              .filter((r) => r.width > 0 && r.height > 0)
              .map((r) =>
                edgeMarkerBox({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }),
              ),
          );
      }
      const safe = {
        left: EDGE,
        top: EDGE,
        right: window.innerWidth - EDGE,
        bottom: window.innerHeight - EDGE,
      };
      // Once the threat is seen, the arrow fades over HAND_OVER s where it is, then is gone.
      if (!f.inView || seen?.id !== f.id) seen = f.inView ? { id: f.id, age: f.age } : null;
      const arrowLeft = seen ? 1 - (f.age - seen.age) / HAND_OVER : 1;
      const place = (keep?: number) =>
        placeSign(
          f.figure,
          arrowLeft > 0 && !f.edgeArrow ? f.angle : null,
          size,
          [...hudCards(now), ...controls],
          safe,
          keep,
        );
      const { layout, left } = spot.place(f.id, f.age, place);
      const fade = Math.min(1, (SIGN_SECONDS - f.age) / FADE, left);
      el.dataset.spot = String(layout.spot);
      el.style.setProperty('--growl-fade', fade.toFixed(3));
      el.dataset.sector = second;
      words.current.style.translate = `${layout.words.left.toFixed(1)}px ${layout.words.top.toFixed(1)}px`;
      arrow.current.dataset.shown = layout.arrow ? 'true' : 'false';
      if (layout.arrow) {
        arrow.current.dataset.angle = layout.arrow.angle.toFixed(4);
        arrow.current.style.translate = `${layout.arrow.x.toFixed(1)}px ${layout.arrow.y.toFixed(1)}px`;
        arrow.current.style.rotate = `${layout.arrow.angle.toFixed(4)}rad`;
        arrow.current.style.opacity = (Math.min(1, arrowLeft) * fade).toFixed(3);
      }
    };
    return onGrowlSign(draw);
  }, []);
  return (
    <div
      ref={root}
      className={styles.growlSign}
      data-testid="crew-growl-sign"
      data-shown="false"
      aria-live="polite"
    >
      <div ref={words} className={styles.growlWords} data-testid="crew-growl-words">
        <span ref={who} />
        <span ref={where} />
      </div>
      <div
        ref={arrow}
        className={styles.growlArrow}
        data-testid="crew-growl-arrow"
        data-shown="false"
        aria-hidden="true"
      >
        <svg viewBox="0 0 36 36" className={styles.growlArrowShape}>
          <polygon points="18,2 34,30 18,23 2,30" />
        </svg>
      </div>
    </div>
  );
}
