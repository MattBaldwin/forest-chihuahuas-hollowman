import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  arrowOutward,
  bodyBox,
  edgeNormal,
  PingMarkerLayer,
  type MarkerEntry,
  type ScreenBox,
} from '../src/comms/ping-markers';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/**
 * #397 blind review, rule 1: an off-screen teammate's disc sits on the edge its arrow points out
 * of, within one margin of the safe area's edge, the arrow always outward and the distance under
 * it. With controls on that edge it slides along it to the nearest free place, never inward.
 */

/** The edge's line: 44 px inside the screen (`EDGE`, these phones have no insets). */
const EDGE = 44;

const PHONES = {
  portrait: {
    w: 390,
    h: 844,
    controls: [
      { left: 20, top: 660, right: 150, bottom: 790 }, // stick
      { left: 250, top: 560, right: 380, bottom: 800 }, // attack cluster
      { left: 300, top: 60, right: 380, bottom: 110 }, // top-right row
      { left: 300, top: 360, right: 380, bottom: 540 }, // the right column (Light, Gather)
    ],
  },
  landscape: {
    w: 844,
    h: 390,
    controls: [
      { left: 40, top: 230, right: 170, bottom: 360 },
      { left: 640, top: 160, right: 800, bottom: 370 },
      { left: 700, top: 20, right: 800, bottom: 64 },
    ],
  },
} as const;

const mateAt = (x: number, z: number): MarkerEntry => ({
  pingId: 7,
  playerId: 'mate-7',
  entityId: 7,
  pingType: 'status.downed',
  x,
  y: 0,
  z,
  remainingMs: 0,
  expiresAt: Number.POSITIVE_INFINITY,
  receivedAt: 0,
  look: { icon: 'DOWNED', name: 'DOWN', color: '#e98b8b', who: 'Mate', ring: 0.8 },
});

function frame(phone: (typeof PHONES)[keyof typeof PHONES], bearing: number) {
  const mate = { x: Math.sin(bearing) * 50, z: -Math.cos(bearing) * 50 };
  const doc = new FakeDocument();
  const host = new FakeElement(doc);
  const layer = new PingMarkerLayer(
    host as unknown as HTMLElement,
    () => undefined,
    () => [mateAt(mate.x, mate.z)],
    'status-markers',
  );
  layer.reducedMotion = () => true;
  layer.edgeClear = () => phone.controls;
  layer.anchor = () => ({ x: mate.x + 0.3, y: 0, z: mate.z });
  const camera = new PerspectiveCamera(60, phone.w / phone.h, 0.1, 500);
  camera.position.set(0, 2.4, 4);
  camera.lookAt(0, 0.8, -2);
  camera.updateMatrixWorld();
  layer.update(camera, { x: 0, y: 0, z: 0 }, 0, phone.w, phone.h);
  const root = layer.root as unknown as FakeElement;
  const m = root.children.find((c) => c.dataset.layout === 'ring')!;
  const [, x, y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px/.exec(m.style.transform!)!;
  const arrow = m.children.find((c) => /rotate/.test(c.style.transform ?? ''))!;
  const angle = arrow ? Number(/rotate\(([\d.-]+)rad/.exec(arrow.style.transform!)![1]) : NaN;
  const v = new Vector3(mate.x + 0.3, 0.3, mate.z).project(camera);
  const sx = (v.x + 1) * 0.5 * phone.w;
  const sy = (1 - v.y) * 0.5 * phone.h;
  // Wholly off the frame: none of the body's box in it (cut off at the side, it is aimed at the
  // part in view instead, an earlier must).
  const box = bodyBox(camera, { x: mate.x + 0.3, y: 0, z: mate.z }, phone.w, phone.h);
  const anyIn =
    box !== null && box.right > 0 && box.left < phone.w && box.bottom > 0 && box.top < phone.h;
  const off = (v.z > 1 || sx < 0 || sx > phone.w || sy < 0 || sy > phone.h) && !anyIn;
  return { m, x: Number(x), y: Number(y), angle, off };
}

describe('an off-screen teammate on the edge its arrow points out of (#397 rule 1)', () => {
  it('the normal and the outward test agree on each side', () => {
    const r: ScreenBox = { left: 44, top: 44, right: 346, bottom: 800 };
    expect(edgeNormal(r, 44, 300)).toEqual({ x: -1, y: 0 });
    expect(arrowOutward(r, 44, 300, Math.PI)).toBe(true);
    expect(arrowOutward(r, 44, 300, 0)).toBe(false); // the left edge pointing right
    expect(arrowOutward(r, 44, 300, Math.PI / 2)).toBe(false); // pointing down along it
    expect(arrowOutward(r, 200, 800, Math.PI / 2)).toBe(true);
  });

  for (const [name, phone] of Object.entries(PHONES)) {
    it(`${name}: for every bearing off the frame, on the edge, arrow outward, distance under`, () => {
      const rect = { left: EDGE, top: EDGE, right: phone.w - EDGE, bottom: phone.h - EDGE };
      let checked = 0;
      for (let deg = 0; deg < 360; deg += 5) {
        const f = frame(phone, (deg * Math.PI) / 180);
        if (!f.off) continue; // in view at this bearing: not this rule
        expect(f.m.dataset.mode).toBe('edge');
        checked++;
        const at = `${name} bearing ${deg}°: (${f.x.toFixed(0)}, ${f.y.toFixed(0)})`;
        // On the edge's line: within a pixel of one of its sides, inside the others.
        const onSide =
          Math.min(
            Math.abs(f.x - rect.left),
            Math.abs(f.x - rect.right),
            Math.abs(f.y - rect.top),
            Math.abs(f.y - rect.bottom),
          ) <= 1;
        expect(onSide, at).toBe(true);
        expect(arrowOutward(rect, f.x, f.y, f.angle), at).toBe(true);
        // Never on a control.
        const d = { left: f.x - 22, right: f.x + 22, top: f.y - 22, bottom: f.y + 22 };
        for (const c of phone.controls) {
          expect(
            d.left < c.right && d.right > c.left && d.top < c.bottom && d.bottom > c.top,
            at,
          ).toBe(false);
        }
        expect(f.m.dataset.far, at).toBe('true');
        const label = f.m.children.find((c) => c.dataset.part === 'label')!;
        expect(label.children.map((c) => c.textContent ?? '').join(' '), at).toMatch(/50 m/);
      }
      expect(checked).toBeGreaterThan(30);
    });
  }
});
