import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PingMarkerLayer, type MarkerEntry } from '../src/comms/ping-markers';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * A marker on the screen's edge and the local player (#393, the 16 HUD states upright: the crate's
 * marker on the left edge laid its label across the player's pack). The slide along the edge keeps
 * clear of the player's body as it does of the buttons.
 */
const W = 390;
const H = 844;
const crate: MarkerEntry = {
  pingId: 1_000_002,
  playerId: '',
  entityId: null,
  pingType: 'status.guide',
  x: -40,
  y: 0,
  z: 2,
  remainingMs: 0,
  expiresAt: Number.POSITIVE_INFINITY,
  receivedAt: 0,
  look: { icon: 'WAYPOINT', name: 'Supply crate', color: '#ffc45c', who: '', rise: 1.6 },
};

function setup() {
  const camera = new PerspectiveCamera(60, W / H, 0.1, 500);
  camera.position.set(0, 2.2, 4);
  camera.lookAt(0, 1, -4);
  camera.updateMatrixWorld();
  return camera;
}

/** Where the marker's disc is drawn (its centre, CSS px). */
function disc(player: { x: number; y: number; z: number }) {
  const doc = new FakeDocument();
  const host = new FakeElement(doc);
  const layer = new PingMarkerLayer(
    host as unknown as HTMLElement,
    () => undefined,
    () => [crate],
    'status-markers',
  );
  layer.reducedMotion = () => true;
  layer.update(setup(), player, 0, W, H);
  const root = layer.root as unknown as FakeElement;
  const m = root.children.find((c) => /translate3d/.test(c.style.transform ?? ''))!;
  const [, x, y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px/.exec(m.style.transform!)!;
  return { x: Number(x), y: Number(y) };
}

/** The player's body on screen, as the layer reckons it (head to feet, 0.3 of its height each side). */
function body(player: { x: number; y: number; z: number }) {
  const camera = setup();
  const f = new Vector3(player.x, player.y, player.z).project(camera);
  const h = new Vector3(player.x, player.y + 1.7, player.z).project(camera);
  const px = (f.x + 1) * 0.5 * W;
  const fy = (1 - f.y) * 0.5 * H;
  const hy = (1 - h.y) * 0.5 * H;
  const half = Math.max(18, (fy - hy) * 0.3);
  return { left: px - half, right: px + half, top: hy, bottom: fy };
}

describe('a marker on the edge keeps clear of the local player', () => {
  it('slides off the player standing at the left edge', () => {
    // Far to the left of the view, at the player's height on screen: the edge spot is on them.
    const player = { x: -1.4, y: 0, z: -1 };
    const b = body(player);
    expect(b.left, 'the player stands against the left edge').toBeLessThan(40);
    const away = disc({ x: 30, y: 0, z: 1 });
    expect(away.x, 'on the left edge').toBeLessThan(60);
    const at = disc(player);
    const half = 30;
    const over =
      at.x + half > b.left &&
      at.x - half < b.right &&
      at.y + half > b.top &&
      at.y - half < b.bottom;
    expect({ at, body: b, over }).toMatchObject({ over: false });
  });
});
