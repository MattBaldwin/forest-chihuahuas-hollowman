import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import {
  orientationOf,
  placeButtons,
  stickHome,
  TOUCH_LAYOUTS,
  type Viewport,
} from '../src/input/touch/touch-layout';

/**
 * #254: the follow camera's framing against the touch controls. The player's body, projected
 * through the real camera at rest, never touches the idle stick or any action button, and the
 * controls never touch one another, on an iPhone 13 held upright and turned sideways (with its
 * safe areas), in Safari's shorter upright view with its toolbars showing, with and without the
 * left-handed mirror.
 */

const VIEWPORTS: Record<string, Viewport> = {
  'iPhone 13 portrait': {
    width: 390,
    height: 844,
    safe: { top: 47, right: 0, bottom: 34, left: 0 },
  },
  'iPhone 13 portrait, emulated (no safe areas)': {
    width: 390,
    height: 844,
    safe: { top: 0, right: 0, bottom: 0, left: 0 },
  },
  'iPhone 13 portrait, Safari toolbars': {
    width: 390,
    height: 664,
    safe: { top: 0, right: 0, bottom: 0, left: 0 },
  },
  'iPhone 13 landscape': {
    width: 844,
    height: 390,
    safe: { top: 0, right: 47, bottom: 21, left: 47 },
  },
  'iPhone 13 landscape, emulated (no safe areas)': {
    width: 844,
    height: 390,
    safe: { top: 0, right: 0, bottom: 0, left: 0 },
  },
};

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface Circle {
  name: string;
  x: number;
  y: number;
  r: number;
}

/** The player's screen-space bounds (px): a box round the body, 0.6 m wide, 1.8 m tall. */
function playerRect(vp: Viewport, side: 1 | -1 = 1): Rect {
  const cam = new ThirdPersonCamera();
  cam.setAspect(vp.width / vp.height);
  const input = { focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side };
  for (let i = 0; i < 300; i++) cam.update(input, 1 / 60);
  cam.camera.updateMatrixWorld();
  const r: Rect = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const x of [-0.3, 0.3])
    for (const y of [0, 1.8])
      for (const z of [-0.25, 0.25]) {
        const v = new Vector3(x, y, z).project(cam.camera);
        const px = ((v.x + 1) / 2) * vp.width;
        const py = ((1 - v.y) / 2) * vp.height;
        r.left = Math.min(r.left, px);
        r.right = Math.max(r.right, px);
        r.top = Math.min(r.top, py);
        r.bottom = Math.max(r.bottom, py);
      }
  return r;
}

/** The idle stick's ring and every button (all shown at once, the most crowded case). */
function controls(vp: Viewport, mirror: boolean): Circle[] {
  const layout = TOUCH_LAYOUTS[orientationOf(vp.width, vp.height)];
  const home = stickHome(layout, vp, mirror);
  return [
    { name: 'stick', x: home.x, y: home.y, r: layout.stickRadius },
    ...placeButtons(layout, vp, mirror).map((b) => ({
      name: b.def.id,
      x: b.x,
      y: b.y,
      r: b.size / 2,
    })),
  ];
}

/** The gap between a circle and a rectangle (negative: they overlap). */
function gap(c: Circle, r: Rect): number {
  const dx = Math.max(r.left - c.x, 0, c.x - r.right);
  const dy = Math.max(r.top - c.y, 0, c.y - r.bottom);
  return Math.hypot(dx, dy) - c.r;
}

describe('portrait framing against the touch controls (#254)', () => {
  for (const [name, vp] of Object.entries(VIEWPORTS)) {
    for (const mirror of [false, true]) {
      it(`${name}${mirror ? ', left-handed' : ''}: the player and the controls stay apart`, () => {
        const body = playerRect(vp, mirror ? -1 : 1);
        // The whole body on screen.
        expect(body.left).toBeGreaterThan(0);
        expect(body.right).toBeLessThan(vp.width);
        expect(body.top).toBeGreaterThan(0);
        expect(body.bottom).toBeLessThan(vp.height - vp.safe.bottom);
        const all = controls(vp, mirror);
        for (const c of all) {
          expect(gap(c, body), `${c.name} against the player`).toBeGreaterThan(4);
          // Inside the screen, clear of the safe areas.
          expect(c.x - c.r).toBeGreaterThanOrEqual(vp.safe.left);
          expect(c.x + c.r).toBeLessThanOrEqual(vp.width - vp.safe.right);
          expect(c.y + c.r).toBeLessThanOrEqual(vp.height - vp.safe.bottom);
        }
        for (let i = 0; i < all.length; i++)
          for (let j = i + 1; j < all.length; j++) {
            const a = all[i]!;
            const b = all[j]!;
            expect(
              Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r,
              `${a.name}, ${b.name}`,
            ).toBeGreaterThan(4);
          }
      });
    }
  }

  it('keeps the player near the centre on an upright phone, away from the buttons', () => {
    const vp = VIEWPORTS['iPhone 13 portrait']!;
    const right = playerRect(vp);
    const middle = (right.left + right.right) / 2;
    expect(middle).toBeGreaterThan(vp.width * 0.38);
    expect(middle).toBeLessThan(vp.width / 2);
    // Left-handed (the buttons on the left), the camera takes the other shoulder.
    const left = playerRect(vp, -1);
    expect((left.left + left.right) / 2 - vp.width / 2).toBeCloseTo(vp.width / 2 - middle, 3);
    const body = right;
    expect(body.top / vp.height).toBeGreaterThan(0.5);
    expect(body.bottom / vp.height).toBeLessThan(0.78);
  });
});
