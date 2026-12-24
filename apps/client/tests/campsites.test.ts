import { PoiPartType } from '@fch/content';
import { BODY_FRAMES } from '@fch/protocol';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { bakeFigure } from '../src/characters/still-figure';
import { HOLLOWED_STAND_IN } from '../src/characters/stand-ins';
import type { LoadedPlayerRigs } from '../src/characters/rig-loader';
import { gameContent } from '../src/content';
import { BATCH_MAX_VERTICES } from '../src/scenes/flora/sites-view';
import { buildPlaceholderGeometry } from '../src/scenes/flora/prop-geometry';
import { loadRealRig } from './fixtures/real-rig';

/** #259: what stands in a campsite is grounded, and its people are the real player body. */
const parts = gameContent().all(PoiPartType);
const campsite = parts.filter((p) => p.groups.includes('hollowed-campsite'));

describe('campsite props', () => {
  it.each(campsite.map((p) => [String(p.id), p] as const))('%s stands on the ground', (_, p) => {
    const g = buildPlaceholderGeometry(p.placeholder);
    for (const name of ['position', 'normal', 'color'])
      for (const v of g.getAttribute(name).array)
        if (!Number.isFinite(v)) throw new Error(`${name}: not finite`);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeLessThan(0.05);
    // Cheap enough for a phone to draw a ring's worth, or else drawn one by one.
    expect(g.attributes.position!.count).toBeLessThan(60_000);
  });
});

describe('baked figures', async () => {
  const rigs = Object.fromEntries(
    await Promise.all(BODY_FRAMES.map(async (f) => [f, await loadRealRig(f)])),
  ) as LoadedPlayerRigs;

  it('sits slumped on the ground with the face turned down', () => {
    const body = bakeFigure(rigs, HOLLOWED_STAND_IN, { pose: 'SITTING', at: [0, 0, 0], yaw: 0 });
    body.computeBoundingBox();
    const { min, max } = body.boundingBox!;
    expect(min.y).toBeCloseTo(-0.02, 3);
    expect(max.y).toBeGreaterThan(0.45);
    expect(max.y).toBeLessThan(1);
    // Legs out along +Z, the way it faces.
    expect(max.z).toBeGreaterThan(0.5);
    expect(max.z).toBeGreaterThan(-min.z);
    // Welded to a fraction of the live body's triangles, but still drawn one by one.
    const triangles = body.attributes.position!.count / 3;
    expect(triangles).toBeLessThan(8000);
    expect(triangles * 3).toBeGreaterThan(BATCH_MAX_VERTICES);
  });

  it('lies flat, head to +Z, and turns and moves with its placement', () => {
    const body = bakeFigure(rigs, HOLLOWED_STAND_IN, { pose: 'LYING', at: [0, 0, 0], yaw: 0 });
    body.computeBoundingBox();
    const size = body.boundingBox!.getSize(new Vector3());
    expect(size.z).toBeGreaterThan(1.4);
    expect(size.y).toBeLessThan(0.6);
    const turned = bakeFigure(rigs, HOLLOWED_STAND_IN, {
      pose: 'LYING',
      at: [3, 0, 0],
      yaw: Math.PI / 2,
    });
    turned.computeBoundingBox();
    expect(turned.boundingBox!.getSize(new Vector3()).x).toBeCloseTo(size.z, 2);
    expect(turned.boundingBox!.getCenter(new Vector3()).x).toBeCloseTo(3, 1);
  });
});

it('fades a shape from its colour to its top colour along its own height, however it is turned', () => {
  const box = { shape: 'BOX', size: [1, 2, 0.1], color: '#000000', colorTop: '#ffffff' } as const;
  const g = buildPlaceholderGeometry([
    { ...box, size: [1, 2, 0.1], at: [0, 5, 0], rotation: [0, 0, Math.PI] },
  ]);
  const at = g.attributes.position!;
  const color = g.attributes.color!;
  for (let i = 0; i < at.count; i++) {
    // Upside down, so its top is the low end.
    expect(color.getX(i)).toBeCloseTo(at.getY(i) < 5 ? 1 : 0, 5);
  }
});
