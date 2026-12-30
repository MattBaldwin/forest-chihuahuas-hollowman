import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { PingMarkerLayer, type MarkerEntry } from '../src/comms/ping-markers';
import { END_GAP, STEM_MIN_ON } from '../src/comms/ping-markers';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * A marker on screen and a HUD card (#393, the supervisor: the card after waking hid the top of
 * "YOUR PACK 12 m"): the marker moves down to just below the card, never under it.
 */
const pack: MarkerEntry = {
  pingId: 1_000_001,
  playerId: '',
  entityId: null,
  pingType: 'status.pack',
  x: 0,
  y: 0,
  z: -12,
  remainingMs: 0,
  expiresAt: Number.POSITIVE_INFINITY,
  receivedAt: 0,
  look: { icon: 'WAYPOINT', name: 'Your pack', color: '#ffc45c', who: '', rise: 1.6 },
};

function place(cards: { left: number; top: number; right: number; bottom: number }[]) {
  const doc = new FakeDocument();
  const host = new FakeElement(doc);
  const layer = new PingMarkerLayer(
    host as unknown as HTMLElement,
    () => undefined,
    () => [pack],
    'status-markers',
  );
  layer.reducedMotion = () => true;
  layer.cardClear = () => cards;
  const camera = new PerspectiveCamera(60, 390 / 844, 0.1, 500);
  camera.position.set(0, 1.6, 0);
  camera.lookAt(0, 1.6, -12);
  camera.updateMatrixWorld();
  layer.update(camera, { x: 0, y: 0, z: 0 }, 0, 390, 844);
  const root = layer.root as unknown as FakeElement;
  const m = root.children.find((c) => /translate3d/.test(c.style.transform ?? ''))!;
  const [, , y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px/.exec(m.style.transform!)!;
  return Number(y);
}

describe('a marker on screen keeps out from under the HUD cards', () => {
  it('moves down to just below a card it would sit under', () => {
    const free = place([]);
    const card = { left: 20, top: free - 120, right: 370, bottom: free + 30 };
    const moved = place([card]);
    // Down, toward the thing, as far as a stem over it allows (#397 rule 7: never a disc on its
    // thing with no stem). Here the card reaches lower than that: the label gives way to the
    // card rather than the disc covering the pack (asked of the supervisor).
    expect(moved).toBeGreaterThan(free);
    const gy = 422 + (1.6 / 12) * (422 / Math.tan(Math.PI / 6));
    expect(moved).toBeLessThanOrEqual(gy - END_GAP - STEM_MIN_ON - 19 + 0.5);
  });

  it('stays on what it marks when no card is in the way', () => {
    const free = place([]);
    expect(place([{ left: 0, top: 0, right: 40, bottom: 40 }])).toBe(free);
  });
});
