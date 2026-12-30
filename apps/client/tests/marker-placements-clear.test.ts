import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import {
  EDGE_LABEL_OFFSET,
  PingMarkerLayer,
  type MarkerEntry,
  type ScreenBox,
} from '../src/comms/ping-markers';
import { placeButtons, stickHome, TOUCH_LAYOUTS } from '../src/input/touch/touch-layout';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * #397 (the supervisor): one marker at a time all round the player, 60 bearings by 8 distances,
 * both ways up on an iPhone 13. Its disc and its label, as drawn, never lie over a touch button,
 * the stick or a HUD card. The same sweep in the browser found one overlap in 480 before the
 * on-screen markers moved clear of the buttons, and none after; this keeps it.
 */

/** Drawn sizes from the CSS (`.badge` 38 px across, `.label` 23 px from the disc's middle). */
const BADGE_HALF = 19;
const LABEL_OFFSET = 23;
/** The longest everyday label, "CAMP FIRE 111 m", measured in the build at scale 1. */
const LABEL_W = 124;
const LABEL_H = 22;
/** The room kept from the controls on the edge, and the cards' margin from the sides. */
const GAP = 24;
/** An edge marker's room from the cards, CSS px. */
const CARD_GAP = 8;

/** Elements that lay out like the label: every one is that wide and tall. */
class SizedDocument extends FakeDocument {
  override createElement() {
    const e = super.createElement() as FakeElement & { offsetHeight: number };
    e.offsetWidth = LABEL_W;
    e.offsetHeight = LABEL_H;
    return e;
  }
}

const DISTANCES = [4, 6, 9, 13, 20, 35, 60, 110];
const BEARINGS = 60;

interface Setup {
  name: 'upright' | 'sideways';
  width: number;
  height: number;
  safe: { top: number; right: number; bottom: number; left: number };
}
const PHONES: Setup[] = [
  { name: 'upright', width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } },
  { name: 'sideways', width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
];

/** The touch buttons and the stick as placed for this screen, unarmed (every button shown). */
function controls(p: Setup): ScreenBox[] {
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

/** The health card, the clock and the guide line, as measured in the build (top corners). */
function cards(p: Setup): ScreenBox[] {
  const l = p.safe.left;
  const r = p.width - p.safe.right;
  const t = p.safe.top;
  return [
    { left: l + 24, top: t + 24, right: l + 212, bottom: t + 66 },
    { left: r - 168, top: t + 24, right: r - 24, bottom: t + 86 },
    { left: r - 168, top: t + 94, right: r - 24, bottom: t + 138 },
  ];
}

const over = (a: ScreenBox, b: ScreenBox) =>
  a.right > b.left + 0.5 &&
  a.left < b.right - 0.5 &&
  a.bottom > b.top + 0.5 &&
  a.top < b.bottom - 0.5;

function sweep(p: Setup) {
  const cam = new ThirdPersonCamera();
  cam.setAspect(p.width / p.height);
  const player = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 120; i++)
    cam.update({ focus: player, yaw: 0, pitch: 0, aiming: false, side: 1 }, 1 / 60);
  cam.camera.updateMatrixWorld();
  let entry: MarkerEntry | null = null;
  const doc = new SizedDocument();
  const layer = new PingMarkerLayer(
    new FakeElement(doc) as unknown as HTMLElement,
    () => undefined,
    () => (entry ? [entry] : []),
    'status-markers',
  );
  layer.reducedMotion = () => true;
  layer.insets = () => p.safe;
  const keep = [...controls(p), ...cards(p)];
  layer.edgeClear = () => keep;
  layer.cardClear = () => cards(p);
  const root = layer.root as unknown as FakeElement;
  const found: string[] = [];
  let n = 0;
  for (const d of DISTANCES) {
    for (let k = 0; k < BEARINGS; k++) {
      const a = (k / BEARINGS) * Math.PI * 2;
      entry = {
        pingId: 1_000_100,
        playerId: '',
        entityId: null,
        pingType: 'status.guide',
        x: Math.sin(a) * d,
        y: 0,
        z: Math.cos(a) * d,
        remainingMs: 0,
        expiresAt: Number.POSITIVE_INFINITY,
        receivedAt: 0,
        look: { icon: 'WAYPOINT', name: 'Camp fire', color: '#ffc45c', who: '', rise: 1.6 },
      };
      layer.update(cam.camera, player, n * 1000, p.width, p.height);
      n++;
      const m = root.children.find(
        (c) => c.style.display !== 'none' && /translate3d/.test(c.style.transform ?? ''),
      );
      if (!m) continue;
      const [, x, y, s] = /translate3d\(([\d.-]+)px, ([\d.-]+)px, 0\) scale\(([\d.]+)\)/.exec(
        m.style.transform!,
      )!;
      const bx = Number(x);
      const by = Number(y);
      const k1 = Number(s);
      const label = m.children.find((c) => c.dataset.part === 'label')!;
      const shift = Number(/([\d.-]+)px\)\)/.exec(label.style.transform ?? '')?.[1] ?? 0);
      const edge = m.dataset.edge === 'true';
      const up = m.dataset.labelUp === 'true';
      const lx = bx + shift * k1;
      const half = (LABEL_W / 2) * k1;
      const below = edge && !up;
      const off = edge ? EDGE_LABEL_OFFSET : LABEL_OFFSET;
      const lTop = below ? by + off * k1 : by - off * k1 - LABEL_H * k1;
      const parts: [string, ScreenBox][] = [
        [
          'disc',
          {
            left: bx - BADGE_HALF * k1,
            right: bx + BADGE_HALF * k1,
            top: by - BADGE_HALF * k1,
            bottom: by + BADGE_HALF * k1,
          },
        ],
        ['label', { left: lx - half, right: lx + half, top: lTop, bottom: lTop + LABEL_H * k1 }],
      ];
      const at = `${d} m ${Math.round((k * 360) / BEARINGS)}°: ${edge ? 'edge' : 'on screen'}`;
      // On the edge, 24 px from every control (the blind review: wedged between JUMP and USE,
      // gaps of 7 and 14 px) and 8 px from the cards; on screen, clear of them.
      const nControls = controls(p).length;
      // A label left out (it gives way to a card, #397) lies over nothing.
      const hidden = label.style.visibility === 'hidden';
      for (const [part, box] of parts.filter(([name]) => !(hidden && name === 'label')))
        keep.forEach((b, i) => {
          const gap = i < nControls ? GAP : CARD_GAP;
          const room = edge ? gap - 0.5 : 0;
          const grown = {
            left: box.left - room,
            right: box.right + room,
            top: box.top - room,
            bottom: box.bottom + room,
          };
          if (over(grown, b)) found.push(`${at} ${part} within ${gap} px of box ${i}`);
        });
      // On the edge, whole: never faded (the blind review: a name half faded over sand).
      if (edge && m.style.opacity !== '1.000') found.push(`${at} faded to ${m.style.opacity}`);
      // Every label inside the cards' margin from the safe area's sides (to the pixel: the
      // label's shift is rounded to whole pixels before it is scaled).
      const lb = parts[1]![1];
      if (lb.left < p.safe.left + GAP - 1.5 || lb.right > p.width - p.safe.right - GAP + 1.5)
        found.push(
          `${at} label past the cards' margin (${Math.round(lb.left)}-${Math.round(lb.right)})`,
        );
    }
  }
  return { found, n };
}

describe('every marker placement keeps clear of the buttons, the stick and the cards (#397)', () => {
  for (const p of PHONES) {
    it(`${p.name}: none of ${DISTANCES.length * BEARINGS} placements lies over one`, () => {
      const { found, n } = sweep(p);
      expect(n).toBe(480);
      expect(found).toEqual([]);
    });
  }
});
