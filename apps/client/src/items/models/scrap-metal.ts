import {
  BoxGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Group,
  Mesh,
  TubeGeometry,
  Vector3,
} from 'three';
import { deform } from '../kit/geometry';
import { bakeTransforms } from '../kit/kit';
import { noise3 } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * Scrap metal: a crushed rusty can (Poly Haven "Can Rusted"), a rusted strap hinge and a few
 * bent nails, in scanned rust (Poly Haven "Rust Coarse 01").
 */
export default defineItemModel({
  asset: 'models/items/scrap-metal',
  uses: ['models/items/scrap-metal', ...surfaceRefs('rust')],
  async build(kit) {
    const root = await kit.scan('models/items/scrap-metal', { metal: true });
    const [can] = bakeTransforms(root);
    if (!can) throw new Error('scrap-metal: no mesh');
    // Stepped on: the can lies on its side, flattened top to bottom, its wall buckled and its
    // length bent.
    deform(can.geometry, (p) => {
      const along = p.y; // the can's axis becomes x
      const a = Math.atan2(p.z, p.x);
      const buckle = 1 + 0.22 * noise3(Math.cos(a) * 1.4, along * 26, Math.sin(a) * 1.4, 7);
      const r = Math.hypot(p.x, p.z) * buckle;
      const flat = 0.36 + 0.1 * noise3(along * 18, 2, 0, 5);
      const x = along * 1.05;
      const y =
        Math.sin(a) * r * flat - Math.abs(along) * 0.25 + 0.004 * noise3(along * 60, a * 3, 0, 9);
      const z = Math.cos(a) * r * 1.12;
      return new Vector3(x, y, z);
    });

    const rust = await kit.surface('rust', {
      repeat: [4, 4],
      metalness: 0.45,
      roughness: 1,
      color: 0xb08a78,
    });
    const pile = new Group();
    // A strap hinge: two leaves on a knuckle, half open.
    const hinge = new Group();
    const leafGeometry = new BoxGeometry(0.085, 0.003, 0.04);
    for (const side of [-1, 1]) {
      const leaf = new Mesh(leafGeometry, rust);
      leaf.position.set(side * 0.044, 0, 0);
      const pivot = new Group();
      pivot.rotation.z = side * 0.35;
      pivot.add(leaf);
      hinge.add(pivot);
    }
    const knuckle = new Mesh(new CylinderGeometry(0.0055, 0.0055, 0.042, 16), rust);
    knuckle.rotation.x = Math.PI / 2;
    hinge.add(knuckle);
    hinge.position.set(-0.02, -0.03, 0.07);
    hinge.rotation.set(0.2, -0.35, 0.08);
    pile.add(hinge);
    // Bent nails.
    const nail = (bend: number, seed: number) => {
      const g = new Group();
      const curve = new CatmullRomCurve3([
        new Vector3(0, 0, 0),
        new Vector3(0, 0.03, 0),
        new Vector3(bend * 0.012, 0.05, 0),
        new Vector3(bend * 0.03, 0.058, 0),
      ]);
      const shaft = new TubeGeometry(curve, 24, 0.0022, 8, false);
      deform(shaft, (p) =>
        p.addScaledVector(new Vector3(1, 0, 1), 0.0006 * noise3(p.y * 200, seed, 0)),
      );
      g.add(new Mesh(shaft, rust));
      const head = new Mesh(new CylinderGeometry(0.0058, 0.0058, 0.0016, 16), rust);
      g.add(head);
      return g;
    };
    const n1 = nail(1, 1);
    n1.position.set(0.06, -0.03, 0.06);
    n1.rotation.set(1.3, 0.2, -0.6);
    const n2 = nail(-0.7, 2);
    n2.position.set(0.03, -0.034, 0.085);
    n2.rotation.set(1.45, -0.5, 0.9);
    const n3 = nail(1.2, 3);
    n3.position.set(-0.075, -0.025, -0.005);
    n3.rotation.set(1.5, 0.3, 0.2);
    pile.add(n1, n2, n3);
    root.add(pile);
    return root;
  },
  icon: { yaw: -20, pitch: 35, roll: 0 },
});
