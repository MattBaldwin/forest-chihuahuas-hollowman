import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { PingMarkerLayer, type MarkerEntry, type ScreenBox } from '../src/comms/ping-markers';
import { drawnMarkers, overlaps } from './fixtures/drawn-markers';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * #397 blind review (11 upright): "COOLER 4 m" was printed over "YOUR PACK 1 m", the discs over
 * each other, both unreadable. Markers never lie over one another: the first placed keeps its
 * place, the next moves clear or takes the side form. Two and three markers at once, close
 * together all round the player, both ways up, in one layer and across the two (status first).
 */

const LABEL_W = 124;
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
];

const entry = (id: number, x: number, z: number, name: string, icon: string): MarkerEntry => ({
  pingId: id,
  playerId: '',
  entityId: null,
  pingType: 'status.guide',
  x,
  y: 0,
  z,
  remainingMs: 0,
  expiresAt: Number.POSITIVE_INFINITY,
  receivedAt: 0,
  look: { icon: icon as never, name, color: '#ffc45c', who: '', rise: 1.2 },
});

/** Each shown marker's disc and label, as drawn (near ones have no disc: left out). */
function drawn(root: FakeElement): ScreenBox[][] {
  return drawnMarkers(root, { w: LABEL_W, h: LABEL_H }).map((m) => [m.disc, m.label]);
}

const over = (a: ScreenBox, b: ScreenBox) => overlaps(a, b);

function sweep(p: (typeof PHONES)[number], count: 2 | 3, layers: 1 | 2) {
  const cam = new ThirdPersonCamera();
  cam.setAspect(p.width / p.height);
  const player = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 120; i++)
    cam.update({ focus: player, yaw: 0, pitch: 0, aiming: false, side: 1 }, 1 / 60);
  cam.camera.updateMatrixWorld();
  let first: MarkerEntry[] = [];
  let second: MarkerEntry[] = [];
  const doc = new SizedDocument();
  const make = (list: () => MarkerEntry[], name: string) => {
    const layer = new PingMarkerLayer(
      new FakeElement(doc) as unknown as HTMLElement,
      () => undefined,
      list,
      name,
    );
    layer.reducedMotion = () => true;
    layer.insets = () => p.safe;
    layer.edgeClear = () => [];
    layer.cardClear = () => [];
    return layer;
  };
  const a = make(() => first, 'status-markers');
  const b = make(() => second, 'ping-markers');
  const found: string[] = [];
  let n = 0;
  for (const d of [1.5, 3, 4, 6, 9, 20]) {
    for (let k = 0; k < 36; k++) {
      for (const spread of [0, 0.08, 0.2]) {
        const t = (k / 36) * Math.PI * 2;
        const at = (dd: number, tt: number) => [Math.sin(tt) * dd, Math.cos(tt) * dd] as const;
        const all = [
          entry(1, ...at(d, t), 'YOUR PACK', 'PACK'),
          entry(2, ...at(d * 1.3 + 1, t + spread), 'COOLER', 'WAYPOINT'),
          entry(3, ...at(d * 0.8 + 2, t - spread), 'CAMP FIRE', 'WAYPOINT'),
        ].slice(0, count);
        first = layers === 1 ? all : all.slice(0, 1);
        second = layers === 1 ? [] : all.slice(1);
        const placed: ScreenBox[] = [];
        a.update(cam.camera, player, n * 1000, p.width, p.height, placed);
        b.update(cam.camera, player, n * 1000, p.width, p.height, placed);
        n++;
        const shown = [
          ...drawn(a.root as unknown as FakeElement),
          ...drawn(b.root as unknown as FakeElement),
        ];
        // Every marker shown, but those near by (#397: no disc within 3 m in the picture).
        const near = [a.root, b.root].flatMap((r) =>
          (r as unknown as FakeElement).children.filter((c) => c.dataset.form === 'near'),
        ).length;
        if (shown.length + near !== count)
          found.push(`${d} m ${k * 10}° ±${spread}: ${shown.length} shown, ${near} near`);
        for (let i = 0; i < shown.length; i++)
          for (let j = i + 1; j < shown.length; j++)
            for (const x of shown[i]!)
              for (const y of shown[j]!)
                if (over(x, y)) found.push(`${d} m ${k * 10}° ±${spread}: ${i} over ${j}`);
      }
    }
  }
  return { found: [...new Set(found)], n };
}

describe('markers never lie over one another (#397 blind review)', () => {
  for (const p of PHONES)
    for (const [count, layers] of [
      [2, 1],
      [3, 1],
      [2, 2],
      [3, 2],
    ] as const)
      it(`${p.name}: ${count} at once, ${layers === 1 ? 'one layer' : 'status then pings'}`, () => {
        const { found, n } = sweep(p, count, layers);
        expect(n).toBe(6 * 36 * 3);
        expect(found).toEqual([]);
      });
});
