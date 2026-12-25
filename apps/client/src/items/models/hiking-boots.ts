import {
  Box3,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  CatmullRomCurve3,
  Group,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { deform, paint, smoothNormals, sweep } from '../kit/geometry';
import { bakeTransforms } from '../kit/kit';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * A worn leather hiking boot. The last comes from a scanned rubber boot (Poly Haven "Rubber
 * Boots", left), cut down to ankle height and re-made in scanned leather (Poly Haven "Fabric
 * Leather 02") with a rubber sole and toe bumper, metal eyelets, crossed laces and a padded
 * collar.
 */

const ANKLE = 0.1; // metres above the sole where the shaft is folded down
const SHAFT_KEEP = 0.3; // how much of the shaft above the ankle stays
const SOLE = 0.022;

export default defineItemModel({
  asset: 'models/items/hiking-boots',
  uses: ['models/items/hiking-boots', ...surfaceRefs('leather')],
  async build(kit) {
    const root = await kit.scan('models/items/hiking-boots');
    const [boot] = bakeTransforms(root);
    if (!boot) throw new Error('hiking-boots: no mesh');
    const g = boot.geometry;
    g.computeBoundingBox();
    const box0 = g.boundingBox as Box3;
    const floor = box0.min.y;

    // Which end is the heel: the shaft stands over it.
    const pos = g.getAttribute('position');
    let shaftZ = 0;
    let shaftN = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) - floor > ANKLE * 1.8) {
        shaftZ += pos.getZ(i);
        shaftN++;
      }
    }
    const toe = shaftZ / shaftN > (box0.min.z + box0.max.z) / 2 ? -1 : 1;
    const toeZ = toe > 0 ? box0.max.z : box0.min.z;

    deform(g, (p) => {
      const h = p.y - floor;
      if (h > ANKLE) p.y = floor + ANKLE + (h - ANKLE) * SHAFT_KEEP;
      return p;
    });
    paint(g, (p) => {
      const h = p.y - floor;
      if (h < SOLE) return [0.09, 0.08, 0.075];
      if (h < SOLE + 0.006) return [0.32, 0.27, 0.22];
      // A rubber toe bumper over the front of the foot.
      const fromToe = (p.z - toeZ) * -toe;
      if (fromToe < 0.05 && h < 0.055) return [0.2, 0.17, 0.15];
      return [1, 1, 1];
    });
    boot.material = await kit.surface('leather', {
      repeat: [7, 7],
      color: 0x86705c,
      roughness: 0.95,
      normalScale: 2,
      vertexColors: true,
    });
    g.computeBoundingBox();
    const box = g.boundingBox as Box3;

    // The opening: the top rim of the cut-down shaft.
    const top = box.max.y;
    const rim: Vector3[] = [];
    for (let i = 0; i < pos.count; i++)
      if (pos.getY(i) > top - 0.004) rim.push(new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    const rimBox = new Box3().setFromPoints(rim);
    const rimCentre = rimBox.getCenter(new Vector3());
    const rimSize = rimBox.getSize(new Vector3());
    const padded = new MeshStandardMaterial({ color: 0x241a14, roughness: 0.95 });
    const collar = new Mesh(
      new TorusGeometry(1, 1, kit.segments(12, 4), kit.segments(48, 24)),
      padded,
    );
    collar.rotation.x = Math.PI / 2;
    // A rolled pad around the rim: the tube is 6 mm, whatever the rim's size.
    collar.scale.set(rimSize.x / 2, rimSize.z / 2, 0.006);
    collar.geometry = new TorusGeometry(
      1,
      0.006 / (rimSize.x / 2),
      kit.segments(12, 4),
      kit.segments(48, 24),
    );
    collar.scale.set(rimSize.x / 2, rimSize.z / 2, rimSize.x / 2);
    collar.position.copy(rimCentre);
    root.add(collar);

    // The opening itself: a lining wall going down into the dark inside of the boot.
    const DEEP = 0.045;
    const lining = new CylinderGeometry(1, 1, DEEP, kit.segments(48, 24), kit.segments(8, 1), true);
    lining.translate(0, -DEEP / 2, 0);
    paint(lining, (p) => {
      const k = 0.08 + 0.92 * Math.pow(1 + p.y / DEEP, 2.5);
      return [k, k, k];
    });
    const inside = new Mesh(
      lining,
      new MeshStandardMaterial({
        color: 0x4a3828,
        roughness: 1,
        side: DoubleSide,
        vertexColors: true,
      }),
    );
    inside.scale.set(rimSize.x * 0.46, 1, rimSize.z * 0.46);
    inside.position.copy(rimCentre).setY(top + 0.001);
    root.add(inside);
    const floorDisc = new Mesh(
      new CircleGeometry(1, kit.segments(48, 24)),
      new MeshStandardMaterial({ color: 0x050403, roughness: 1 }),
    );
    floorDisc.rotation.x = -Math.PI / 2;
    floorDisc.scale.set(rimSize.x * 0.46, rimSize.z * 0.46, 1);
    floorDisc.position.copy(rimCentre).setY(top + 0.001 - DEEP);
    root.add(floorDisc);

    // The tongue: a padded leather flap standing up out of the front of the opening.
    const tongueBase = new Vector3(rimCentre.x, top - 0.012, rimCentre.z + toe * rimSize.z * 0.3);
    const tongue = sweep({
      path: (t) =>
        tongueBase.clone().add(new Vector3(0, 0.034 * t, toe * (0.004 * t + 0.01 * t * t))),
      radius: (t) => 0.013 * (t > 0.85 ? Math.sqrt(Math.max(0, 1 - ((t - 0.85) / 0.15) ** 2)) : 1),
      lengthSegments: kit.segments(40, 8),
      radialSegments: kit.segments(32, 8),
      uRepeat: 1,
      vScale: 0.05,
    });
    // Flattened front to back into a flap a few millimetres thick.
    deform(tongue, (p) => {
      const c = tongueBase.z + toe * (0.004 * ((p.y - tongueBase.y) / 0.034));
      return p.setZ(c + (p.z - c) * 0.32);
    });
    smoothNormals(tongue);
    paint(tongue, () => [1, 1, 1]);
    root.add(new Mesh(tongue, boot.material));

    // Eyelets and laces, from just in front of the opening down toward the toe.
    const cast = new Raycaster();
    const surface = (x: number, z: number) => {
      cast.set(new Vector3(x, top + 0.2, z), new Vector3(0, -1, 0));
      const hit = cast.intersectObject(boot, false)[0];
      if (!hit?.face) return undefined;
      return hit.point.clone().addScaledVector(hit.face.normal, 0.002);
    };
    const frontOfOpening = rimCentre.z + (toe * rimSize.z) / 2;
    const rows: [Vector3, Vector3][] = [];
    for (let k = 0; k < 5; k++) {
      const z = frontOfOpening + toe * (0.004 + k * 0.018);
      const half = 0.017 - k * 0.0012;
      const l = surface(-half, z);
      const r = surface(half, z);
      if (l && r) rows.push([l, r]);
    }
    const brass = new MeshStandardMaterial({ color: 0x6b5a3e, metalness: 1, roughness: 0.45 });
    const cord = new MeshStandardMaterial({ color: 0xa88f6a, roughness: 0.8 });
    const laces = new Group();
    for (const [l, r] of rows) {
      for (const p of [l, r]) {
        const eyelet = new Mesh(
          new TorusGeometry(0.0034, 0.0011, kit.segments(8, 3), kit.segments(20, 6)),
          brass,
        );
        eyelet.position.copy(p);
        eyelet.lookAt(p.clone().add(new Vector3(0, 1, 0)));
        laces.add(eyelet);
      }
    }
    const lace = (a: Vector3, b: Vector3) => {
      const mid = a
        .clone()
        .add(b)
        .multiplyScalar(0.5)
        .add(new Vector3(0, 0.004, 0));
      const curve = new CatmullRomCurve3([a, mid, b]);
      laces.add(
        new Mesh(
          new TubeGeometry(curve, kit.segments(16, 4), 0.0016, kit.segments(8, 3), false),
          cord,
        ),
      );
    };
    for (let k = 0; k + 1 < rows.length; k++) {
      const [l0, r0] = rows[k] as [Vector3, Vector3];
      const [l1, r1] = rows[k + 1] as [Vector3, Vector3];
      lace(l0, r1);
      lace(r0, l1);
    }
    // A bow over the top pair, its loops and ends falling to the sides.
    const first = rows[0];
    if (first) {
      const knot = first[0]
        .clone()
        .add(first[1])
        .multiplyScalar(0.5)
        .add(new Vector3(0, 0.003, 0));
      for (const side of [-1, 1]) {
        const loop = new CatmullRomCurve3([
          knot,
          knot.clone().add(new Vector3(side * 0.012, 0.01, -toe * 0.004)),
          knot.clone().add(new Vector3(side * 0.026, 0.004, -toe * 0.002)),
          knot.clone().add(new Vector3(side * 0.014, -0.002, toe * 0.004)),
          knot,
        ]);
        laces.add(
          new Mesh(
            new TubeGeometry(loop, kit.segments(24, 6), 0.0016, kit.segments(8, 3), false),
            cord,
          ),
        );
        const end = new CatmullRomCurve3([
          knot,
          knot.clone().add(new Vector3(side * 0.01, -0.004, toe * 0.008)),
          knot.clone().add(new Vector3(side * 0.02, -0.018, toe * 0.012)),
        ]);
        laces.add(
          new Mesh(
            new TubeGeometry(end, kit.segments(16, 4), 0.0016, kit.segments(8, 3), false),
            cord,
          ),
        );
      }
    }
    root.add(laces);
    return root;
  },
  icon: { yaw: -40, pitch: 48, roll: 0 },
});
