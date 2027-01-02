import { describe, expect, it } from 'vitest';
import {
  TOUCH_LAYOUTS,
  placeButtons,
  stickHome,
  type Viewport,
} from '../src/input/touch/touch-layout';

/**
 * #296: no touch control sits on the iPhone's home indicator or touches a screen edge, and no two
 * buttons crowd. Every button clears every edge of the safe area by 12 pt or more (the idle
 * stick's ring, its bottom), and
 * buttons stay 8 pt apart, in both orientations and with the
 * left-handed mirror, with the iPhone's own insets (21 pt sideways, 34 pt upright) and with none
 * (a phone without a home indicator).
 */
const CLEARANCE = 12;
/** Between any two buttons' touch targets (the circles drawn: a touch lands on the element). */
const MIN_GAP = 8;

const VIEWPORTS: Record<'PORTRAIT' | 'LANDSCAPE', readonly Viewport[]> = {
  PORTRAIT: [
    { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } },
    { width: 375, height: 667, safe: { top: 20, right: 0, bottom: 0, left: 0 } },
    // Safari's shorter view with its toolbars showing.
    { width: 390, height: 664, safe: { top: 0, right: 0, bottom: 0, left: 0 } },
  ],
  LANDSCAPE: [
    { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
    { width: 667, height: 375, safe: { top: 0, right: 0, bottom: 0, left: 0 } },
  ],
};

describe('touch controls clear the home indicator and each other (#296)', () => {
  for (const orientation of ['PORTRAIT', 'LANDSCAPE'] as const) {
    const layout = TOUCH_LAYOUTS[orientation];
    for (const vp of VIEWPORTS[orientation]) {
      for (const mirror of [false, true]) {
        it(`${orientation} ${vp.width}×${vp.height}${mirror ? ' mirrored' : ''}`, () => {
          const floor = vp.height - vp.safe.bottom - CLEARANCE;
          for (const b of placeButtons(layout, vp, mirror)) {
            expect(b.y + b.size / 2, b.def.id).toBeLessThanOrEqual(floor);
            // Sideways, the top of the sweep ran into the right edge (#296 review).
            expect(b.x - b.size / 2, `${b.def.id} left`).toBeGreaterThanOrEqual(
              vp.safe.left + CLEARANCE,
            );
            expect(b.x + b.size / 2, `${b.def.id} right`).toBeLessThanOrEqual(
              vp.width - vp.safe.right - CLEARANCE,
            );
            expect(b.y - b.size / 2, `${b.def.id} top`).toBeGreaterThanOrEqual(
              vp.safe.top + CLEARANCE,
            );
          }
          const placed = placeButtons(layout, vp, mirror);
          for (let i = 0; i < placed.length; i++) {
            for (let j = i + 1; j < placed.length; j++) {
              const a = placed[i]!;
              const b = placed[j]!;
              const gap = Math.hypot(a.x - b.x, a.y - b.y) - (a.size + b.size) / 2;
              expect(gap, `${a.def.id} / ${b.def.id}`).toBeGreaterThanOrEqual(MIN_GAP);
            }
          }
          const home = stickHome(layout, vp, mirror);
          expect(home.y + layout.stickRadius, 'stick').toBeLessThanOrEqual(floor);
        });
      }
    }
  }
});
