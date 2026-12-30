import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { END_GAP, PingMarkerLayer, type MarkerEntry } from '../src/comms/ping-markers';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * #397 blind review, rule 4: a marker's stem ran down to the thing's ground point, so it ended in
 * the middle of the fire or the pack. With the thing's drawn height in its look, the stem ends at
 * the thing's top; without one, at the ground as before.
 */
const W = 390;
const H = 844;
const SAFE = { top: 47, right: 0, bottom: 34, left: 0 };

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
  const root = layer.root as unknown as FakeElement;
  /** The stem's foot on screen and the thing's projected top and ground, CSS px. */
  const draw = (x: number, z: number, top: number | undefined) => {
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
      look: { icon: 'WAYPOINT', name: 'Camp fire', color: '#ffc45c', who: '', rise: 1.6, top },
    };
    layer.update(cam.camera, player, 0, W, H);
    const m = root.children.find(
      (c) => c.style.display !== 'none' && /translate3d/.test(c.style.transform ?? ''),
    )!;
    expect(m.dataset.edge).not.toBe('true');
    const [, , ys] = /translate3d\(([\d.-]+)px, ([\d.-]+)px, 0\)/.exec(m.style.transform!)!;
    const k = Number(/scale\(([\d.]+)\)/.exec(m.style.transform!)![1]);
    const stem = m.children.find((c) => c.dataset.part === 'stem')!;
    const foot = Number(ys) + 19 * k + Number.parseFloat(stem.style.height ?? '0') * k;
    const at = (y: number) => {
      const p = new Vector3(x, y, z).project(cam.camera);
      return (1 - p.y) * 0.5 * H;
    };
    return { foot, top: at(top ?? 0), ground: at(0) };
  };
  return draw;
}

describe("a marker's stem ends at the thing's top (#397 blind review, rule 4)", () => {
  it('with the thing’s height: at its top, above its ground point', () => {
    const draw = setup();
    for (const [x, z] of [
      [0, -8],
      [2, -12],
      [-3, -20],
    ] as const) {
      const r = draw(x, z, 0.6);
      // #397 rule 7: its end point stops `END_GAP` short of the top, so it never covers the thing.
      expect(Math.abs(r.foot - (r.top - END_GAP)), `${x},${z}`).toBeLessThanOrEqual(2);
      expect(r.foot, `${x},${z}`).toBeLessThan(r.ground - 6);
    }
  });
  it('without it: at the ground point, as before', () => {
    const draw = setup();
    const r = draw(0, -8, undefined);
    expect(Math.abs(r.foot - (r.ground - END_GAP))).toBeLessThanOrEqual(2);
  });
});
