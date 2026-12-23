import type { Box3 } from 'three';
import { deform } from '../kit/geometry';
import { bakeTransforms } from '../kit/kit';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * Stiff tan leather work gloves: a scanned pair of gloves (Poly Haven "Garden Gloves 01") in
 * scanned leather (Poly Haven "Fabric Leather 02"). The scan's slim garden-glove fingers are
 * shortened to a work glove's stubbier proportions.
 */

/** The fingers' share of the glove's length, and how much of their length they keep. */
const FINGERS = 0.42;
const FINGER_KEEP = 0.8;

export default defineItemModel({
  asset: 'models/items/work-gloves',
  uses: ['models/items/work-gloves', ...surfaceRefs('leather')],
  async build(kit) {
    const root = await kit.scan('models/items/work-gloves');
    const leather = await kit.surface('leather', {
      repeat: [9, 9],
      color: 0xd9c4a6,
      roughness: 1,
      normalScale: 2.2,
    });
    const gloves = bakeTransforms(root);
    // The pair lies flat with the fingers toward +z; shorten the part past the knuckles.
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const mesh of gloves) {
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox as Box3;
      minZ = Math.min(minZ, box.min.z);
      maxZ = Math.max(maxZ, box.max.z);
    }
    const knuckles = maxZ - (maxZ - minZ) * FINGERS;
    for (const mesh of gloves) {
      deform(mesh.geometry, (p) => {
        if (p.z > knuckles) p.z = knuckles + (p.z - knuckles) * FINGER_KEEP;
        return p;
      });
      mesh.material = leather;
    }
    return root;
  },
  icon: { yaw: 0, pitch: 55, roll: 15 },
});
