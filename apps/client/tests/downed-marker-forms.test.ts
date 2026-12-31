import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  arrowOutward,
  BODY_HALF,
  BODY_HEIGHT,
  bodyBox,
  DISC_SPACING,
  FOOT_SHIFT_MAX,
  GROUND_RING_M,
  GROUND_RING_RADIUS,
  RING_CLEAR_MIN,
  RING_EDGE_CLEAR,
  PingMarkerLayer,
  RING_PULSE_RADIUS,
  RING_RADIUS,
  ringClearShare,
  ringMode,
  type MarkerEntry,
  type ScreenBox,
} from '../src/comms/ping-markers';
import { clockText } from '../src/scenes/downed/status-markers';
import { REVIVE_REACH_M } from '../src/scenes/gathering/interaction-targets';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/**
 * #296 round 12: a downed teammate's marker, redesigned. Close by with the body on screen, a ring
 * on the ground round them (no disc, no arrow); farther, a disc lifted clear above the body on a
 * stem; off screen or wholly under a control, a disc on the edge whose arrow is aimed from where
 * the disc ended up. Two teammates never share a disc.
 */

interface Mate {
  id: number;
  x: number;
  z: number;
  ring: number;
  urgent?: boolean;
  whoBeyond?: number;
  whoHidden?: boolean;
}

const downed = (m: Mate): MarkerEntry => ({
  pingId: m.id,
  playerId: `mate-${m.id}`,
  entityId: m.id,
  pingType: 'status.downed',
  x: m.x,
  y: 0,
  z: m.z,
  remainingMs: 0,
  expiresAt: Number.POSITIVE_INFINITY,
  receivedAt: 0,
  look: {
    icon: 'DOWNED',
    name: 'DOWN',
    color: '#e98b8b',
    who: `Mate ${m.id}`,
    ring: m.ring,
    urgent: m.urgent,
    ...(m.whoBeyond !== undefined ? { whoBeyond: m.whoBeyond } : {}),
    ...(m.whoHidden !== undefined ? { whoHidden: m.whoHidden } : {}),
  },
});

/** The two phone shapes the HUD is checked in, with their touch controls (CSS px). */
const PHONES = {
  portrait: {
    w: 390,
    h: 844,
    controls: [
      { left: 20, top: 660, right: 150, bottom: 790 }, // stick
      { left: 250, top: 560, right: 380, bottom: 800 }, // attack cluster
      { left: 300, top: 60, right: 380, bottom: 110 }, // top-right row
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

function setup(phone: { w: number; h: number; controls: readonly ScreenBox[] }, mates: Mate[]) {
  const doc = new FakeDocument();
  const host = new FakeElement(doc);
  const layer = new PingMarkerLayer(
    host as unknown as HTMLElement,
    () => undefined,
    () => mates.map(downed),
    'status-markers',
  );
  layer.reducedMotion = () => true;
  layer.edgeClear = () => phone.controls;
  // The chest a little along the body from its ground point, as the scene gives it.
  layer.anchor = (id) => {
    const m = mates.find((x) => x.id === id);
    return m ? { x: m.x + 0.3, y: 0, z: m.z } : null;
  };
  const camera = new PerspectiveCamera(60, phone.w / phone.h, 0.1, 500);
  const root = layer.root as unknown as FakeElement;
  const marker = (id: number) =>
    root.children.find((c) => c.dataset.layout === 'ring' && c.dataset.pingId === String(id))!;
  return { layer, camera, root, marker };
}

/** The whole screen as a box (the tests' phones have no insets). */
function view(phone: { w: number; h: number }): ScreenBox {
  return { left: 0, top: 0, right: phone.w, bottom: phone.h };
}

/** A third-person camera behind and above `p`, looking the way `yaw` faces (−z at 0). */
function aim(camera: PerspectiveCamera, p: { x: number; z: number }, yaw: number) {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  camera.position.set(p.x - fx * 4, 2.4, p.z - fz * 4);
  camera.lookAt(p.x + fx * 2, 0.8, p.z + fz * 2);
  camera.updateMatrixWorld();
}

const xy = (m: FakeElement) => {
  const [, x, y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px/.exec(m.style.transform!)!;
  return { x: Number(x), y: Number(y) };
};
const arrowAngle = (m: FakeElement) => {
  const arrow = m.children.find((c) => /rotate/.test(c.style.transform ?? ''))!;
  return Number(/rotate\(([\d.-]+)rad/.exec(arrow.style.transform!)![1]);
};
const stemOf = (m: FakeElement) =>
  Number.parseFloat(
    m.children.find((c) => c.style.height !== undefined && c.style.height !== '')!.style.height!,
  );
const overlap = (a: ScreenBox, b: ScreenBox) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Where a world point lands on a w × h screen, and whether it is in front of the camera. */
function screen(camera: PerspectiveCamera, w: number, h: number, x: number, y: number, z: number) {
  const v = new Vector3(x, y, z).project(camera);
  return { x: (v.x + 1) * 0.5 * w, y: (1 - v.y) * 0.5 * h, front: v.z <= 1 };
}

describe('a downed teammate marker (#296 round 12)', () => {
  it('chooses ground ring, stem or edge from distance, the screen and the controls', () => {
    const view = { left: 0, top: 0, right: 400, bottom: 800 };
    const body = { left: 180, top: 300, right: 220, bottom: 320 };
    expect(ringMode(2, body, view, [])).toBe('ground');
    expect(ringMode(GROUND_RING_M + 0.2, body, view, [])).toBe('stem');
    // Held a little past 3 m once on the ground ring.
    expect(ringMode(GROUND_RING_M + 0.2, body, view, [], true)).toBe('ground');
    expect(ringMode(7, body, view, [])).toBe('stem');
    // Behind the camera, off screen, or wholly under a control: the edge.
    expect(ringMode(2, null, view, [])).toBe('edge');
    expect(ringMode(2, { left: 500, top: 0, right: 540, bottom: 20 }, view, [])).toBe('edge');
    expect(ringMode(7, body, view, [{ left: 150, top: 280, right: 250, bottom: 340 }])).toBe(
      'edge',
    );
    // Partly under a control, partly in view: still on the body.
    expect(ringMode(7, body, view, [{ left: 150, top: 280, right: 200, bottom: 340 }])).toBe(
      'stem',
    );
    // Any of the body on screen counts.
    expect(ringMode(2, { left: -30, top: 300, right: 10, bottom: 320 }, view, [])).toBe('ground');
  });

  for (const [name, phone] of Object.entries(PHONES)) {
    it(`${name}: within 3 m, a ring on the ground round the body, no disc and no arrow`, () => {
      const mate = { id: 7, x: 0.8, z: -2.2, ring: 1 };
      const { layer, camera, marker } = setup(phone, [mate]);
      const player = { x: 0, y: 0, z: 0 };
      aim(camera, player, 0);
      layer.update(camera, player, 0, phone.w, phone.h);
      const m = marker(7);
      expect(m.dataset.mode).toBe('ground');
      // The ring is drawn in the 3D scene: the layer says where, round the chest it is given.
      expect(m.dataset.ground).toBe('ring');
      expect(layer.outlines).toEqual([]);
      expect(layer.grounds).toHaveLength(1);
      const g = layer.grounds[0]!;
      expect(g.entityId).toBe(7);
      expect([g.x, g.z]).toEqual([mate.x + 0.3, mate.z]);
      expect(g.left).toBe(1);
      // About a person's size on screen (#296 round 12 review: 1.05 m round the whole body read
      // as a second joystick): its width on screen under the stick's.
      const at = screen(camera, phone.w, phone.h, g.x, 0, g.z);
      const side = screen(camera, phone.w, phone.h, g.x + GROUND_RING_RADIUS, 0, g.z);
      expect(Math.abs(side.x - at.x) * 2).toBeLessThan(130);
      mate.ring = 0.5;
      layer.update(camera, player, 1, phone.w, phone.h);
      expect(layer.grounds[0]!.left).toBe(0.5);
      // Mostly under a control: no ring, the body's outline lit instead.
      // (The ring's nearer half and its sides: the body itself still shows above it.)
      const cover = { left: at.x - 80, top: at.y - 4, right: at.x + 80, bottom: at.y + 60 };
      layer.edgeClear = () => [...phone.controls, cover];
      layer.update(camera, player, 2, phone.w, phone.h);
      expect(m.dataset.mode).toBe('ground');
      expect(m.dataset.ground).toBe('outline');
      expect(layer.grounds).toEqual([]);
      expect(layer.outlines).toEqual([7]);
      const share = ringClearShare(camera, g, view(phone), layer.edgeClear(), phone.w, phone.h);
      expect(share).toBeLessThan(0.5);
      layer.edgeClear = () => phone.controls;
      layer.update(camera, player, 2.5, phone.w, phone.h);
      expect(m.dataset.ground).toBe('ring');
      // Round 12 final set: a ring hugging a control (about a third of it under or by the stick) reads as a
      // second joystick, so even two thirds in the clear lights the outline instead.
      const halfW = Math.abs(side.x - at.x);
      const stick = {
        left: at.x - 300,
        top: at.y - 200,
        right: at.x - 0.6 * halfW,
        bottom: at.y + 200,
      };
      layer.edgeClear = () => [...phone.controls, stick];
      const hugging = ringClearShare(camera, g, view(phone), [stick], phone.w, phone.h);
      expect(hugging).toBeGreaterThan(0.5);
      expect(hugging).toBeLessThan(RING_CLEAR_MIN);
      layer.update(camera, player, 2.6, phone.w, phone.h);
      expect(m.dataset.ground).toBe('outline');
      layer.edgeClear = () => phone.controls;
      layer.update(camera, player, 2.7, phone.w, phone.h);
      expect(m.dataset.ground).toBe('ring');
      // A step out past 3 m does not flicker it; farther, the stem form, and the ring goes.
      mate.z = -(GROUND_RING_M + 0.2);
      mate.x = 0;
      layer.update(camera, player, 3, phone.w, phone.h);
      expect(marker(7).dataset.mode).toBe('ground');
      mate.z = -7;
      layer.update(camera, player, 4, phone.w, phone.h);
      expect(marker(7).dataset.mode).toBe('stem');
      expect(marker(7).dataset.ground).toBeUndefined();
      expect(layer.grounds).toEqual([]);
    });

    it(`${name}: farther, the disc is lifted clear above the body, its foot on the body`, () => {
      const mate = {
        id: 8,
        x: name === 'portrait' ? 1.8 : 3,
        z: name === 'portrait' ? -9 : -7,
        ring: 1,
      };
      const { layer, camera, marker } = setup(phone, [mate]);
      const player = { x: 0, y: 0, z: 0 };
      aim(camera, player, 0);
      layer.update(camera, player, 0, phone.w, phone.h);
      const m = marker(8);
      expect(m.dataset.mode).toBe('stem');
      expect(m.dataset.edge).toBe('false');
      const d = xy(m);
      const top = Math.min(
        ...[-BODY_HALF, BODY_HALF].flatMap((dx) =>
          [-BODY_HALF, BODY_HALF].map(
            (dz) => screen(camera, phone.w, phone.h, mate.x + 0.3 + dx, BODY_HEIGHT, mate.z + dz).y,
          ),
        ),
      );
      // Clear above the body, never on it.
      expect(d.y + RING_RADIUS).toBeLessThan(top);
      // The stem reaches the ground under the body as drawn, its chest (#397 point A).
      const foot = screen(camera, phone.w, phone.h, mate.x + 0.3, 0, mate.z);
      expect(RING_RADIUS + stemOf(m)).toBeCloseTo(foot.y - d.y, 0);
      expect(Math.abs(d.x - foot.x)).toBeLessThan(1);
    });

    it(`${name}: on the edge, the arrow from where the disc ends up passes through the body`, () => {
      const mate = { id: 9, x: 0, z: 0, ring: 1 };
      const { layer, camera, marker } = setup(phone, [mate]);
      const player = { x: 0, y: 0, z: 0 };
      aim(camera, player, 0);
      let edges = 0;
      let slid = 0;
      for (const metres of [5, 9, 18, 40]) {
        for (let deg = 0; deg < 360; deg += 6) {
          const a = (deg * Math.PI) / 180;
          mate.x = Math.sin(a) * metres;
          mate.z = -Math.cos(a) * metres;
          layer.update(camera, player, deg, phone.w, phone.h);
          const m = marker(9);
          if (m.dataset.mode !== 'edge') continue;
          edges++;
          const d = xy(m);
          const where = `${metres} m at ${deg}°`;
          // Whole on screen, and its pulse clear of every control.
          expect(d.x - RING_RADIUS, where).toBeGreaterThanOrEqual(0);
          expect(d.x + RING_RADIUS, where).toBeLessThanOrEqual(phone.w);
          expect(d.y - RING_RADIUS, where).toBeGreaterThanOrEqual(0);
          expect(d.y + RING_RADIUS, where).toBeLessThanOrEqual(phone.h);
          const pulse = {
            left: d.x - RING_PULSE_RADIUS,
            top: d.y - RING_PULSE_RADIUS,
            right: d.x + RING_PULSE_RADIUS,
            bottom: d.y + RING_PULSE_RADIUS,
          };
          for (const c of phone.controls) expect(overlap(pulse, c), `${where} pulse`).toBe(false);
          // A button's width from every control (#397 blind review: among the action buttons).
          const room = {
            left: pulse.left - RING_EDGE_CLEAR + 0.5,
            top: pulse.top - RING_EDGE_CLEAR + 0.5,
            right: pulse.right + RING_EDGE_CLEAR - 0.5,
            bottom: pulse.bottom + RING_EDGE_CLEAR - 0.5,
          };
          // #397 rule 1: the room gives way only where no spot on the edge's line keeps it with
          // the arrow, aimed at the body, pointing out of its side.
          if (phone.controls.some((c) => overlap(room, c))) {
            const t = screen(camera, phone.w, phone.h, mate.x + 0.3, BODY_HEIGHT / 2, mate.z);
            const line = { left: 44, top: 44, right: phone.w - 44, bottom: phone.h - 44 };
            const roomy = (x: number, y: number) => {
              const r = RING_PULSE_RADIUS + RING_EDGE_CLEAR - 0.5;
              const box = { left: x - r, top: y - r, right: x + r, bottom: y + r };
              return !phone.controls.some((c) => overlap(box, c));
            };
            const spots: { x: number; y: number }[] = [];
            for (let x = line.left; x <= line.right; x += 2)
              spots.push({ x, y: line.top }, { x, y: line.bottom });
            for (let y = line.top; y <= line.bottom; y += 2)
              spots.push({ x: line.left, y }, { x: line.right, y });
            const better = spots.some(
              (p) =>
                roomy(p.x, p.y) &&
                arrowOutward(
                  line,
                  p.x,
                  p.y,
                  t.front ? Math.atan2(t.y - p.y, t.x - p.x) : arrowAngle(m),
                ),
            );
            expect(better, `${where} room`).toBe(false);
          }
          const angle = arrowAngle(m);
          // The body as drawn: round its chest, the scene's anchor (#397 point A).
          const centre = screen(camera, phone.w, phone.h, mate.x + 0.3, BODY_HEIGHT / 2, mate.z);
          // The chest as drawn (the scene's anchor): aimed at while it is in the frame (#397 must 3).
          const chest = screen(camera, phone.w, phone.h, mate.x + 0.3, BODY_HEIGHT / 2, mate.z);
          const chestIn =
            chest.front && chest.x >= 0 && chest.x <= phone.w && chest.y >= 0 && chest.y <= phone.h;
          if (centre.front) {
            // In front of the camera (off screen): the line from the disc along the arrow passes
            // within half a body width of the body's own place on screen.
            const l = screen(
              camera,
              phone.w,
              phone.h,
              mate.x + 0.3 - BODY_HALF,
              BODY_HEIGHT / 2,
              mate.z,
            );
            const r = screen(
              camera,
              phone.w,
              phone.h,
              mate.x + 0.3 + BODY_HALF,
              BODY_HEIGHT / 2,
              mate.z,
            );
            const halfWidth = Math.max(4, Math.abs(r.x - l.x) / 2);
            // Cut off at the frame's side with part of it in the frame, it is aimed at that part
            // (#397 blind review, 15 by the fire): the middle of what is in the frame.
            const box = bodyBox(camera, { x: mate.x + 0.3, y: 0, z: mate.z }, phone.w, phone.h);
            let [tx, ty] = [centre.x, centre.y];
            if (chestIn) [tx, ty] = [chest.x, chest.y];
            else if (box) {
              const [mx, my] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
              const part = {
                left: Math.max(box.left, 0),
                right: Math.min(box.right, phone.w),
                top: Math.max(box.top, 0),
                bottom: Math.min(box.bottom, phone.h),
              };
              const out = mx < 0 || mx > phone.w || my < 0 || my > phone.h;
              if (out && part.right > part.left && part.bottom > part.top)
                [tx, ty] = [(part.left + part.right) / 2, (part.top + part.bottom) / 2];
            }
            const vx = tx - d.x;
            const vy = ty - d.y;
            const along = vx * Math.cos(angle) + vy * Math.sin(angle);
            const across = Math.abs(-vx * Math.sin(angle) + vy * Math.cos(angle));
            // With the body's middle under the disc itself (cut off at the side), there is no
            // way for the arrow to point: the disc is on the body.
            if (Math.hypot(vx, vy) <= RING_RADIUS) continue;
            expect(along, `${where} the arrow points toward the body`).toBeGreaterThan(0);
            expect(across, `${where} off the line by`).toBeLessThanOrEqual(halfWidth);
            // A disc slid along the edge (off the controls) aims from its new spot.
            const fromCentre = Math.atan2(centre.y - phone.h / 2, centre.x - phone.w / 2);
            if (
              Math.abs(Math.atan2(Math.sin(angle - fromCentre), Math.cos(angle - fromCentre))) >
              0.05
            )
              slid++;
          } else {
            // Behind the camera: down the screen, toward the side the body is on.
            expect(Math.sin(angle), `${where} behind reads as below`).toBeGreaterThan(0);
            const side = new Vector3(mate.x, 0.25, mate.z).applyMatrix4(
              camera.matrixWorldInverse,
            ).x;
            if (Math.abs(side) > 1) {
              expect(Math.sign(Math.cos(angle)), `${where} toward its side`).toBe(Math.sign(side));
            }
          }
        }
      }
      expect(edges, 'the sweep reached the edge form').toBeGreaterThan(60);
      expect(slid, 'the sweep slid some discs off the controls').toBeGreaterThan(0);
    });

    it(`${name}: two teammates never share a disc; each keeps its own place and time`, () => {
      // Both far off to the right, one just behind the other.
      const a = { id: 11, x: 40, z: -10, ring: 0.9 };
      const b = { id: 12, x: 41, z: -11, ring: 0.3 };
      const { layer, camera, marker } = setup(phone, [a, b]);
      const player = { x: 0, y: 0, z: 0 };
      aim(camera, player, 0);
      layer.update(camera, player, 0, phone.w, phone.h);
      const ma = marker(11);
      const mb = marker(12);
      expect(ma.dataset.mode).toBe('edge');
      expect(mb.dataset.mode).toBe('edge');
      const pa = xy(ma);
      const pb = xy(mb);
      expect(Math.hypot(pa.x - pb.x, pa.y - pb.y)).toBeGreaterThanOrEqual(DISC_SPACING - 0.5);
      // Each its own time.
      expect(ma.dataset.low).toBe('false');
      expect(mb.dataset.low).toBe('false');
      // Red only when urgent (by seconds, with the row at the top), not by the ring's share.
      b.ring = 0.2;
      layer.update(camera, player, 1, phone.w, phone.h);
      expect(marker(12).dataset.low).toBe('false');
      (b as Mate).urgent = true;
      layer.update(camera, player, 2, phone.w, phone.h);
      expect(marker(11).dataset.low).toBe('false');
      expect(marker(12).dataset.low).toBe('true');
    });

    it(`${name}: a body wholly under a control goes to the edge, aimed at it`, () => {
      const mate = { id: 13, x: 0, z: -9, ring: 1 };
      const { layer, camera, marker } = setup(phone, [mate]);
      const player = { x: 0, y: 0, z: 0 };
      aim(camera, player, 0);
      const c = screen(camera, phone.w, phone.h, mate.x + 0.3, BODY_HEIGHT / 2, mate.z);
      layer.edgeClear = () => [
        ...phone.controls,
        { left: c.x - 80, top: c.y - 60, right: c.x + 80, bottom: c.y + 60 },
      ];
      layer.update(camera, player, 0, phone.w, phone.h);
      const m = marker(13);
      expect(m.dataset.mode).toBe('edge');
      const d = xy(m);
      const angle = arrowAngle(m);
      const across = Math.abs(-(c.x - d.x) * Math.sin(angle) + (c.y - d.y) * Math.cos(angle));
      expect(across).toBeLessThan(2);
    });
  }

  it('never lands the foot on the local player: behind them, the stem stands beside them', () => {
    const phone = PHONES.landscape;
    const mate = { id: 14, x: 0, z: -9, ring: 1 };
    const { layer, camera, marker } = setup(phone, [mate]);
    layer.edgeClear = () => [];
    const player = { x: 0, y: 0, z: -4 };
    aim(camera, { x: 0, z: -4 }, 0);
    layer.update(camera, player, 0, phone.w, phone.h);
    const m = marker(14);
    expect(m.dataset.mode).toBe('stem');
    const feet = screen(camera, phone.w, phone.h, 0, 0, -4);
    const head = screen(camera, phone.w, phone.h, 0, 1.8, -4);
    const half = Math.max(18, (feet.y - head.y) * 0.3);
    const d = xy(m);
    expect(d.x - RING_RADIUS >= feet.x + half || d.x + RING_RADIUS <= feet.x - half).toBe(true);
    // Held on that side frame after frame.
    layer.update(camera, player, 16, phone.w, phone.h);
    expect(xy(marker(14)).x).toBeCloseTo(d.x, 0);
  });

  it('never ends its stem on a Hollowed standing in front of the body (#397 must 3)', () => {
    const phone = PHONES.portrait;
    // The friend far ahead; a Hollowed a few metres ahead, on the line to them.
    const mate = { id: 15, x: 0, z: -40, ring: 1 };
    const { layer, camera, marker } = setup(phone, [mate]);
    layer.edgeClear = () => [];
    const player = { x: 1.2, y: 0, z: 0 };
    aim(camera, { x: 0, z: 0 }, 0);
    const foot = screen(camera, phone.w, phone.h, mate.x, 0, mate.z);
    // A Hollowed whose box covers the foot: on the camera-to-body line, 20 m out.
    const t = 20 / 44;
    const hollowed = {
      x: camera.position.x + (mate.x - camera.position.x) * t,
      y: 0,
      z: camera.position.z + (mate.z - camera.position.z) * t,
    };
    layer.update(camera, player, 0, phone.w, phone.h);
    const before = marker(15);
    expect(before.dataset.mode).toBe('stem');
    expect(before.dataset.behind).toBeUndefined();
    layer.standing = () => [hollowed];
    layer.update(camera, player, 16, phone.w, phone.h);
    const m = marker(15);
    const f = screen(camera, phone.w, phone.h, hollowed.x, 0, hollowed.z);
    const h = screen(camera, phone.w, phone.h, hollowed.x, 1.8, hollowed.z);
    // The set-up: the foot lies on the Hollowed's body on screen.
    expect(foot.y).toBeGreaterThan(h.y);
    expect(foot.y).toBeLessThan(f.y);
    // Beside the Hollowed, no stem, its arrow aimed at where the body lies.
    expect(m.dataset.behind).toBe('true');
    const feet = screen(camera, phone.w, phone.h, hollowed.x, 0, hollowed.z);
    const head = screen(camera, phone.w, phone.h, hollowed.x, 1.8, hollowed.z);
    const half = Math.max(18, (feet.y - head.y) * 0.3);
    const d = xy(m);
    expect(d.x - RING_RADIUS >= feet.x + half || d.x + RING_RADIUS <= feet.x - half).toBe(true);
    const a = arrowAngle(m);
    const want = Math.atan2(foot.y - d.y, foot.x - d.x);
    expect(Math.abs(Math.atan2(Math.sin(a - want), Math.cos(a - want)))).toBeLessThan(0.01);
    // A Hollowed behind the body (farther than it) changes nothing: the stem again.
    layer.standing = () => [{ x: 0, y: 0, z: -60 }];
    layer.update(camera, player, 32, phone.w, phone.h);
    expect(marker(15).dataset.behind).toBeUndefined();
  });

  it('never draws a stem longer than the lift over the body, close by (#397: 370 px upright)', () => {
    for (const phone of [PHONES.portrait, PHONES.landscape]) {
      const mate = { id: 16, x: 0, z: -4, ring: 1 };
      const { layer, camera, marker } = setup(phone, [mate]);
      const player = { x: 0, y: 0, z: 0 };
      aim(camera, player, 0);
      let stems = 0;
      let longest = 0;
      for (let metres = 3.2; metres <= 9; metres += 0.2) {
        for (let deg = -30; deg <= 30; deg += 5) {
          const a = (deg * Math.PI) / 180;
          mate.x = Math.sin(a) * metres;
          mate.z = -Math.cos(a) * metres;
          layer.update(camera, player, stems * 16, phone.w, phone.h);
          const m = marker(16);
          if (m.dataset.mode !== 'stem' || m.dataset.behind === 'true') continue;
          stems++;
          longest = Math.max(longest, stemOf(m));
        }
      }
      expect(stems, `${phone.w}: the stem form was drawn`).toBeGreaterThan(20);
      // The spec's bound (downed-marker.spec): a short stem over the body, 120 px more at most.
      expect(longest, `${phone.w}: the longest stem`).toBeLessThanOrEqual(300);
    }
  });

  it('keeps a stem to 150 px unless a control stands over it; never from below the screen (#397)', () => {
    // The supervisor: 300 px is over a third of an upright screen and reads as a line across the
    // picture. A body all round the player, 0.8 to 4 m off: each stem is counted by its length.
    const counts: string[] = [];
    let short = 0;
    let longer = 0;
    for (const phone of [PHONES.portrait, PHONES.landscape]) {
      const mate = { id: 17, x: 0, z: -4, ring: 1 };
      const { layer, camera, marker } = setup(phone, [mate]);
      const player = { x: 0, y: 0, z: 0 };
      aim(camera, player, 0);
      const n = { upTo150: 0, upTo300: 0 };
      let t = 0;
      for (let deg = -150; deg <= 150; deg += 10) {
        for (let metres = 0.8; metres <= 4; metres += 0.2) {
          const a = (deg * Math.PI) / 180;
          mate.x = Math.sin(a) * metres;
          mate.z = -Math.cos(a) * metres;
          layer.update(camera, player, (t += 1000), phone.w, phone.h);
          const m = marker(17);
          if (m.dataset.mode !== 'stem' || m.dataset.behind === 'true') continue;
          const stem = stemOf(m);
          const at = xy(m);
          const foot = at.y + RING_RADIUS + stem;
          const where = `${phone.w}, ${deg}° ${metres.toFixed(1)} m: stem ${stem.toFixed(0)} px`;
          expect(foot, `${where}, its foot on the screen`).toBeLessThanOrEqual(phone.h + 0.5);
          // ...and never on a control (#397: a 278 px stem stood on the stick, up through Crouch).
          const onControl = phone.controls.find(
            (c) => at.x > c.left && at.x < c.right && foot > c.top && foot < c.bottom,
          );
          expect(onControl, `${where}, its foot on no control`).toBeUndefined();
          expect(stem, `${where}, never past 300 px`).toBeLessThanOrEqual(300);
          if (stem <= 150) {
            n.upTo150++;
            continue;
          }
          n.upTo300++;
          // Longer only where a control stands in its column, between the disc and the foot.
          const blocked = phone.controls.some(
            (c) =>
              c.left < at.x + RING_RADIUS &&
              c.right > at.x - RING_RADIUS &&
              c.bottom > at.y &&
              c.top < foot,
          );
          expect(blocked, `${where}, longer only under a control`).toBe(true);
        }
      }
      counts.push(`${phone.w}: ${n.upTo150} up to 150 px, ${n.upTo300} up to 300 px`);
      short += n.upTo150;
      longer += n.upTo300;
    }
    console.log(`stem lengths, a body all round: ${counts.join('; ')}`);
    expect(short, 'the stem form was drawn').toBeGreaterThan(40);
    expect(longer, 'long stems are the exception').toBeLessThan(short / 4);
  });

  for (const [name, phone] of Object.entries(PHONES)) {
    it(`${name}: named past REVIVE's reach, on and off screen; in reach, not (#397)`, () => {
      const player = { x: 0, y: 0, z: 0 };
      const nameOf = (m: FakeElement) =>
        m.children
          .find((c) => c.dataset.part === 'label' || c.children.some((k) => k.textContent))
          ?.children.map((k) => k.textContent)
          .join(' ')
          .trim() ?? '';
      // In reach (1.2 m, in front): the REVIVE button names them; the marker has no words.
      {
        const mate = { id: 3, x: 0.4, z: -1.1, ring: 1, whoBeyond: REVIVE_REACH_M };
        const { layer, camera, marker } = setup(phone, [mate]);
        aim(camera, player, 0);
        layer.update(camera, player, 0, phone.w, phone.h);
        const m = marker(3);
        expect(m.dataset.named).toBe('false');
        expect(nameOf(m)).not.toMatch(/Mate 3/);
      }
      // 2.7 m off to the side, in view: the ground ring, and the name over the lying body (no gap between
      // REVIVE's reach and the stem form); while Use names them, the marker does not.
      {
        const mate = { id: 8, x: 1.0, z: -2.5, ring: 1, whoBeyond: REVIVE_REACH_M };
        const { layer, camera, marker } = setup(phone, [mate]);
        aim(camera, player, 0);
        layer.update(camera, player, 0, phone.w, phone.h);
        const m = marker(8);
        expect(m.dataset.mode).toBe('ground');
        expect(m.dataset.named).toBe('true');
        expect(m.dataset.nameOver).toBe('true');
        expect(nameOf(m)).toMatch(/Mate 8/);
        (mate as Mate).whoHidden = true;
        layer.update(camera, player, 1, phone.w, phone.h);
        expect(m.dataset.named).toBe('false');
        expect(m.dataset.nameOver).toBe('false');
      }
      // 15 m off in the grass, in view: the disc over the body names them, above it, clear.
      {
        const mate = { id: 4, x: 1.5, z: -15, ring: 1, whoBeyond: REVIVE_REACH_M };
        const { layer, camera, marker } = setup(phone, [mate]);
        aim(camera, player, 0);
        layer.update(camera, player, 0, phone.w, phone.h);
        const m = marker(4);
        expect(m.dataset.mode).toBe('stem');
        expect(m.dataset.named).toBe('true');
        expect(m.dataset.nameOver).toBe('true');
        expect(nameOf(m)).toMatch(/Mate 4/);
      }
      // 15 m off behind the camera: the edge disc names them, with the distance.
      {
        const mate = { id: 5, x: 1.5, z: 15, ring: 1, whoBeyond: REVIVE_REACH_M };
        const { layer, camera, marker } = setup(phone, [mate]);
        aim(camera, player, 0);
        layer.update(camera, player, 0, phone.w, phone.h);
        const m = marker(5);
        expect(m.dataset.mode).toBe('edge');
        expect(m.dataset.named).toBe('true');
        expect(m.dataset.far).toBe('true');
        expect(nameOf(m)).toMatch(/Mate 5.*15 m/);
      }
      // 15 m off to the right: the edge disc on the right, its whole label on screen (#397: the
      // name and "19 m" ran off the right edge).
      {
        const mate = { id: 6, x: 15, z: -3, ring: 1, whoBeyond: REVIVE_REACH_M };
        const { layer, camera, marker } = setup(phone, [mate]);
        aim(camera, player, 0);
        layer.update(camera, player, 0, phone.w, phone.h);
        const m = marker(6);
        const label = m.children.find((c) => c.children.some((k) => /Mate 6/.test(k.textContent)))!;
        // In reach and back out: the label measured again, at a real name's width.
        mate.x = 0.4;
        mate.z = -1.1;
        layer.update(camera, player, 1, phone.w, phone.h);
        label.offsetWidth = 150;
        mate.x = 15;
        mate.z = -3;
        layer.update(camera, player, 2, phone.w, phone.h);
        expect(m.dataset.mode).toBe('edge');
        expect(m.dataset.named).toBe('true');
        const { x } = xy(m);
        const shift = Number(
          /calc\(-50% \+ (-?\d+)px\)/.exec(label.style.transform ?? '')?.[1] ?? 0,
        );
        expect(x + shift - 75, 'its left on screen').toBeGreaterThanOrEqual(0);
        expect(x + shift + 75, 'its right on screen').toBeLessThanOrEqual(phone.w);
      }
    });
  }

  it('reads its time as minutes and seconds', () => {
    expect(clockText(562)).toBe('9:22');
    expect(clockText(5)).toBe('0:05');
  });
});

describe('a teammate down close by but cut off at the frame’s side (#397 blind review, rule 5)', () => {
  for (const [name, phone] of Object.entries(PHONES))
    it(`${name}: the edge marker while most of their ring is out of the frame; the ring once in`, () => {
      const player = { x: 0, y: 0, z: 0 };
      let cut = 0;
      let whole = 0;
      // Sideways along lines ahead of the player and between them and the camera, from well
      // inside the frame to past its side; only within the ground ring's reach.
      for (const z of [-1, 0.5, 1.5, 2.2])
        for (let x = 0.2; x <= 4; x += 0.1) {
          if (Math.hypot(x, z) >= GROUND_RING_M) continue;
          const mate = { id: 9, x, z, ring: 1 };
          const { layer, camera, marker } = setup(phone, [mate]);
          aim(camera, player, 0);
          layer.update(camera, player, 0, phone.w, phone.h);
          const m = marker(9);
          const chest = { x: mate.x + 0.3, y: 0, z: mate.z };
          const share = ringClearShare(camera, chest, view(phone), [], phone.w, phone.h);
          const at = `${x.toFixed(1)}, ${z}: ${share}`;
          if (share < 0.5) {
            cut++;
            expect(m.dataset.mode, at).toBe('edge');
            expect(m.style.display, at).not.toBe('none');
          } else if (share === 1) {
            whole++;
            expect(m.dataset.mode, at).toBe('ground');
          }
        }
      expect(cut).toBeGreaterThan(0);
      expect(whole).toBeGreaterThan(0);
    });
});

describe('a teammate faded for the camera: no ring, no outline (#397 blind review)', () => {
  for (const [name, phone] of Object.entries(PHONES))
    it(`${name}: close by and in view but not seen, the disc on its stem; seen again, the ring`, () => {
      const player = { x: 0, y: 0, z: 0 };
      const mate = { id: 9, x: 0.6, z: -1.6, ring: 1 };
      const { layer, camera, marker } = setup(phone, [mate]);
      aim(camera, player, 0);
      let seen = true;
      layer.seen = () => seen;
      layer.update(camera, player, 0, phone.w, phone.h);
      expect(marker(9).dataset.mode).toBe('ground');
      expect(layer.grounds.length + layer.outlines.length).toBe(1);
      seen = false;
      layer.update(camera, player, 1000, phone.w, phone.h);
      // The glass outline and the ring round empty ground both read as a bug.
      expect(marker(9).dataset.mode).not.toBe('ground');
      expect(layer.grounds).toEqual([]);
      expect(layer.outlines).toEqual([]);
      expect(marker(9).style.display).not.toBe('none');
      seen = true;
      layer.update(camera, player, 2000, phone.w, phone.h);
      expect(marker(9).dataset.mode).toBe('ground');
    });

  it('stands a stem on the body as drawn, not on the sim point beside it (#397 point A)', () => {
    // The probe in the stem state: the chest drawn 0.7 m from the sim's point, as a fallen body
    // lies. The dot (the stem's foot) is on the ground under the chest, along the body at most
    // FOOT_SHIFT_MAX; never on the sim's point.
    for (const phone of [PHONES.portrait, PHONES.landscape]) {
      const mate = { id: 18, x: 0, z: -5, ring: 1 };
      const { layer, camera, marker } = setup(phone, [mate]);
      const chestOff = { x: 0.5, z: -0.5 };
      layer.anchor = (id) =>
        id === 18 ? { x: mate.x + chestOff.x, y: 0, z: mate.z + chestOff.z } : null;
      const player = { x: 0, y: 0, z: 0 };
      aim(camera, player, 0);
      let stems = 0;
      for (let deg = -20; deg <= 20; deg += 5) {
        for (let metres = 3.4; metres <= 7; metres += 0.4) {
          const a = (deg * Math.PI) / 180;
          mate.x = Math.sin(a) * metres;
          mate.z = -Math.cos(a) * metres;
          layer.update(camera, player, stems * 1000, phone.w, phone.h);
          const m = marker(18);
          if (m.dataset.mode !== 'stem' || m.dataset.behind === 'true') continue;
          stems++;
          const at = xy(m);
          const foot = { x: at.x, y: at.y + RING_RADIUS + stemOf(m) };
          const chest = screen(
            camera,
            phone.w,
            phone.h,
            mate.x + chestOff.x,
            0,
            mate.z + chestOff.z,
          );
          const sim = screen(camera, phone.w, phone.h, mate.x, 0, mate.z);
          const where = `${phone.w}, ${deg}° ${metres.toFixed(1)} m`;
          expect(
            Math.abs(foot.y - chest.y),
            `${where}: the foot level with the chest`,
          ).toBeLessThan(1);
          expect(
            Math.abs(foot.x - chest.x),
            `${where}: the foot under the chest`,
          ).toBeLessThanOrEqual(FOOT_SHIFT_MAX + 0.5);
          expect(
            Math.hypot(foot.x - sim.x, foot.y - sim.y),
            `${where}: off the sim point`,
          ).toBeGreaterThan(Math.hypot(foot.x - chest.x, foot.y - chest.y));
        }
      }
      expect(stems, `${phone.w}: the stem form was drawn`).toBeGreaterThan(5);
    }
  });
});

describe("a named teammate's edge label never lies across a card or a control (#397)", () => {
  // iPhone 13 sideways, as measured on the join: the clock card (a card), the backpack/MENU row
  // and the touch buttons (controls).
  const clock = { left: 582, top: 24, right: 726, bottom: 86 };
  const topButtons = { left: 582, top: 94, right: 726, bottom: 138 };
  const buttons = [
    { left: 50, top: 178, right: 172, bottom: 300 },
    { left: 642, top: 234, right: 726, bottom: 318 },
    { left: 621, top: 168, right: 673, bottom: 220 },
    { left: 684, top: 170, right: 736, bottom: 222 },
    { left: 12, top: 142, right: 66, bottom: 196 },
  ];
  const over = (a: ScreenBox, b: ScreenBox) =>
    a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;

  it('behind and to the right, sideways: the label gives way rather than cover the clock', () => {
    const phone = { w: 844, h: 390, controls: [clock, topButtons, ...buttons] };
    const player = { x: 0, y: 0, z: 0 };
    // All round, 18 m off: behind and to the right, the right edge has room for the disc between
    // MENU and the buttons but not for its label.
    for (let k = 0; k < 72; k++) {
      const x = Math.sin((k / 72) * Math.PI * 2) * 18;
      const z = Math.cos((k / 72) * Math.PI * 2) * 18;
      const mate = { id: 9, x: 0.4, z: -1.1, ring: 1, whoBeyond: REVIVE_REACH_M };
      const { layer, camera, marker } = setup(phone, [mate]);
      layer.cardClear = () => [clock];
      aim(camera, player, 0);
      layer.update(camera, player, 0, phone.w, phone.h);
      const m = marker(9);
      const label = m.children.find((c) => c.dataset.part === 'label')!;
      label.offsetWidth = 150;
      mate.x = x;
      mate.z = z;
      layer.update(camera, player, 1, phone.w, phone.h);
      if (m.dataset.mode !== 'edge') continue;
      const at = xy(m);
      for (const c of [topButtons, ...buttons])
        expect(
          over({ left: at.x - 22, right: at.x + 22, top: at.y - 22, bottom: at.y + 22 }, c),
        ).toBe(false);
      if (m.dataset.labelOff === 'true') continue;
      const shift = Number(/calc\(-50% \+ (-?\d+)px\)/.exec(label.style.transform ?? '')?.[1] ?? 0);
      const box = {
        left: at.x + shift - 75,
        right: at.x + shift + 75,
        top: at.y + 22,
        bottom: at.y + 40,
      };
      for (const c of phone.controls) expect(over(box, c), `label at bearing ${k}`).toBe(false);
    }
  });

  it('never on or under a card: the disc keeps to the edge of the free picture (27 sideways)', () => {
    // As measured on the 27 frame (b16, CSS px): the clock card, the backpack and MENU row, the
    // rescue row, the health card, then the buttons.
    const clock27 = { left: 677, top: 25, right: 819, bottom: 85 };
    const row27 = { left: 692, top: 95, right: 819, bottom: 137 };
    const cards27 = [
      clock27,
      { left: 200, top: 25, right: 545, bottom: 85 },
      { left: 16, top: 25, right: 178, bottom: 85 },
    ];
    const buttons27 = [
      { left: 653, top: 225, right: 704, bottom: 275 },
      { left: 779, top: 219, right: 829, bottom: 269 },
      { left: 739, top: 285, right: 817, bottom: 363 },
      { left: 12, top: 191, right: 65, bottom: 243 },
      { left: 50, top: 225, right: 172, bottom: 347 },
    ];
    const phone = { w: 844, h: 390, controls: [...cards27, row27, ...buttons27] };
    const player = { x: 0, y: 0, z: 0 };
    const hits: number[] = [];
    for (let k = 0; k < 72; k++) {
      const mate = { id: 9, x: 0.4, z: -1.1, ring: 1, whoBeyond: REVIVE_REACH_M };
      const { layer, camera, marker } = setup(phone, [mate]);
      layer.cardClear = () => cards27;
      aim(camera, player, 0);
      layer.update(camera, player, 0, phone.w, phone.h);
      const m = marker(9);
      mate.x = Math.sin((k / 72) * Math.PI * 2) * 18;
      mate.z = Math.cos((k / 72) * Math.PI * 2) * 18;
      layer.update(camera, player, 1, phone.w, phone.h);
      if (m.dataset.mode !== 'edge') continue;
      const at = xy(m);
      const d = { left: at.x - 22, right: at.x + 22, top: at.y - 22, bottom: at.y + 22 };
      if (phone.controls.some((c) => over(d, c))) hits.push(k);
    }
    expect(hits).toEqual([]);
  });
});

describe('an edge label is whole on screen with its distance, measured from its real text (#397)', () => {
  /** All the text under `e`, as drawn. */
  const textOf = (e: FakeElement): string =>
    e.textContent + e.children.map((c) => textOf(c as FakeElement)).join('');
  const names = ['Bea', 'Wilhelmina J', 'Bartholomew Featherstone'];
  for (const [phoneName, phone] of Object.entries(PHONES)) {
    for (const who of names) {
      for (const side of [1, -1]) {
        it(`${phoneName}, ${who.length} letters, ${side > 0 ? 'right' : 'left'} edge`, () => {
          const mate = { id: 5, x: 0, z: -15, ring: 1, whoBeyond: REVIVE_REACH_M };
          const doc = new FakeDocument();
          const host = new FakeElement(doc);
          const entry = (): MarkerEntry => {
            const d = downed(mate);
            return { ...d, look: { ...d.look!, who } };
          };
          const layer = new PingMarkerLayer(
            host as unknown as HTMLElement,
            () => undefined,
            () => [entry()],
            'status-markers',
          );
          layer.reducedMotion = () => true;
          layer.edgeClear = () => [];
          layer.anchor = () => ({ x: mate.x + 0.3, y: 0, z: mate.z });
          const camera = new PerspectiveCamera(60, phone.w / phone.h, 0.1, 500);
          const root = layer.root as unknown as FakeElement;
          const player = { x: 0, y: 0, z: 0 };
          aim(camera, player, 0);
          // First seen in view: named over its disc, with no distance in the label.
          layer.update(camera, player, 0, phone.w, phone.h);
          const m = root.children.find((c) => c.dataset.layout === 'ring')!;
          const label = m.children.find((c) => c.dataset.part === 'label')!;
          // 7 px a letter and 20 px of padding: the width of what the label says now.
          Object.defineProperty(label, 'offsetWidth', { get: () => textOf(label).length * 7 + 20 });
          layer.update(camera, player, 1, phone.w, phone.h);
          // Then off the side, 15 m away.
          mate.x = side * 15;
          mate.z = 2;
          for (let t = 2; t < 6; t++) layer.update(camera, player, t, phone.w, phone.h);
          expect(m.dataset.mode).toBe('edge');
          expect(textOf(label)).toMatch(/\d+ m/);
          if (m.dataset.labelOff === 'true') return;
          const at = xy(m);
          const shift = Number(
            /calc\(-50% \+ (-?\d+)px\)/.exec(label.style.transform ?? '')?.[1] ?? 0,
          );
          const half = (textOf(label).length * 7 + 20) / 2;
          expect(at.x + shift - half, 'left end').toBeGreaterThanOrEqual(8);
          expect(at.x + shift + half, 'right end').toBeLessThanOrEqual(phone.w - 8);
        });
      }
    }
  }
});

describe('an edge label first measured while not laid out (#397, 10 and 20 upright)', () => {
  const textOf = (e: FakeElement): string =>
    e.textContent + e.children.map((c) => textOf(c as FakeElement)).join('');
  for (const [phoneName, phone] of Object.entries(PHONES)) {
    it(`${phoneName}: a width of 0 is not kept; the label is whole once it has its size`, () => {
      // Off the right side from the first frame, at a distance that never changes.
      const mate = { id: 6, x: 30, z: 4, ring: 1, whoBeyond: REVIVE_REACH_M };
      const doc = new FakeDocument();
      const host = new FakeElement(doc);
      const layer = new PingMarkerLayer(
        host as unknown as HTMLElement,
        () => undefined,
        () => {
          const d = downed(mate);
          return [{ ...d, look: { ...d.look!, who: 'Sparring teen' } }];
        },
        'status-markers',
      );
      layer.reducedMotion = () => true;
      layer.edgeClear = () => [];
      layer.anchor = () => ({ x: mate.x + 0.3, y: 0, z: mate.z });
      const camera = new PerspectiveCamera(60, phone.w / phone.h, 0.1, 500);
      const root = layer.root as unknown as FakeElement;
      const player = { x: 0, y: 0, z: 0 };
      aim(camera, player, 0);
      let laidOut = false;
      // The first frames: the label has no size yet (not laid out), as in the game's first frames.
      const hook = () => {
        const m = root.children.find((c) => c.dataset.layout === 'ring');
        const label = m?.children.find((c) => c.dataset.part === 'label');
        if (label && !Object.getOwnPropertyDescriptor(label, 'offsetWidth')?.get)
          Object.defineProperty(label, 'offsetWidth', {
            get: () => (laidOut ? textOf(label).length * 7 + 20 : 0),
          });
      };
      layer.update(camera, player, 0, phone.w, phone.h);
      hook();
      layer.update(camera, player, 1, phone.w, phone.h);
      laidOut = true;
      for (let t = 2; t < 5; t++) layer.update(camera, player, t, phone.w, phone.h);
      const m = root.children.find((c) => c.dataset.layout === 'ring')!;
      const label = m.children.find((c) => c.dataset.part === 'label')!;
      expect(m.dataset.mode).toBe('edge');
      expect(textOf(label)).toMatch(/Sparring teen.*\d+ m/);
      const at = xy(m);
      const shift = Number(/calc\(-50% \+ (-?\d+)px\)/.exec(label.style.transform ?? '')?.[1] ?? 0);
      const half = (textOf(label).length * 7 + 20) / 2;
      expect(at.x + shift + half, 'right end').toBeLessThanOrEqual(phone.w - 8);
      expect(at.x + shift - half, 'left end').toBeGreaterThanOrEqual(8);
    });
  }
});
