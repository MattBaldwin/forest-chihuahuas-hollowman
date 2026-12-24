import { loadGameContent, worldContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import {
  campPropCollider,
  generateWorld,
  placeCampProps,
  sampleHeightmap,
  type CampPropSpec,
} from '../src';

const content = worldContent(loadGameContent());

const spec = (id: string, over: Partial<CampPropSpec> = {}): CampPropSpec => ({
  id: id as CampPropSpec['id'],
  offset: [1, 2],
  yaw: 0,
  minCampTier: 1,
  collider: { radius: 0.5, height: 1, standable: true },
  visual: { type: 'CAMPFIRE' },
  ...over,
});

describe('camp props (#280)', () => {
  const w = generateWorld({ seed: 'camp-props', ...content, vegetation: false });

  it('places every starting-camp prop from content, on the ground, in ID order', () => {
    expect(w.campProps.map((p) => p.id)).toEqual(content.campProps.map((p) => p.id).sort());
    for (const p of w.campProps) {
      expect(p.y).toBeCloseTo(sampleHeightmap(w.heightmap, p.x, p.z), 6);
      expect(Math.hypot(p.x, p.z)).toBeLessThan(w.campClearingRadius);
    }
  });

  it('gives the same props whatever order the content comes in, and leaves later tiers out', () => {
    const a = spec('camp-prop.a');
    const b = spec('camp-prop.b', { offset: [-3, 0] });
    const later = spec('camp-prop.c', { minCampTier: 2 });
    const one = placeCampProps(w.heightmap, [b, later, a]);
    expect(one).toEqual(placeCampProps(w.heightmap, [a, b, later]));
    expect(one.map((p) => p.id)).toEqual(['camp-prop.a', 'camp-prop.b']);
  });

  it('builds an upright cylinder on the ground, marked when nobody may stand on it', () => {
    const [low] = placeCampProps(w.heightmap, [
      spec('camp-prop.low', { collider: { radius: 0.9, height: 0.5, standable: false } }),
    ]);
    const c = campPropCollider(low!);
    expect(c.shape).toEqual({ type: 'CYLINDER', halfHeight: 0.25, radius: 0.9 });
    expect(c.position.y).toBeCloseTo(low!.y + 0.25, 9);
    expect(c.standable).toBe(false);
    const [tall] = placeCampProps(w.heightmap, [spec('camp-prop.tall')]);
    expect(campPropCollider(tall!)).not.toHaveProperty('standable');
  });
});
