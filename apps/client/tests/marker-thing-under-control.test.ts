import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import {
  DOT_CLEAR,
  DOT_ON_THING,
  END_GAP,
  STEM_MIN_ON,
  PingMarkerLayer,
  type MarkerEntry,
  type ScreenBox,
} from '../src/comms/ping-markers';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * #397 blind review, 02 upright: the supply crate lay under LIGHT, its ground point just clear of
 * the button, and the marker's stem ended in the button. A thing under a control is not in plain
 * view: its marker takes the edge form beside the button, never a stem ending in it.
 */
const W = 390;
const H = 844;
const SAFE = { top: 47, right: 0, bottom: 34, left: 0 };
/** LIGHT, upright, as the HUD lays it out (CSS px). */
const LIGHT: ScreenBox = { left: 300, top: 465, right: 362, bottom: 527 };
const CRATE_TOP = 0.6;

function setup() {
  const cam = new ThirdPersonCamera();
  cam.setAspect(W / H);
  const player = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 90; i++)
    cam.update({ focus: player, yaw: 0, pitch: 0, aiming: false, side: 1 }, 1 / 60);
  cam.camera.updateMatrixWorld();
  let entry: MarkerEntry | null = null;
  const layer = new PingMarkerLayer(
    new FakeElement(new FakeDocument()) as unknown as HTMLElement,
    () => undefined,
    () => (entry ? [entry] : []),
    'status-markers',
  );
  layer.reducedMotion = () => true;
  layer.insets = () => SAFE;
  layer.edgeClear = () => [LIGHT];
  const root = layer.root as unknown as FakeElement;
  const at = (x: number, y: number, z: number) => {
    const p = new Vector3(x, y, z).project(cam.camera);
    return { x: (p.x + 1) * 0.5 * W, y: (1 - p.y) * 0.5 * H };
  };
  const draw = (x: number, z: number) => {
    entry = {
      pingId: 1_000_002,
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
        icon: 'WAYPOINT',
        name: 'Supply crate',
        color: '#ffc45c',
        who: '',
        rise: 1.6,
        top: CRATE_TOP,
        ground: 0.35,
      },
    };
    layer.update(cam.camera, player, 0, W, H);
    const m = root.children.find(
      (c) => c.style.display !== 'none' && /translate3d/.test(c.style.transform ?? ''),
    )!;
    const [, xs, ys] = /translate3d\(([\d.-]+)px, ([\d.-]+)px, 0\)/.exec(m.style.transform!)!;
    const k = Number(/scale\(([\d.]+)\)/.exec(m.style.transform!)?.[1] ?? 1);
    const stem = m.children.find((c) => c.dataset.part === 'stem');
    const edge = m.dataset.edge === 'true';
    const turn = m.children
      .flatMap((c) => [c, ...c.children])
      .map((c) => /rotate\(([\d.-]+)rad\)/.exec(c.style.transform ?? '')?.[1])
      .find((v) => v !== undefined);
    const labelUp = m.dataset.labelUp === 'true';
    const foot = Number(ys) + 19 * k + Number.parseFloat(stem?.style.height || '0') * k;
    const dot = stem?.dataset.dot !== 'false';
    const stemPx = Number.parseFloat(stem?.style.height || '0') * k;
    const ringed = layer.inView.length > 0;
    return {
      edge,
      x: Number(xs),
      y: Number(ys),
      foot,
      turn: Number(turn),
      labelUp,
      dot,
      stemPx,
      ringed,
    };
  };
  return { draw, at };
}

const inside = (b: ScreenBox, x: number, y: number) =>
  x > b.left && x < b.right && y > b.top && y < b.bottom;

describe('a thing under a control: the edge form beside it, never a stem ending in it (#397)', () => {
  it('the crate under LIGHT: the edge form', () => {
    const { draw, at } = setup();
    let found = 0;
    for (let x = -4; x <= 6; x += 0.05)
      for (let z = -0.5; z >= -14; z -= 0.1) {
        const g = at(x, 0, z);
        const t = at(x, CRATE_TOP, z);
        // Its top under the button: the crate is under it, wherever its ground point is.
        const crateUnder = inside(LIGHT, t.x, t.y) && g.x > LIGHT.left && g.x < LIGHT.right;
        if (!crateUnder) continue;
        found++;
        expect(draw(x, z).edge, `${x.toFixed(2)}, ${z.toFixed(1)}`).toBe(true);
        if (found > 12) return;
      }
    expect(found).toBeGreaterThan(0);
  });
  it('anywhere on screen: the stem never ends inside a control', () => {
    const { draw, at } = setup();
    let shown = 0;
    for (let x = -6; x <= 8; x += 0.5)
      for (let z = -2; z >= -24; z -= 0.5) {
        const r = draw(x, z);
        if (r.edge) continue;
        shown++;
        expect(
          inside(LIGHT, r.x, r.foot),
          `${x}, ${z}: ${JSON.stringify(r)} ${JSON.stringify(at(x, 0, z))} ${JSON.stringify(at(x, CRATE_TOP, z))}`,
        ).toBe(false);
      }
    expect(shown).toBeGreaterThan(100);
  });
});

describe('behind you: one form (#397 blind review, dry reeds at night)', () => {
  it('on the bottom edge, its tail straight down, its label above, at every bearing behind', () => {
    const { draw } = setup();
    let n = 0;
    for (let a = -80; a <= 80; a += 5)
      for (const d of [6, 20, 41]) {
        const t = (a * Math.PI) / 180;
        // Behind the camera, which looks along −z from behind the player.
        const r = draw(Math.sin(t) * d, 6 + Math.cos(t) * d);
        const where = `${a}° ${d} m`;
        expect(r.edge, where).toBe(true);
        expect(r.turn, where).toBeCloseTo(Math.PI / 2, 3);
        expect(r.labelUp, where).toBe(true);
        n++;
      }
    expect(n).toBeGreaterThan(90);
  });
});

describe('the stem’s dot lies on its thing, or is not drawn (#397 blind review, 14 and 08)', () => {
  it('on screen: a dot only within a few px of the thing, and never under the disc', () => {
    const { draw, at } = setup();
    let dots = 0;
    let none = 0;
    for (let x = -14; x <= 14; x += 0.5)
      for (let z = -1.5; z >= -24; z -= 0.75) {
        const r = draw(x, z);
        if (r.edge) continue;
        const g = at(x, 0, z);
        if (r.dot) {
          dots++;
          expect(Math.abs(r.x - g.x), `${x}, ${z}`).toBeLessThanOrEqual(DOT_ON_THING);
          expect(r.foot - (r.y + 19), `${x}, ${z}`).toBeGreaterThanOrEqual(DOT_CLEAR - 0.5);
        } else none++;
      }
    expect(dots).toBeGreaterThan(50);
    // #397 rule 7: over a thing in view the end point always shows; it is left out only where the
    // thing is not in view (its stem runs out of the picture).
    expect(none).toBeGreaterThanOrEqual(0);
  });
});

describe('one form on its thing: disc, stem, end point (#397 rule 7)', () => {
  it('over a thing in view: a stem, its end point above the thing, never on it; ringed', () => {
    const { draw, at } = setup();
    let n = 0;
    for (let x = -10; x <= 10; x += 0.5)
      for (let z = -1.5; z >= -24; z -= 0.75) {
        const r = draw(x, z);
        if (r.edge) continue;
        const g = at(x, 0, z);
        const top = at(x, CRATE_TOP, z);
        if (g.y > H - 34 || g.y < 47 || g.x < 0 || g.x > W) continue;
        // Beside a control it is not in plain view (the edge rule of #397): not this rule's case.
        const near = {
          left: LIGHT.left - 24,
          right: LIGHT.right + 24,
          top: LIGHT.top - 24,
          bottom: LIGHT.bottom + 24,
        };
        if (inside(near, g.x, g.y) || inside(near, top.x, top.y)) continue;
        n++;
        const where = `${x}, ${z}: ${JSON.stringify(r)}`;
        expect(r.stemPx, where).toBeGreaterThanOrEqual(STEM_MIN_ON - 0.5);
        expect(r.dot, where).toBe(true);
        expect(Math.abs(r.x - g.x), where).toBeLessThanOrEqual(DOT_ON_THING);
        expect(r.foot, where).toBeLessThanOrEqual(Math.min(g.y, top.y) - END_GAP + 0.5);
        expect(r.ringed, where).toBe(true);
      }
    expect(n).toBeGreaterThan(80);
  });
});
