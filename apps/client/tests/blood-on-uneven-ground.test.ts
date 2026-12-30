import { Color, MeshStandardMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DecalPool } from '../src/combat-fx/decals';

/*
 * Blood bends with the ground (#310). A pool as one flat sheet went under a bank at one side and
 * ended there along a straight line.
 */
describe('a pool on uneven ground', () => {
  const GROUNDS = {
    'at the foot of a bank': (x: number, z: number) => 0.12 * (x + 0.6) ** 2 + 0.02 * z,
    'in a hollow': (x: number, z: number) => 0.09 * x * x + 0.07 * z * z,
    'on a saddle': (x: number, z: number) => 0.1 * x * z + 0.05 * x,
  };

  it.each(Object.entries(GROUNDS))('%s lies on it all over', (_, groundAt) => {
    for (const yaw of [0, 0.7, 2.1, 4]) {
      const pool = new DecalPool(new MeshStandardMaterial(), {
        capacity: 1,
        groundAt,
        lifeSeconds: 9,
      });
      pool.add(0.3, -0.2, 0.9, new Color('red'), yaw);
      pool.update(1);
      const { geometry, instanceMatrix } = pool.mesh;
      const at = geometry.getAttribute('position');
      const bend = geometry.getAttribute('bloodBend');
      // As the shader does it (`begin_vertex` in ground-blood.ts).
      const wide = new Vector3().fromArray(instanceMatrix.array, 0).length();
      const m = pool.mesh.matrix.clone().fromArray(instanceMatrix.array);
      for (let i = 0; i < at.count; i++) {
        const [x, z] = [at.getX(i) * wide, at.getZ(i) * wide];
        const p = new Vector3().fromBufferAttribute(at, i);
        p.y += bend.getX(0) * x * x + bend.getY(0) * z * z + bend.getZ(0) * x * z;
        p.applyMatrix4(m);
        const over = p.y - groundAt(p.x, p.z);
        expect(over, `yaw ${yaw}, corner ${i} (m)`).toBeGreaterThan(0);
        expect(over).toBeLessThan(0.04);
      }
      pool.dispose();
    }
  });
});
