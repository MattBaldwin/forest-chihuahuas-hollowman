import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import {
  PROMPT_HEIGHT,
  defaultBottom,
  overlapWithTarget,
  placePrompt,
  projectBounds,
  promptBand,
  type PromptLayout,
  type ScreenRect,
} from '../src/camera/prompt-place';
import {
  orientationOf,
  placeButtons,
  TOUCH_LAYOUTS,
  type Viewport,
} from '../src/input/touch/touch-layout';

/** The three phone layouts the issue names (#296), with the crosshair where each draws it. */
const LANDSCAPE: PromptLayout = {
  width: 844,
  height: 390,
  crosshairY: 195,
  portrait: false,
  touch: true,
};
const SMALL_LANDSCAPE: PromptLayout = {
  width: 667,
  height: 375,
  crosshairY: 187.5,
  portrait: false,
  touch: true,
};
const PORTRAIT: PromptLayout = {
  width: 390,
  height: 844,
  crosshairY: 363,
  portrait: true,
  touch: true,
};
const DESKTOP: PromptLayout = {
  width: 1600,
  height: 900,
  crosshairY: 450,
  portrait: false,
  touch: false,
};

/** A target centred horizontally a little right, drawn between `top` and `bottom`. */
function target(l: PromptLayout, top: number, bottom: number, dx = 40, w = 90): ScreenRect {
  const cx = l.width / 2 + dx;
  return { left: cx - w / 2, right: cx + w / 2, top, bottom };
}

function expectClear(l: PromptLayout, t: ScreenRect) {
  const spot = placePrompt(t, l);
  expect(spot).not.toBeNull();
  const bottom = spot!.bottom;
  const top = bottom - PROMPT_HEIGHT;
  // Off the target…
  expect(overlapWithTarget(bottom, l, t)).toBe(0);
  // …off the crosshair…
  expect(bottom <= l.crosshairY - 20 || top >= l.crosshairY + 20).toBe(true);
  // …and inside the band between the HUD's corners and the touch controls.
  const band = promptBand(l);
  expect(top).toBeGreaterThanOrEqual(band.top);
  expect(bottom).toBeLessThanOrEqual(band.bottom);
  return spot!;
}

describe('placePrompt (#296)', () => {
  it('sits just above the target, following it', () => {
    // Desktop: a node well below the crosshair.
    const t = target(DESKTOP, 700, 780);
    const spot = expectClear(DESKTOP, t);
    expect(spot.kind).toBe('ABOVE_TARGET');
    expect(spot.bottom).toBe(690);
    expect(expectClear(DESKTOP, target(DESKTOP, 720, 800)).bottom).toBe(710);
  });

  it('anchors above the target, never over it, at 667×375, 844×390 and upright (#296 review)', () => {
    // The review: sideways, "Search Backpack" sat on the backpack. Wherever a target of a node's
    // or a container's size is drawn, the prompt is wholly above it whenever the band leaves
    // room for it there (the prompt's height and the gap, clear of the crosshair).
    for (const l of [SMALL_LANDSCAPE, LANDSCAPE, PORTRAIT, DESKTOP]) {
      const band = promptBand(l);
      for (const [w, h] of [
        [50, 30],
        [120, 80],
        [220, 140],
      ] as const) {
        for (let top = 0; top + h <= l.height; top += 5) {
          for (const dx of [-l.width / 3, -40, 0, 40, l.width / 3]) {
            const t = target(l, top, top + h, dx, w);
            const roomAbove =
              // right above it, under the crosshair or above it
              (top - 10 - PROMPT_HEIGHT >= band.top &&
                top - 10 <= band.bottom &&
                (top - 10 <= l.crosshairY - 20 || top - 10 - PROMPT_HEIGHT >= l.crosshairY + 20)) ||
              // just above the crosshair, which is above it
              (l.crosshairY - 24 <= top - 10 && l.crosshairY - 24 - PROMPT_HEIGHT >= band.top);
            if (!roomAbove) continue;
            const spot = expectClear(l, t);
            expect(
              spot.bottom,
              `${l.width}×${l.height}, target ${top}–${top + h}`,
            ).toBeLessThanOrEqual(top - 10);
          }
        }
      }
    }
  });

  it('moves off a target a step ahead on a phone held sideways (the stash in #38)', () => {
    // The crate a step ahead at 844x390 is drawn just under the crosshair, where the prompt sat.
    for (const l of [LANDSCAPE, SMALL_LANDSCAPE]) {
      const t = target(l, l.crosshairY + 40, l.crosshairY + 110);
      const spot = expectClear(l, t);
      expect(spot.kind).not.toBe('DEFAULT');
      expect(spot.bottom).toBeLessThanOrEqual(t.top);
    }
  });

  it('clears a node, an item and a crate at typical distances, in all three layouts', () => {
    for (const l of [LANDSCAPE, SMALL_LANDSCAPE, PORTRAIT]) {
      // A small item close by, a mid-size crate, a tall pile, and something under the crosshair.
      const below = l.crosshairY + (l.portrait ? 150 : 40);
      for (const [top, bottom, w] of [
        [below + 30, below + 60, 50],
        [below, below + 80, 120],
        [below - 80, below + 70, 160],
        [l.crosshairY - 30, l.crosshairY + 30, 80],
      ] as const) {
        expectClear(l, target(l, top, bottom, 30, w));
      }
    }
  });

  it('upright, keeps to the sky above the horizon (#273) when that is above the target', () => {
    // A node on the path ahead, below the crosshair: the sky spot, not right above the node.
    expect(expectClear(PORTRAIT, target(PORTRAIT, 480, 560)).kind).toBe('DEFAULT');
    const t = target(PORTRAIT, 380, 520);
    const spot = expectClear(PORTRAIT, t);
    expect(spot.kind).toBe('DEFAULT');
    expect(spot.bottom).toBe(Math.round(defaultBottom(PORTRAIT)));
    expect(spot.bottom).toBeLessThan(PORTRAIT.crosshairY);
  });

  it('keeps the spot it had while that is still clear, so the prompt does not hop', () => {
    const l = LANDSCAPE;
    // A target just under the crosshair: right above it is the crosshair, so above the crosshair.
    const first = placePrompt(target(l, l.crosshairY + 5, l.crosshairY + 75), l)!;
    expect(first.kind).toBe('ABOVE_AIM');
    // The camera sways and the target drops a little: right above it would fit now, but the
    // prompt stays where it went as long as that spot is clear and still above it.
    const next = placePrompt(target(l, l.crosshairY + 100, l.crosshairY + 160), l, first.kind);
    expect(next?.kind).toBe('ABOVE_AIM');
    // A spot that stopped being above the target is left for one that is.
    // A spot below the target, still clear, is left for one above it once there is room.
    const t = target(DESKTOP, 200, 260);
    expect(placePrompt(t, DESKTOP, 'BELOW_TARGET')).toEqual({ kind: 'ABOVE_TARGET', bottom: 190 });
  });

  it('leaves the stylesheet in charge with no target, or one off screen', () => {
    expect(placePrompt(null, LANDSCAPE)).toBeNull();
    expect(placePrompt({ left: 900, right: 990, top: 100, bottom: 200 }, LANDSCAPE)).toBeNull();
  });

  it('covers as little as it can when the target fills the view', () => {
    const l = LANDSCAPE;
    const t = { left: 0, right: l.width, top: 0, bottom: l.height };
    const spot = placePrompt(t, l);
    expect(spot).not.toBeNull();
    const band = promptBand(l);
    expect(spot!.bottom).toBeLessThanOrEqual(band.bottom);
  });
});

describe('projectBounds (#296)', () => {
  it('draws a crate a step ahead under the middle of a level view, and nothing behind', () => {
    const camera = new PerspectiveCamera(60, 844 / 390, 0.1, 100);
    camera.position.set(0, 1.6, 0);
    camera.lookAt(0, 1.6, -10);
    camera.updateMatrixWorld();
    const out: ScreenRect = { left: 0, top: 0, right: 0, bottom: 0 };
    const crate = { x: 0, y: 0, z: -2, radius: 0.5, height: 0.6 };
    const rect = projectBounds(crate, camera, 844, 390, out)!;
    expect(rect).not.toBeNull();
    expect(rect.top).toBeGreaterThan(195);
    expect(rect.left).toBeLessThan(422);
    expect(rect.right).toBeGreaterThan(422);
    expect(projectBounds({ ...crate, z: 2 }, camera, 844, 390, out)).toBeNull();
  });
});

describe('the prompt and the touch buttons (#296)', () => {
  it('never covers a touch button, upright or sideways, wherever the target is', () => {
    const cases: [PromptLayout, Viewport][] = [
      [PORTRAIT, { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } }],
      [
        { ...PORTRAIT, width: 375, height: 667, crosshairY: 287 },
        { width: 375, height: 667, safe: { top: 20, right: 0, bottom: 0, left: 0 } },
      ],
      [LANDSCAPE, { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } }],
      [
        SMALL_LANDSCAPE,
        { width: 667, height: 375, safe: { top: 0, right: 0, bottom: 0, left: 0 } },
      ],
    ];
    for (const [base, vp] of cases) {
      for (const mirror of [false, true]) {
        const layout = TOUCH_LAYOUTS[orientationOf(vp.width, vp.height)];
        const keepClear: ScreenRect[] = placeButtons(layout, vp, mirror).map((b) => ({
          left: b.x - b.size / 2,
          top: b.y - b.size / 2,
          right: b.x + b.size / 2,
          bottom: b.y + b.size / 2,
        }));
        const l: PromptLayout = { ...base, keepClear };
        const half = Math.min(300, l.width - 32) / 2;
        // A target of a node's size anywhere on screen, in steps.
        for (let y = 0; y < l.height; y += 20) {
          for (let x = 0; x < l.width; x += 40) {
            const spot = placePrompt({ left: x, top: y, right: x + 80, bottom: y + 60 }, l, null);
            if (!spot) continue;
            const p = {
              left: l.width / 2 - half,
              right: l.width / 2 + half,
              top: spot.bottom - PROMPT_HEIGHT,
              bottom: spot.bottom,
            };
            for (const c of keepClear) {
              const apart =
                p.right <= c.left || c.right <= p.left || p.bottom <= c.top || c.bottom <= p.top;
              expect(apart, `${vp.width}×${vp.height} target at ${x},${y}`).toBe(true);
            }
          }
        }
      }
    }
  });
});
