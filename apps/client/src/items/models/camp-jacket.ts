import {
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
  Vector2,
  type BufferGeometry,
} from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { deform } from '../kit/geometry';
import { fbm3 } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * A waxed-canvas camp jacket laid flat: olive waxed canvas (Poly Haven "Denim Fabric 04" weave,
 * greyed and tinted), a brown leather collar and elbow patches (Poly Haven "Fabric Leather 02"),
 * horn buttons down the placket and flapped pockets.
 */

/** The right half of the outline (x ≥ 0), from the hem's centre up to the neck's centre. */
const RIGHT: [number, number][] = [
  [0, -0.33],
  [0.2, -0.335],
  [0.228, -0.32],
  [0.236, 0.04], // armpit
  [0.3, -0.19],
  [0.312, -0.21], // cuff, inner corner
  [0.392, -0.172], // cuff, outer corner
  [0.388, -0.15],
  [0.255, 0.215],
  [0.215, 0.248], // shoulder point
  [0.08, 0.278], // neck side
  [0.045, 0.255],
  [0, 0.225],
];

const DEPTH = 0.016;
const BEVEL = 0.014;
const FRONT = DEPTH + BEVEL;

/** Creases in the canvas, metres along z. */
function crease(x: number, y: number): number {
  const elbow =
    Math.exp(-Math.pow((Math.abs(x) * 0.9 - 0.31 + (y + 0.05) * 0.35) / 0.02, 2)) * 0.004;
  return 0.004 * fbm3(x * 9, y * 9, 0, 4, 21) + 0.0018 * fbm3(x * 40, y * 40, 1, 3, 22) - elbow;
}

function outline(): Shape {
  const pts = [
    ...RIGHT,
    ...RIGHT.slice(1, -1)
      .reverse()
      .map(([x, y]) => [-x, y] as [number, number]),
  ];
  return new Shape(pts.map(([x, y]) => new Vector2(x, y)));
}

/** A flat part (collar leaf, flap, patch) sitting on the front, following its creases. */
function onFront(shape: Shape, thickness: number, lift: number): BufferGeometry {
  const g = new ExtrudeGeometry(shape, {
    depth: thickness * 0.4,
    bevelEnabled: true,
    bevelThickness: thickness * 0.3,
    bevelSize: thickness * 0.5,
    bevelSegments: 3,
    curveSegments: 16,
  });
  const fine = new TessellateModifier(0.01, 6).modify(g);
  return deform(fine, (p) => p.setZ(p.z + FRONT + lift + crease(p.x, p.y)));
}

function roundedRect(cx: number, cy: number, w: number, h: number, r: number, angle = 0): Shape {
  const s = new Shape();
  const pts: [number, number][] = [];
  const corner = (x: number, y: number, a0: number) => {
    for (let k = 0; k <= 4; k++) {
      const a = a0 + (k / 4) * (Math.PI / 2);
      pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    }
  };
  corner(w / 2 - r, -h / 2 + r, -Math.PI / 2);
  corner(w / 2 - r, h / 2 - r, 0);
  corner(-w / 2 + r, h / 2 - r, Math.PI / 2);
  corner(-w / 2 + r, -h / 2 + r, Math.PI);
  const c = Math.cos(angle);
  const sn = Math.sin(angle);
  pts.forEach(([x, y], i) => {
    const px = cx + x * c - y * sn;
    const py = cy + x * sn + y * c;
    if (i === 0) s.moveTo(px, py);
    else s.lineTo(px, py);
  });
  s.closePath();
  return s;
}

export default defineItemModel({
  asset: 'models/items/camp-jacket',
  uses: [...surfaceRefs('canvas'), ...surfaceRefs('leather')],
  async build(kit) {
    const canvas = await kit.surface('canvas', {
      repeat: [14, 14],
      color: 0x6b6648,
      roughness: 0.62,
      normalScale: 1.3,
    });
    const flapCanvas = canvas.clone();
    flapCanvas.color.multiplyScalar(0.85);
    const leather = await kit.surface('leather', {
      repeat: [10, 10],
      color: 0x6e5440,
      roughness: 0.9,
      normalScale: 1.6,
    });
    const root = new Group();

    const body = new ExtrudeGeometry(outline(), {
      depth: DEPTH,
      bevelEnabled: true,
      bevelThickness: BEVEL,
      bevelSize: 0.012,
      bevelSegments: 6,
      curveSegments: 12,
    });
    const fine = new TessellateModifier(0.008, 10).modify(body);
    deform(fine, (p) => {
      // Creases on the front only, fading out over the bevel.
      const k = Math.min(1, Math.max(0, (p.z - DEPTH) / BEVEL));
      return p.setZ(p.z + crease(p.x, p.y) * k);
    });
    root.add(new Mesh(fine, canvas));

    // Collar: two pointed leaves around the neck.
    for (const side of [-1, 1]) {
      const leaf = new Shape(
        (
          [
            [0.004, 0.214],
            [0.07, 0.292],
            [0.122, 0.272],
            [0.098, 0.2],
            [0.06, 0.13],
          ] as [number, number][]
        ).map(([x, y]) => new Vector2(x * side, y)),
      );
      root.add(new Mesh(onFront(leaf, 0.007, 0.002), leather));
    }
    // Placket and horn buttons.
    root.add(new Mesh(onFront(roundedRect(0, -0.06, 0.03, 0.53, 0.006), 0.004, 0), flapCanvas));
    const horn = new MeshStandardMaterial({ color: 0x2a2018, roughness: 0.35 });
    for (let k = 0; k < 5; k++) {
      const y = 0.14 - k * 0.1;
      const b = new Mesh(new CylinderGeometry(0.0085, 0.0085, 0.004, 24), horn);
      b.rotation.x = Math.PI / 2;
      b.position.set(0, y, FRONT + 0.006 + crease(0, y));
      root.add(b);
    }
    // Pocket flaps, chest and hip, each with a button.
    for (const side of [-1, 1]) {
      for (const [cx, cy, w, h] of [
        [0.115, 0.09, 0.085, 0.032],
        [0.13, -0.16, 0.11, 0.04],
      ] as const) {
        root.add(
          new Mesh(onFront(roundedRect(side * cx, cy, w, h, 0.008), 0.004, 0.001), flapCanvas),
        );
        const b = new Mesh(new CylinderGeometry(0.006, 0.006, 0.003, 20), horn);
        b.rotation.x = Math.PI / 2;
        b.position.set(side * cx, cy - h * 0.18, FRONT + 0.007 + crease(side * cx, cy));
        root.add(b);
      }
      // Leather patch over each elbow, along the sleeve.
      root.add(
        new Mesh(
          onFront(roundedRect(side * 0.3, -0.045, 0.075, 0.05, 0.022, side * -1.2), 0.004, 0.001),
          leather,
        ),
      );
    }
    return root;
  },
  icon: { yaw: 0, pitch: -30, roll: 0, zoom: 1.02 },
});
