import { Color, DataTexture, type InstancedMesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ParticlePool } from '../src/combat-fx/particles';
import { SwingTrail, trailMaterial } from '../src/combat-fx/swing-trail';

const material = () => trailMaterial(new DataTexture());
const trail = () => new SwingTrail(material(), new Color('#ffffff'));
const DT = 1 / 60;

/** A tip going round at `speed` (m/s) on a 1.4 m arm. */
function swing(t: SwingTrail, speed: number, frames: number) {
  for (let i = 0; i < frames; i++) {
    const a = (i * DT * speed) / 1.4;
    t.add(
      new Vector3(Math.cos(a) * 0.7, 1.4, Math.sin(a) * 0.7),
      new Vector3(Math.cos(a) * 1.4, 1.4, Math.sin(a) * 1.4),
      DT,
    );
    t.update(DT);
  }
}

describe('swing trail (#310)', () => {
  it('has the vertex attributes of the particles, whose shader program it shares', () => {
    // three keys programs on them: a ribbon without normals cost Low a program of its own.
    const names = (m: InstancedMesh) => Object.keys(m.geometry.attributes).sort();
    const particles = new ParticlePool(material(), {
      capacity: 1,
      gravity: 0,
      drag: 0,
      fade: 'DIM',
    });
    expect(names(trail().mesh)).toEqual(names(particles.mesh));
  });

  it('shows behind a fast weapon, follows its path, and is gone soon after', () => {
    const t = trail();
    swing(t, 14, 8);
    expect(t.mesh.visible).toBe(true);
    const way = new Vector3();
    expect(t.travel(way)).toBe(true);
    expect(way.z).toBeGreaterThan(0);
    for (let i = 0; i < 12; i++) t.update(DT);
    expect(t.mesh.visible).toBe(false);
    expect(t.active).toBe(false);
  });

  it('is clear behind a slow weapon', () => {
    const t = trail();
    swing(t, 2, 8);
    const uv = t.mesh.geometry.attributes.uv!;
    const { count } = t.mesh.geometry.drawRange;
    // Every row drawn reads the soft texture's empty edge.
    for (let v = 0; v < count / 6; v++) expect(uv.getX(v)).toBeCloseTo(1, 5);
  });
});
