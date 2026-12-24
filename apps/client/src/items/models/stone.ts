import type { MeshStandardMaterial } from 'three';
import { deform, relax } from '../kit/geometry';
import { bakeTransforms } from '../kit/kit';
import { defineItemModel } from '../model';

/**
 * A fist-sized river stone: a rounded scanned rock (Poly Haven "Rock Moss Set 02", rock 07),
 * worn smoother and cooled to a water-darkened slate grey so it never reads as the Rock.
 */
export default defineItemModel({
  asset: 'models/items/stone',
  uses: ['models/items/stone'],
  async build(kit) {
    const root = await kit.scan('models/items/stone');
    for (const mesh of bakeTransforms(root)) {
      relax(mesh.geometry, 14, 0.5);
      deform(mesh.geometry, (p) => p.set(p.x, p.y * 0.78, p.z));
      const m = mesh.material as MeshStandardMaterial;
      m.color.setRGB(0.42, 0.47, 0.53);
      m.roughness = 0.6;
    }
    return root;
  },
  icon: { yaw: 30, pitch: 30, roll: 0 },
});
