import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import {
  END_GAP,
  PingMarkerLayer,
  type MarkerEntry,
  type ScreenBox,
} from '../src/comms/ping-markers';
import { placeButtons, stickHome, TOUCH_LAYOUTS } from '../src/input/touch/touch-layout';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * #397 blind review (08-waking-your-pack-sideways): the pack lay in plain view on the path ahead,
 * and its marker sat on the screen's edge at the lower left, its arrow pointing away. While the
 * "You woke at camp" card was up, no height near the pack was clear of the card and the buttons,
 * and the marker took the edge form. The rule: a thing in the drawn picture (inside the safe
 * area; a camp fire at its very side had its edge marker's name drawn over it) and not under a
 * touch control has its marker on it with its stem; never on the edge.
 * Swept here over camera poses, both ways up on an iPhone 13, with and without the woke card.
 */

const LABEL_W = 124;
const LABEL_H = 22;
/** The edge's margin inside the safe area (`EDGE` in ping-markers.ts), CSS px. */
const EDGE = 44;
const GAP = 4;
/** The label's bottom above the disc's centre (`LABEL_OFFSET` in ping-markers.ts), CSS px. */
const LABEL_OFFSET = 23;

class SizedDocument extends FakeDocument {
  override createElement() {
    const e = super.createElement() as FakeElement & { offsetHeight: number };
    e.offsetWidth = LABEL_W;
    e.offsetHeight = LABEL_H;
    return e;
  }
}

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

/** The health card and the clock, and (`woke`) the card after waking, top centre. */
function cards(p: Setup, woke: boolean): ScreenBox[] {
  const l = p.safe.left;
  const r = p.width - p.safe.right;
  const t = p.safe.top;
  const out = [
    { left: l + 24, top: t + 24, right: l + 212, bottom: t + 66 },
    { left: r - 168, top: t + 24, right: r - 24, bottom: t + 86 },
  ];
  // As measured on the join: about 300 px wide, two lines, under the top row upright; sideways
  // low between the stick and the buttons (#397, the supervisor's decision on the proposal).
  const low = p.height - p.safe.bottom - 24;
  if (woke && p.name === 'upright')
    out.push({ left: p.width / 2 - 150, top: t + 24, right: p.width / 2 + 150, bottom: t + 118 });
  else if (woke)
    out.push({ left: p.width / 2 - 150, top: low - 94, right: p.width / 2 + 150, bottom: low });
  return out;
}

const YAWS = 12;
const PITCHES = [-0.25, 0, 0.3];
const DISTANCES = [3, 5, 8, 12, 20, 40];
const BEARINGS = 24;
/** The pack's rise (its label clears the pack) and an everyday marker's. */
const RISES = [2.4, 1.6];

function sweep(p: Setup, woke: boolean) {
  const cam = new ThirdPersonCamera();
  cam.setAspect(p.width / p.height);
  const player = { x: 0, y: 0, z: 0 };
  let entry: MarkerEntry | null = null;
  const layer = new PingMarkerLayer(
    new FakeElement(new SizedDocument()) as unknown as HTMLElement,
    () => undefined,
    () => (entry ? [entry] : []),
    'status-markers',
  );
  layer.reducedMotion = () => true;
  layer.insets = () => p.safe;
  const ctl = controls(p);
  const card = cards(p, woke);
  const keep = [...ctl, ...card];
  layer.edgeClear = () => keep;
  layer.cardClear = () => card;
  const root = layer.root as unknown as FakeElement;
  const wrong: string[] = [];
  let inView = 0;
  let bare = 0;
  let flips = 0;
  let n = 0;
  const ground = new Vector3();
  for (let y = 0; y < YAWS; y++)
    for (const pitch of PITCHES) {
      const yaw = (y / YAWS) * Math.PI * 2;
      for (let i = 0; i < 90; i++)
        cam.update({ focus: player, yaw, pitch, aiming: false, side: 1 }, 1 / 60);
      cam.camera.updateMatrixWorld();
      for (const d of DISTANCES)
        for (let k = 0; k < BEARINGS; k++)
          for (const rise of RISES) {
            const a = (k / BEARINGS) * Math.PI * 2;
            const x = Math.sin(a) * d;
            const z = Math.cos(a) * d;
            entry = {
              pingId: 1_000_004,
              playerId: '',
              entityId: null,
              pingType: 'status.pack',
              x,
              y: 0,
              z,
              remainingMs: 0,
              expiresAt: Number.POSITIVE_INFINITY,
              receivedAt: 0,
              look: { icon: 'PACK', name: 'Your pack', color: '#ffc45c', who: '', rise },
            };
            layer.update(cam.camera, player, n * 1000, p.width, p.height);
            n++;
            // The thing in the drawn picture, inside the edge's margin, not under a control.
            ground.set(x, 0, z).project(cam.camera);
            if (ground.z > 1) continue;
            const gx = (ground.x + 1) * 0.5 * p.width;
            const gy = (1 - ground.y) * 0.5 * p.height;
            const inFrame =
              gx >= p.safe.left &&
              gx <= p.width - p.safe.right &&
              gy >= p.safe.top &&
              gy <= p.height - p.safe.bottom;
            const underControl = keep.some(
              (b) =>
                gx > b.left - GAP && gx < b.right + GAP && gy > b.top - GAP && gy < b.bottom + GAP,
            );
            if (!inFrame || underControl) continue;
            inView++;
            const m = root.children.find(
              (c) => c.style.display !== 'none' && /translate3d/.test(c.style.transform ?? ''),
            );
            const where = `yaw ${Math.round((yaw * 180) / Math.PI)}° pitch ${pitch} ${d} m ${Math.round((k * 360) / BEARINGS)}° rise ${rise}`;
            if (!m) {
              wrong.push(`${where}: no marker`);
              continue;
            }
            const [, bxs, bys] = /translate3d\(([\d.-]+)px, ([\d.-]+)px, 0\)/.exec(
              m.style.transform!,
            )!;
            const bx = Number(bxs);
            const by = Number(bys);
            if (m.dataset.edge === 'true') {
              wrong.push(`${where}: on the edge at ${Math.round(bx)},${Math.round(by)}`);
              continue;
            }
            // Over the thing: the disc floats above it in the world, so under perspective it can
            // lean to one side on screen: at most 49 px in this sweep (a pack's 2.4 m float point
            // 3 m away near the frame's side, camera pitched down).
            // At the frame's side the disc stands in by the edge's margin (44 px) from the thing.
            const over = Math.min(p.width - p.safe.right - EDGE, Math.max(p.safe.left + EDGE, gx));
            if (Math.abs(bx - over) > 52)
              wrong.push(`${where}: ${Math.round(bx - over)} px beside the thing`);
            // Never more than the disc's half (19 px) below it: the disc still covers the thing.
            // Unless it is below its thing on purpose (#397 rule 7, the supervisor's decision: its
            // label would be lost under a top card): then its stem rises to the thing.
            const flipped = m.dataset.flip === 'true';
            if (flipped) {
              flips++;
              const k0 = Number(/scale\(([\d.]+)\)/.exec(m.style.transform!)?.[1] ?? 1);
              const st = m.children.find((c) => c.dataset.part === 'stem');
              const top = by - 19 * k0 - Number.parseFloat(st?.style.height ?? '0') * k0;
              if (Math.abs(top - (gy + END_GAP)) > 2)
                wrong.push(
                  `${where}: flipped, its stem ends ${Math.round(top - gy)} px from the thing`,
                );
            } else if (by > gy + 19.5)
              wrong.push(`${where}: below the thing by ${Math.round(by - gy)}`);
            // Its label never on a card or a control: while one is in the way, the disc and stem
            // without it (the supervisor: two texts on top of each other look broken).
            const k1 = Number(/scale\(([\d.]+)\)/.exec(m.style.transform!)?.[1] ?? 1);
            const hit = (a: ScreenBox, b: ScreenBox) =>
              a.right > b.left + 0.5 &&
              a.left < b.right - 0.5 &&
              a.bottom > b.top + 0.5 &&
              a.top < b.bottom - 0.5;
            const disc = {
              left: bx - 19 * k1,
              right: bx + 19 * k1,
              top: by - 19 * k1,
              bottom: by + 19 * k1,
            };
            if (ctl.some((b) => hit(disc, b))) wrong.push(`${where}: the disc on a control`);
            const label = m.children.find((c) => c.dataset.part === 'label')!;
            if (label.style.visibility === 'hidden') bare++;
            else {
              const shift = Number(/([\d.-]+)px\)\)/.exec(label.style.transform ?? '')?.[1] ?? 0);
              const lx = bx + shift * k1;
              // Below its thing, the label is under the disc (29 px down, as on the edge).
              const bottom = flipped ? by + 29 * k1 + LABEL_H * k1 : by - LABEL_OFFSET * k1;
              const lb = {
                left: lx - (LABEL_W / 2) * k1,
                right: lx + (LABEL_W / 2) * k1,
                top: bottom - LABEL_H * k1,
                bottom,
              };
              if (keep.some((b) => hit(lb, b)))
                wrong.push(`${where}: its label on a card or control`);
            }
            const stem = m.children.find((c) => c.dataset.part === 'stem');
            if (!flipped && gy - by > 19 + 1 && !(Number.parseFloat(stem?.style.height ?? '0') > 0))
              wrong.push(`${where}: no stem`);
          }
    }
  return { wrong, inView, n, bare, flips };
}

describe('a thing in plain view has its marker on it, never on the edge (#397 blind review)', () => {
  for (const p of PHONES)
    for (const woke of [false, true])
      it(`${p.name}${woke ? ', with the woke card up' : ''}`, () => {
        const { wrong, inView, n, bare, flips } = sweep(p, woke);
        expect(n).toBe(YAWS * PITCHES.length * DISTANCES.length * BEARINGS * RISES.length);
        // Enough of the sweep is in view to mean something.
        expect(inView).toBeGreaterThan(200);
        expect(wrong).toEqual([]);
        // With the woke card up, some markers lose their label for its few seconds; never without.
        // #397 rule 7: under a top card the disc goes below its thing instead (the supervisor's
        // decision), so without the woke card no label is lost, and some are flipped.
        // Where there is no room below either (sideways, the controls low on a short screen), the
        // label gives way, as the decision says.
        // Upright there is room below its thing for every one of them. Sideways, 390 px high, the
        // controls leave none for a few: they give way. With the woke card low between the stick
        // and the buttons (#397), at most a tenth; across the top it was about a quarter.
        if (p.name === 'upright') {
          expect(flips).toBeGreaterThan(0);
          expect(bare).toBe(0);
        } else expect(bare / inView).toBeLessThanOrEqual(woke ? 0.1 : 0.06);
      });
});
