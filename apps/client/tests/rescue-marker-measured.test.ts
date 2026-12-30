import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  BODY_HEIGHT,
  bodyBox,
  PingMarkerLayer,
  RING_RADIUS,
  type MarkerEntry,
  type ScreenBox,
} from '../src/comms/ping-markers';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/**
 * #397 blind review of 2ec8df25, must 3, measured: the rescue marker points at the fallen friend,
 * and never stands on a character. The scenes are the ones the review and the re-shoot of
 * 7276d4ba showed wrong, as a debug build of the game gave them (camera, the body's ground point
 * and drawn chest, the characters standing, the controls drawn):
 * - 15 by the fire, sideways: the friend down 1 m away, cut off at the bottom; the disc's tip
 *   pointed left, at the fire, the body lying to its right (the box round the ground point lay
 *   half a metre off the drawn body).
 * - 10 and 20, upright: the friend 47 m away, off the right edge; the edge disc stood on a
 *   Hollowed by LIGHT, its tip on the Hollowed's chest.
 */

type V = { x: number; y: number; z: number };
interface Scene {
  w: number;
  h: number;
  insets: { top: number; right: number; bottom: number; left: number };
  camWorld: number[];
  proj: number[];
  player: V;
  at: V;
  chest: V;
  standing: V[];
  controls: ScreenBox[];
}

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});

const FIRE_SIDEWAYS: Scene = {
  w: 844,
  h: 390,
  insets: { top: 0, right: 47, bottom: 21, left: 47 },
  camWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2.6, 1.62, 3.4, 1],
  proj: [0.72533, 0, 0, 0, 0, 1.56969, 0, 0, 0, 0, -1.00056, -1, 0, 0, -0.10003, 0],
  player: { x: 2, y: 0.02, z: 0 },
  at: { x: 1.6171875, y: 0.01953125, z: 1.17578125 },
  chest: { x: 1.632542, y: 0, z: 0.707508 },
  standing: [
    { x: 3.19921875, y: 0.05078125, z: -1.19921875 },
    { x: 1.69921875, y: 0.05078125, z: -1.05078125 },
    { x: 2.66796875, y: 0.05078125, z: 1.17578125 },
  ],
  controls: [
    box(50, 226, 172, 348), // stick
    box(736, 282, 820, 366), // attack
    box(715.4, 215.8, 767.4, 267.8), // revive
    box(778, 218.1, 830, 270.1), // jump
    box(669, 295, 727, 353), // dodge
    box(608, 279, 660, 331), // block
    box(12, 190, 66, 244), // crouch
    box(653, 224, 705, 276), // light
  ],
};

const FIGHT_UPRIGHT: Scene = {
  w: 390,
  h: 844,
  insets: { top: 47, right: 0, bottom: 34, left: 0 },
  camWorld: [
    1, 0, 0, 0, 0, 0.99027, -0.13917, 0, 0, 0.13917, 0.99027, 0, -36.34665, 3.20998, 32.84435, 1,
  ],
  proj: [2.87186, 0, 0, 0, 0, 1.32704, 0, 0, 0, -0.13948, -1.00056, -1, 0, 0, -0.10003, 0],
  player: { x: -36.646648, y: 0.048751, z: 28.186934 },
  at: { x: 1.6171875, y: 0.01953125, z: 1.17578125 },
  chest: { x: 1.632542, y: 0, z: 0.707508 },
  standing: [
    { x: -35.447265625, y: 0.080078125, z: 26.986328125 },
    { x: -36.947265625, y: 0.080078125, z: 27.13671875 },
    { x: 2.66796875, y: 0.05078125, z: 1.17578125 },
  ],
  controls: [
    box(28, 708, 142, 822), // stick
    box(286, 718, 370, 802), // attack
    box(302, 522, 354, 574), // gather
    box(303, 585, 353, 635), // jump
    box(229.4, 694.4, 285.4, 750.4), // dodge
    box(301, 653, 355, 707), // block
    box(12, 653.3, 66, 707.3), // crouch
    box(304, 464, 352, 512), // light
  ],
};

const friend = (at: V): MarkerEntry => ({
  pingId: 3,
  playerId: 'teen',
  entityId: 3,
  pingType: 'status.downed',
  x: at.x,
  y: at.y,
  z: at.z,
  remainingMs: 0,
  expiresAt: Number.POSITIVE_INFINITY,
  receivedAt: 0,
  look: { icon: 'DOWNED', name: 'DOWN', color: '#e98b8b', who: 'Sparring teen', ring: 0.9 },
});

function cameraOf(s: Scene): PerspectiveCamera {
  const camera = new PerspectiveCamera();
  camera.matrixAutoUpdate = false;
  camera.matrix.fromArray(s.camWorld);
  camera.updateMatrixWorld(true);
  camera.projectionMatrix.fromArray(s.proj);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return camera;
}

function screen(camera: PerspectiveCamera, s: Scene, p: V) {
  const v = new Vector3(p.x, p.y, p.z).project(camera);
  return { x: (v.x + 1) * 0.5 * s.w, y: (1 - v.y) * 0.5 * s.h, front: v.z <= 1 };
}

/** A standing character's box on screen, as the marker layer reckons it (1.8 m tall). */
function personBox(camera: PerspectiveCamera, s: Scene, p: V): ScreenBox {
  const feet = screen(camera, s, p);
  const head = screen(camera, s, { x: p.x, y: p.y + 1.8, z: p.z });
  const half = Math.max(18, (feet.y - head.y) * 0.3);
  return box(feet.x - half, head.y, feet.x + half, feet.y);
}

/** The point on the ground (y = 0) under a screen point. */
function groundUnder(camera: PerspectiveCamera, s: Scene, x: number, y: number): V {
  const near = new Vector3((x / s.w) * 2 - 1, 1 - (y / s.h) * 2, -1).unproject(camera);
  const far = new Vector3((x / s.w) * 2 - 1, 1 - (y / s.h) * 2, 1).unproject(camera);
  const t = near.y / (near.y - far.y);
  return { x: near.x + (far.x - near.x) * t, y: 0, z: near.z + (far.z - near.z) * t };
}

function place(s: Scene, standing: V[]) {
  const camera = cameraOf(s);
  const doc = new FakeDocument();
  const host = new FakeElement(doc);
  const layer = new PingMarkerLayer(
    host as unknown as HTMLElement,
    () => undefined,
    () => [friend(s.at)],
    'status-markers',
  );
  layer.reducedMotion = () => true;
  layer.insets = () => s.insets;
  layer.edgeClear = () => s.controls;
  layer.anchor = () => s.chest;
  layer.standing = () => standing;
  layer.update(camera, s.player, 0, s.w, s.h);
  const root = layer.root as unknown as FakeElement;
  const m = root.children.find((c) => c.dataset.layout === 'ring')!;
  const [, x, y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px/.exec(m.style.transform!)!;
  const arrow = m.children.find((c) => /rotate/.test(c.style.transform ?? ''));
  const angle = arrow ? Number(/rotate\(([\d.-]+)rad/.exec(arrow.style.transform!)![1]) : null;
  return { camera, mode: m.dataset.mode, disc: { x: Number(x), y: Number(y) }, angle };
}

const discBox = (d: { x: number; y: number }) =>
  box(d.x - RING_RADIUS, d.y - RING_RADIUS, d.x + RING_RADIUS, d.y + RING_RADIUS);
const overlap = (a: ScreenBox, b: ScreenBox) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

describe('the rescue marker, measured in the scenes the review showed (#397 must 3)', () => {
  it('15 by the fire, sideways: the tip points at the body as drawn', () => {
    const s = FIRE_SIDEWAYS;
    const got = place(s, s.standing);
    expect(got.angle, 'the disc has an arrow').not.toBeNull();
    // The body as drawn: its chest (the scene's anchor), in the frame here, with the box round it
    // for its width.
    const c = screen(got.camera, s, { x: s.chest.x, y: s.chest.y + BODY_HEIGHT / 2, z: s.chest.z });
    expect(c.x > s.insets.left && c.x < s.w - s.insets.right && c.y < s.h - s.insets.bottom).toBe(
      true,
    );
    const b = bodyBox(got.camera, s.chest, s.w, s.h)!;
    const part = box(
      Math.max(b.left, s.insets.left),
      Math.max(b.top, s.insets.top),
      Math.min(b.right, s.w - s.insets.right),
      Math.min(b.bottom, s.h - s.insets.bottom),
    );
    const [tx, ty] = [c.x, c.y];
    const vx = tx - got.disc.x;
    const vy = ty - got.disc.y;
    const along = vx * Math.cos(got.angle!) + vy * Math.sin(got.angle!);
    const across = Math.abs(-vx * Math.sin(got.angle!) + vy * Math.cos(got.angle!));
    const where = `disc ${JSON.stringify(got.disc)}, body ${JSON.stringify(part)}`;
    // On 7276d4ba: along −8 px (pointing away, at the fire), across 66 px.
    expect(along, `${where}: the tip points toward the body, px`).toBeGreaterThan(0);
    expect(
      across,
      `${where}: the line from the tip passes over the body, px off`,
    ).toBeLessThanOrEqual((part.right - part.left) / 2);
    // And it stands on none of the characters standing round it.
    for (const p of s.standing)
      expect(overlap(discBox(got.disc), personBox(got.camera, s, p)), where).toBe(false);
  });

  it('10 and 20, upright: the edge disc stands on no Hollowed, whatever stands where', () => {
    const s = FIGHT_UPRIGHT;
    // Where the disc goes with nobody near it.
    const alone = place(s, s.standing);
    expect(alone.mode).toBe('edge');
    // A Hollowed standing there, the disc over its chest, as by LIGHT in the review's frames.
    const camera = cameraOf(s);
    const under = groundUnder(camera, s, alone.disc.x, alone.disc.y + 60);
    const standing = [...s.standing, under];
    const hollowed = personBox(camera, s, under);
    expect(overlap(discBox(alone.disc), hollowed), 'the set-up: the spot is on the Hollowed').toBe(
      true,
    );
    const got = place(s, standing);
    for (const p of standing) {
      const pb = personBox(got.camera, s, p);
      expect(
        overlap(discBox(got.disc), pb),
        `disc ${JSON.stringify(got.disc)} on a character ${JSON.stringify(pb)}`,
      ).toBe(false);
    }
    // Still on the edge toward the friend, off the right: its arrow points right.
    expect(got.mode).toBe('edge');
    expect(Math.cos(got.angle!)).toBeGreaterThan(0.5);
  });
});
