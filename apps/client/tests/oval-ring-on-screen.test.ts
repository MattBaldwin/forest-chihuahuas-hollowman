import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { projectGroundRing } from '../src/scenes/gathering/ring-on-screen';
import { RING_OUTER } from '../src/scenes/gathering/target-marker';

/**
 * #397 blind review of 6b8eaa8b, point 4: a fallen log's ring is an oval. Its box on screen is
 * that oval's, so the label's tip (placed against the box's top) lands by the log, not 35 px over
 * it where the circle round the log's length would reach.
 */
describe('an oval ring on screen', () => {
  const width = 390;
  const height = 664;
  const camera = new PerspectiveCamera(60, width / height, 0.1, 200);
  camera.position.set(0, 2.2, 4);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld();
  const y = (p: Vector3) => ((1 - p.clone().project(camera).y) / 2) * height;
  // A log 3 m long lying across the view, 0.3 m either side, 2 m ahead.
  const log = { x: 0, y: 0, z: -2, radius: 1.5, oval: { dx: 1, dz: 0, along: 1.5, across: 0.3 } };

  it('its top is the far edge of the oval, not of the circle round it', () => {
    const r = projectGroundRing(log, camera, width, height, { x: 0, y: 0, rx: 0, ry: 0 })!;
    const far = y(new Vector3(0, 0, -2 - 0.3 - RING_OUTER));
    const near = y(new Vector3(0, 0, -2 + 0.3 + RING_OUTER));
    expect(r.y - r.ry).toBeCloseTo(far, 0);
    expect(r.y + r.ry).toBeCloseTo(near, 0);
    const circleTop = y(new Vector3(0, 0, -2 - 1.5 - RING_OUTER));
    expect(far - circleTop).toBeGreaterThan(20);
  });

  it('as wide as the log drawn', () => {
    const r = projectGroundRing(log, camera, width, height, { x: 0, y: 0, rx: 0, ry: 0 })!;
    const end = new Vector3(1.5 + RING_OUTER, 0, -2).project(camera);
    expect(r.x).toBeCloseTo(width / 2, 0);
    // Its nearest points are a little nearer the camera than the end, so a little wider.
    expect(r.rx).toBeGreaterThanOrEqual(((end.x + 1) / 2) * width - width / 2 - 0.5);
  });

  it('a round ring: top at its far side, bottom at its near side (perspective draws the far half smaller)', () => {
    const round = { x: 0, y: 0, z: -2, radius: 1.5 };
    const r = projectGroundRing(round, camera, width, height, { x: 0, y: 0, rx: 0, ry: 0 })!;
    const far = y(new Vector3(0, 0, -2 - 1.5 - RING_OUTER));
    const near = y(new Vector3(0, 0, -2 + 1.5 + RING_OUTER));
    expect(r.y - r.ry).toBeCloseTo(far, 0);
    expect(r.y + r.ry).toBeCloseTo(near, 0);
    const centre = y(new Vector3(0, 0, -2));
    // The old box mirrored the near half: its top that far over the centre, well above the far side.
    expect(far - (centre - (near - centre))).toBeGreaterThan(20);
  });

  it('on a slope, its line stands on the ground under it, as drawn (#397 blind review of 8bf8fb88, should 5)', () => {
    // The ground rising 0.3 m per metre away from the camera: the ring's far side is drawn higher
    // than the log's own height, and the box (the tag's tip goes over its top) must follow it.
    const slope = (_x: number, z: number) => (-2 - z) * 0.3;
    const flat = projectGroundRing(log, camera, width, height, { x: 0, y: 0, rx: 0, ry: 0 })!;
    const flatTop = flat.y - flat.ry;
    const r = projectGroundRing(log, camera, width, height, { x: 0, y: 0, rx: 0, ry: 0 }, slope)!;
    const farZ = -2 - 0.3 - RING_OUTER;
    expect(r.y - r.ry).toBeCloseTo(y(new Vector3(0, slope(0, farZ), farZ)), 0);
    expect(flatTop - (r.y - r.ry)).toBeGreaterThan(5);
  });
});
