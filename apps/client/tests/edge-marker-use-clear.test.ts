import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { PingMarkerLayer, type MarkerEntry, type ScreenBox } from '../src/comms/ping-markers';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * #397 blind review, rule 2 (ring/dry-reeds sideways): the camp fire's edge marker sat on the
 * name card of the reeds the player stood at. An edge marker, its disc and its label, keeps
 * 24 px from the ring and the name card of the thing Use acts on. Swept over the bearings that
 * put the marker on the edge, both ways up: first where it lands with nothing to avoid, then
 * with the usable thing's ring and card drawn just there.
 */
const LABEL_W = 96;
const LABEL_H = 22;
const GAP = 24;
/** The edge label's offset from the disc's centre (`EDGE_LABEL_OFFSET`), CSS px. */
const LABEL_OFFSET = 29;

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
];

const overlaps = (a: ScreenBox, b: ScreenBox, gap: number) =>
  a.right > b.left - gap + 0.5 &&
  a.left < b.right + gap - 0.5 &&
  a.bottom > b.top - gap + 0.5 &&
  a.top < b.bottom + gap - 0.5;

function drawn(root: FakeElement) {
  const m = root.children.find(
    (c) => c.style.display !== 'none' && /translate3d/.test(c.style.transform ?? ''),
  );
  if (!m || m.dataset.edge !== 'true') return null;
  const [, xs, ys] = /translate3d\(([\d.-]+)px, ([\d.-]+)px, 0\)/.exec(m.style.transform!)!;
  const x = Number(xs);
  const y = Number(ys);
  const k = Number(/scale\(([\d.]+)\)/.exec(m.style.transform!)?.[1] ?? 1);
  const boxes: ScreenBox[] = [
    { left: x - 19 * k, right: x + 19 * k, top: y - 19 * k, bottom: y + 19 * k },
  ];
  const label = m.children.find((c) => c.dataset.part === 'label');
  if (label && label.style.visibility !== 'hidden') {
    const shift = Number(/([\d.-]+)px\)\)/.exec(label.style.transform ?? '')?.[1] ?? 0);
    const lx = x + shift * k;
    // On a side edge the label hangs below the disc; on the bottom edge it goes above.
    const top =
      m.dataset.labelUp === 'true' ? y - (LABEL_OFFSET + LABEL_H) * k : y + LABEL_OFFSET * k;
    boxes.push({
      left: lx - (LABEL_W / 2) * k,
      right: lx + (LABEL_W / 2) * k,
      top,
      bottom: top + LABEL_H * k,
    });
  }
  return { x, y, boxes };
}

describe('an edge marker keeps 24 px from the usable thing (#397 blind review, rule 2)', () => {
  for (const p of PHONES)
    it(p.name, () => {
      const cam = new ThirdPersonCamera();
      cam.setAspect(p.width / p.height);
      const player = { x: 0, y: 0, z: 0 };
      for (let i = 0; i < 90; i++)
        cam.update({ focus: player, yaw: 0, pitch: 0, aiming: false, side: 1 }, 1 / 60);
      cam.camera.updateMatrixWorld();
      let entry: MarkerEntry | null = null;
      const layer = new PingMarkerLayer(
        new FakeElement(new SizedDocument()) as unknown as HTMLElement,
        () => undefined,
        () => (entry ? [entry] : []),
        'status-markers',
      );
      layer.reducedMotion = () => true;
      layer.insets = () => p.safe;
      let use: ScreenBox[] = [];
      layer.useClear = () => use;
      const root = layer.root as unknown as FakeElement;
      let checked = 0;
      const wrong: string[] = [];
      for (let k = 0; k < 36; k++) {
        const a = (k / 36) * Math.PI * 2;
        entry = {
          pingId: 1_000_001,
          playerId: '',
          entityId: null,
          pingType: 'status.fire',
          x: Math.sin(a) * 41,
          y: 0,
          z: Math.cos(a) * 41,
          remainingMs: 0,
          expiresAt: Number.POSITIVE_INFINITY,
          receivedAt: 0,
          look: { icon: 'WAYPOINT', name: 'Camp fire', color: '#ffc45c', who: '', rise: 1.6 },
        };
        use = [];
        layer.update(cam.camera, player, k * 2000, p.width, p.height);
        const free = drawn(root);
        if (!free) continue;
        // The reeds' ring and their name card, just where the marker went.
        use = [
          { left: free.x - 30, right: free.x + 30, top: free.y - 8, bottom: free.y + 8 },
          { left: free.x - 40, right: free.x + 40, top: free.y - 50, bottom: free.y - 20 },
        ];
        layer.update(cam.camera, player, k * 2000 + 1000, p.width, p.height);
        const now = drawn(root);
        if (!now) continue;
        checked++;
        for (const b of now.boxes)
          for (const u of use)
            if (overlaps(b, u, GAP))
              wrong.push(`${Math.round((a * 180) / Math.PI)}°: within 24 px`);
      }
      expect(checked).toBeGreaterThan(5);
      expect(wrong).toEqual([]);
    });
});
