import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { MOVED_STEM_MAX, NEAR_M, STEM_MAX } from '../src/comms/marker-form';
import { PingMarkerLayer, type MarkerEntry, type ScreenBox } from '../src/comms/ping-markers';
import { placeButtons, stickHome, TOUCH_LAYOUTS } from '../src/input/touch/touch-layout';
import { drawnMarkers, overlaps } from './fixtures/drawn-markers';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * #397, the supervisor's simplification after the blind round of 68862be3: the marker layer has
 * three forms and nothing else. Swept here with the real layer, the real camera and the real
 * touch layout of an iPhone 13, both ways up, for a guide marker and for a downed teammate, over
 * every bearing and a range of distances:
 * - pin (thing in the free picture, farther than 3 m): disc, a stem of at most 48 px, label; all
 *   inside the safe area and clear of every card and control. A thing in the picture but under
 *   a control or card (#397 review D): the same, its disc moved off, a stem of at most 96 px;
 * - side (anything else farther): at the free picture's left or right side, the label always
 *   shown and whole, the disc and label clear of every card and control, the arrow outward;
 * - near (3 m or less, in the picture): no disc.
 */

const LABEL_W = 150;
const LABEL_H = 22;

class SizedDocument extends FakeDocument {
  override createElement() {
    const e = super.createElement() as FakeElement & { offsetHeight: number };
    e.offsetWidth = LABEL_W;
    e.offsetHeight = LABEL_H;
    return e;
  }
}

const PHONES = [
  { name: 'upright', width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } },
  { name: 'sideways', width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
] as const;

function controls(p: (typeof PHONES)[number]): ScreenBox[] {
  const layout = TOUCH_LAYOUTS[p.name === 'upright' ? 'PORTRAIT' : 'LANDSCAPE'];
  const vp = { width: p.width, height: p.height, safe: p.safe };
  const boxes = placeButtons(layout, vp, false).map((b) => ({
    left: b.x - b.size / 2,
    right: b.x + b.size / 2,
    top: b.y - b.size / 2,
    bottom: b.y + b.size / 2,
  }));
  const stick = stickHome(layout, vp, false);
  const r = layout.stickRadius;
  boxes.push({ left: stick.x - r, right: stick.x + r, top: stick.y - r, bottom: stick.y + r });
  return boxes;
}

/** The health card, the clock, the backpack/MENU row and a guide card. */
function cards(p: (typeof PHONES)[number]): ScreenBox[] {
  const l = p.safe.left;
  const r = p.width - p.safe.right;
  const t = p.safe.top;
  return [
    { left: l + 16, top: t + 16, right: l + 180, bottom: t + 76 },
    { left: r - 160, top: t + 16, right: r - 16, bottom: t + 76 },
    { left: r - 130, top: t + 86, right: r - 16, bottom: t + 128 },
    { left: l + 16, top: t + 140, right: l + 300, bottom: t + 182 },
  ];
}

const guide = (x: number, z: number): MarkerEntry => ({
  pingId: 1,
  playerId: '',
  entityId: null,
  pingType: 'status.guide',
  x,
  y: 0,
  z,
  remainingMs: 0,
  expiresAt: Number.POSITIVE_INFINITY,
  receivedAt: 0,
  look: {
    icon: 'PACK' as never,
    name: 'SUPPLY CRATE',
    color: '#ffc45c',
    who: '',
    rise: 1.2,
    top: 0.6,
  },
});

const mate = (x: number, z: number): MarkerEntry => ({
  pingId: 2,
  playerId: 'mate',
  entityId: 2,
  pingType: 'status.downed',
  x,
  y: 0,
  z,
  remainingMs: 0,
  expiresAt: Number.POSITIVE_INFINITY,
  receivedAt: 0,
  look: {
    icon: 'DOWNED',
    name: 'DOWN',
    color: '#e98b8b',
    who: 'Sparring teen',
    ring: 1,
  },
});

function sweep(p: (typeof PHONES)[number], make: (x: number, z: number) => MarkerEntry) {
  const cam = new ThirdPersonCamera();
  cam.setAspect(p.width / p.height);
  const player = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 120; i++)
    cam.update({ focus: player, yaw: 0, pitch: 0, aiming: false, side: 1 }, 1 / 60);
  cam.camera.updateMatrixWorld();
  let list: MarkerEntry[] = [];
  const doc = new SizedDocument();
  const layer = new PingMarkerLayer(
    new FakeElement(doc) as unknown as HTMLElement,
    () => undefined,
    () => list,
    'status-markers',
  );
  layer.reducedMotion = () => true;
  layer.insets = () => p.safe;
  const ctl = controls(p);
  const crd = cards(p);
  layer.edgeClear = () => [...ctl, ...crd];
  layer.cardClear = () => crd;
  const safe = {
    left: p.safe.left,
    top: p.safe.top,
    right: p.width - p.safe.right,
    bottom: p.height - p.safe.bottom,
  };
  const wrong: string[] = [];
  const seen = { pin: 0, side: 0, near: 0 };
  let n = 0;
  for (const d of [1.5, 2.5, 4, 6, 10, 18, 40]) {
    for (let k = 0; k < 48; k++) {
      const t = (k / 48) * Math.PI * 2;
      list = [make(Math.sin(t) * d, -Math.cos(t) * d)];
      layer.update(cam.camera, player, n++ * 16, p.width, p.height, []);
      const where = `${d} m ${Math.round((k * 360) / 48)}°`;
      const root = layer.root as unknown as FakeElement;
      const el = root.children.find((c) => c.style.display !== 'none')!;
      const form = el.dataset.form as 'pin' | 'side' | 'near';
      if (!form) {
        wrong.push(`${where}: no form`);
        continue;
      }
      seen[form]++;
      if (form === 'near') {
        if (d > NEAR_M + 0.5) wrong.push(`${where}: near at ${d} m`);
        // The same mark both ways up (#397 review): the ground ring, under the controls too;
        // the outline only where the player's own figure hides it (ahead of them).
        const off = Math.min(k, 48 - k) * (360 / 48);
        if (el.dataset.ground === 'outline' && off >= 60) wrong.push(`${where}: outline`);
        continue;
      }
      const [m] = drawnMarkers(root, { w: LABEL_W, h: LABEL_H });
      if (!m) {
        wrong.push(`${where}: ${form} not drawn`);
        continue;
      }
      const label = el.children.find((c) => c.dataset.part === 'label')!;
      if (label.style.visibility === 'hidden') wrong.push(`${where}: label hidden`);
      // Never a nameless disc (#397, the supervisor's forms): a name beside any distance.
      const words = (e: FakeElement): string =>
        e.style.display === 'none' ? '' : e.textContent + e.children.map(words).join(' ');
      if (!/[A-Za-z]/.test(words(label))) wrong.push(`${where}: nameless ${form}`);
      for (const part of [m.disc, m.label]) {
        if (
          part.left < safe.left ||
          part.right > safe.right ||
          part.top < safe.top ||
          part.bottom > safe.bottom
        )
          wrong.push(`${where}: ${form} off the safe area`);
        for (const b of [...ctl, ...crd])
          if (overlaps(part, b)) wrong.push(`${where}: ${form} on a card or control`);
      }
      if (form === 'pin') {
        const stem =
          Math.hypot(
            m.dot!.x - (m.disc.left + m.disc.right) / 2,
            m.dot!.y - (m.disc.top + m.disc.bottom) / 2,
          ) -
          (m.disc.right - m.disc.left) / 2;
        const most = el.dataset.moved === 'true' ? MOVED_STEM_MAX : STEM_MAX;
        if (stem > most + 1) wrong.push(`${where}: stem ${Math.round(stem)} px`);
      } else {
        const cx = (m.disc.left + m.disc.right) / 2;
        const right = cx > p.width / 2;
        const cos = Math.cos(m.angle ?? 0);
        if ((right ? cos : -cos) < 0.45) wrong.push(`${where}: arrow not outward`);
        // At the side of the free picture: never in its middle (nor at the bottom centre).
        if (Math.abs(cx - p.width / 2) < (safe.right - safe.left) * 0.06)
          wrong.push(`${where}: side disc in the middle`);
        // Near but outside the picture: no distance.
      }
    }
  }
  return { wrong: [...new Set(wrong)], seen };
}

describe('three forms, swept with the real layer (#397)', () => {
  for (const p of PHONES)
    for (const [what, make] of [
      ['a guide marker', guide],
      ['a downed teammate', mate],
    ] as const)
      it(`${p.name}: ${what}`, () => {
        const { wrong, seen } = sweep(p, make);
        expect(wrong).toEqual([]);
        // The sweep sees every form.
        expect(seen.pin).toBeGreaterThan(10);
        expect(seen.side).toBeGreaterThan(50);
        expect(seen.near).toBeGreaterThan(0);
      });
});
