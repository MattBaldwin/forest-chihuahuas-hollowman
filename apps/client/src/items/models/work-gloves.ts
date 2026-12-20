import { meshes } from '../kit/kit';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * Stiff tan leather work gloves: a scanned pair of gloves (Poly Haven "Garden Gloves 01") in
 * scanned leather (Poly Haven "Fabric Leather 02").
 */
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
    for (const mesh of meshes(root)) mesh.material = leather;
    return root;
  },
  icon: { yaw: 0, pitch: 55, roll: 15 },
});
