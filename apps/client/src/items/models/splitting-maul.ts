import type { Box3 } from 'three';
import { deform } from '../kit/geometry';
import { bakeTransforms } from '../kit/kit';
import { defineItemModel } from '../model';

/**
 * A splitting maul: a scanned felling axe (Poly Haven "Wooden Axe 02") whose head is thickened
 * toward the poll into a heavy splitting wedge.
 */

/** Head thickness at the poll, as a multiple of the scan's. */
const POLL_THICKNESS = 2.6;
/** Height of the head, metres down from the top of the haft. */
const HEAD = 0.16;

export default defineItemModel({
  asset: 'models/items/splitting-maul',
  uses: ['models/items/splitting-maul'],
  async build(kit) {
    const root = await kit.scan('models/items/splitting-maul', { metal: true });
    const [axe] = bakeTransforms(root);
    if (!axe) throw new Error('splitting-maul: no mesh');
    const g = axe.geometry;
    g.computeBoundingBox();
    const box = g.boundingBox as Box3;
    const pos = g.getAttribute('position');
    // The haft's line, from the lower half; the blade is the side the head reaches furthest.
    let hz = 0;
    let hx = 0;
    let n = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < (box.min.y + box.max.y) / 2) {
        hz += pos.getZ(i);
        hx += pos.getX(i);
        n++;
      }
    }
    hz /= n;
    hx /= n;
    const blade = box.max.z - hz > hz - box.min.z ? 1 : -1;
    const reach = blade > 0 ? box.max.z - hz : hz - box.min.z;
    const back = blade > 0 ? hz - box.min.z : box.max.z - hz;
    const headFrom = box.max.y - HEAD;
    deform(g, (p) => {
      const w = Math.min(1, Math.max(0, (p.y - headFrom) / 0.025));
      if (w === 0) return p;
      // 0 at the cutting edge, 1 at the poll: a wedge.
      const d = (p.z - hz) * blade;
      const t = Math.min(1, Math.max(0, (reach - d) / (reach + back)));
      const k = 1 + (POLL_THICKNESS - 1) * t * t * w;
      p.x = hx + (p.x - hx) * k;
      return p;
    });
    return root;
  },
  icon: { yaw: 60, pitch: 12, roll: -38, zoom: 1.04 },
});
