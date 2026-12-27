import {
  CatmullRomCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { deform, displace, smoothNormals, sweep } from '../kit/geometry';
import { fbm3 } from '../kit/noise';
import { defineItemModel, surfaceRefs, type ItemModelKit } from '../model';

/**
 * A waxed-cotton field jacket laid out flat, buttoned: a padded body, full sleeves creased at the
 * elbow and bunched at the cuff, a brown corduroy collar, horn buttons and flapped pockets. The waxed
 * cotton and the corduroy are a scanned weave (Poly Haven "Denim Fabric 04", greyed and tinted).
 */

/** The right half of the body's outline (x ≥ 0), hem centre to neck centre. */
const RIGHT: [number, number][] = [
  [0, -0.3],
  [0.1, -0.305],
  [0.19, -0.3],
  [0.2, -0.1],
  [0.205, 0.1], // armpit
  [0.198, 0.185],
  [0.185, 0.208], // shoulder point
  [0.14, 0.228],
  [0.07, 0.255], // neck side
  [0.04, 0.235],
  [0, 0.2],
];

const DEPTH = 0.002;
const BEVEL = 0.011;
const FRONT = DEPTH + BEVEL;

function polygon(): [number, number][] {
  return [
    ...RIGHT,
    ...RIGHT.slice(1, -1)
      .reverse()
      .map(([x, y]) => [-x, y] as [number, number]),
  ];
}

const OUTLINE = polygon();

/** Distance from (x, y) to the body's outline. */
function edgeDistance(x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < OUTLINE.length; i++) {
    const [ax, ay] = OUTLINE[i] as [number, number];
    const [bx, by] = OUTLINE[(i + 1) % OUTLINE.length] as [number, number];
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

/** How far the padded front rises above the flat body at (x, y), with soft creases. */
function puff(x: number, y: number): number {
  const d = Math.min(1, edgeDistance(x, y) / 0.09);
  return 0.036 * Math.sqrt(d) + 0.004 * fbm3(x * 10, y * 10, 0, 3, 71) * d;
}

/** The front surface's height at (x, y). */
const frontZ = (x: number, y: number) => FRONT + puff(x, y);

/** A flat part (flap, placket) lying on the padded front. */
function onFront(kit: ItemModelKit, shape: Shape, thickness: number, lift: number): BufferGeometry {
  const g = new ExtrudeGeometry(shape, {
    depth: thickness * 0.4,
    bevelEnabled: true,
    bevelThickness: thickness * 0.3,
    bevelSize: thickness * 0.5,
    bevelSegments: kit.segments(3, 1),
    curveSegments: kit.segments(16, 3),
  });
  const fine = new TessellateModifier(kit.edge(0.01), 6).modify(g);
  return deform(fine, (p) => p.setZ(p.z + frontZ(p.x, p.y) + lift));
}

function roundedRect(cx: number, cy: number, w: number, h: number, r: number): Shape {
  const s = new Shape();
  s.moveTo(cx - w / 2 + r, cy - h / 2);
  s.lineTo(cx + w / 2 - r, cy - h / 2);
  s.quadraticCurveTo(cx + w / 2, cy - h / 2, cx + w / 2, cy - h / 2 + r);
  s.lineTo(cx + w / 2, cy + h / 2 - r);
  s.quadraticCurveTo(cx + w / 2, cy + h / 2, cx + w / 2 - r, cy + h / 2);
  s.lineTo(cx - w / 2 + r, cy + h / 2);
  s.quadraticCurveTo(cx - w / 2, cy + h / 2, cx - w / 2, cy + h / 2 - r);
  s.lineTo(cx - w / 2, cy - h / 2 + r);
  s.quadraticCurveTo(cx - w / 2, cy - h / 2, cx - w / 2 + r, cy - h / 2);
  return s;
}

/** A sleeve: a flattened tube from the shoulder to the cuff, creased at the elbow. */
function sleeve(kit: ItemModelKit, side: number): BufferGeometry {
  const curve = new CatmullRomCurve3([
    new Vector3(side * 0.12, 0.17, 0.034),
    new Vector3(side * 0.2, 0.05, 0.04),
    new Vector3(side * 0.24, -0.07, 0.04),
    new Vector3(side * 0.255, -0.2, 0.036),
    new Vector3(side * 0.25, -0.25, 0.034),
  ]);
  const g = sweep({
    path: (t) => curve.getPoint(t),
    radius: (t, a) => {
      const r = 0.056 - 0.02 * t;
      // Bunched folds at the elbow and above the cuff, as rings around the sleeve.
      const elbow = Math.exp(-Math.pow((t - 0.5) / 0.1, 2));
      const cuff = Math.exp(-Math.pow((t - 0.85) / 0.06, 2));
      const folds = 0.07 * Math.sin(t * 70 + Math.cos(a) * 1.5) * (elbow + cuff);
      const wrinkle = 0.05 * fbm3(Math.cos(a) * 2, Math.sin(a) * 2, t * 12, 3, 72 + side);
      const end =
        t > 0.97 ? Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.97) / 0.03, 2))) * 0.25 + 0.75 : 1;
      return r * (1 + folds + wrinkle) * end;
    },
    lengthSegments: kit.segments(160, 12),
    radialSegments: kit.segments(48, 8),
    uRepeat: 4,
    vScale: 0.07,
  });
  // Laid flat: squash the tube front to back around its own centre line.
  return deform(g, (p) => p.setZ(0.038 + (p.z - 0.038) * 0.6));
}

/** The cuff's open end, a dark ring of the lining. */
function cuffOpening(kit: ItemModelKit, side: number): BufferGeometry {
  const g = new CylinderGeometry(0.022, 0.022, 0.002, kit.segments(32, 8));
  g.rotateZ(Math.PI / 2 - side * 0.05);
  g.scale(1, 1, 0.6);
  g.translate(side * 0.2505, -0.258, 0.034);
  return g;
}

/** The collar: a band of corduroy around the neck, its points lying on the chest. */
function collar(kit: ItemModelKit): BufferGeometry {
  const curve = new CatmullRomCurve3([
    new Vector3(-0.018, 0.13, FRONT + 0.03),
    new Vector3(-0.06, 0.19, FRONT + 0.03),
    new Vector3(-0.075, 0.245, FRONT + 0.03),
    new Vector3(0, 0.262, FRONT + 0.03),
    new Vector3(0.075, 0.245, FRONT + 0.03),
    new Vector3(0.06, 0.19, FRONT + 0.03),
    new Vector3(0.018, 0.13, FRONT + 0.03),
  ]);
  const g = sweep({
    path: (t) => curve.getPoint(t),
    radius: (t) => {
      const w = 0.03 * (1 - 0.35 * Math.pow(Math.abs(t - 0.5) * 2, 3));
      const d = Math.min(t, 1 - t);
      return w * (d < 0.03 ? 0.35 + 0.65 * Math.sqrt(d / 0.03) : 1);
    },
    lengthSegments: kit.segments(120, 12),
    radialSegments: kit.segments(32, 6),
    uRepeat: 1,
    vScale: 0.08,
  });
  // Pressed flat onto the shoulders: a wide band a few millimetres thick.
  return deform(g, (p) => p.setZ(FRONT + 0.03 + (p.z - FRONT - 0.03) * 0.28));
}

export default defineItemModel({
  asset: 'models/items/camp-jacket',
  uses: surfaceRefs('canvas'),
  async build(kit) {
    const cotton = await kit.surface('canvas', {
      repeat: [14, 14],
      color: 0x8a8259,
      roughness: 0.55,
      normalScale: 1.4,
    });
    const sleeveCotton = await kit.surface('canvas', {
      repeat: [1, 1],
      color: 0x8a8259,
      roughness: 0.55,
      normalScale: 1.4,
    });
    const flapCotton = cotton.clone();
    flapCotton.color.multiplyScalar(0.88);
    // The collar: brown corduroy, the same weave run fine across the band.
    const cord = await kit.surface('canvas', {
      repeat: [10, 1],
      color: 0x5e4a36,
      roughness: 0.9,
      normalScale: 2,
    });
    const root = new Group();

    // Body: the outline extruded, then padded out toward the middle.
    const body = new ExtrudeGeometry(new Shape(OUTLINE.map(([x, y]) => new Vector2(x, y))), {
      depth: DEPTH,
      bevelEnabled: true,
      bevelThickness: BEVEL,
      bevelSize: 0.012,
      bevelSegments: kit.segments(10, 2),
      curveSegments: kit.segments(12, 3),
    });
    const fine = new TessellateModifier(kit.edge(0.008), 10).modify(body);
    deform(fine, (p) => {
      const k = Math.max(-1, Math.min(1, (p.z - DEPTH / 2) / (DEPTH / 2 + BEVEL)));
      const lift = puff(p.x, p.y);
      return p.setZ(p.z + (k > 0 ? lift * k : lift * 0.25 * k));
    });
    smoothNormals(fine);
    root.add(new Mesh(fine, cotton));

    for (const side of [-1, 1]) {
      const arm = sleeve(kit, side);
      displace(arm, (p) => 0.0008 * fbm3(p.x * 60, p.y * 60, p.z * 60, 3, 73));
      smoothNormals(arm);
      root.add(new Mesh(arm, sleeveCotton));
      root.add(new Mesh(cuffOpening(kit, side), new MeshStandardMaterial({ color: 0x1a1612 })));
    }

    root.add(new Mesh(collar(kit), cord));

    // Placket, horn buttons and flapped pockets.
    root.add(
      new Mesh(onFront(kit, roundedRect(0, -0.08, 0.034, 0.42, 0.008), 0.005, 0), flapCotton),
    );
    const horn = new MeshStandardMaterial({ color: 0x2a2018, roughness: 0.3 });
    for (let k = 0; k < 5; k++) {
      const y = 0.1 - k * 0.085;
      const b = new Mesh(new CylinderGeometry(0.0085, 0.0085, 0.005, kit.segments(24, 8)), horn);
      b.rotation.x = Math.PI / 2;
      b.position.set(0, y, frontZ(0, y) + 0.008);
      root.add(b);
    }
    for (const side of [-1, 1]) {
      for (const [cx, cy, w, h] of [
        [0.1, 0.07, 0.075, 0.03],
        [0.11, -0.17, 0.1, 0.038],
      ] as const) {
        root.add(
          new Mesh(onFront(kit, roundedRect(side * cx, cy, w, h, 0.008), 0.005, 0.001), flapCotton),
        );
        const b = new Mesh(new CylinderGeometry(0.006, 0.006, 0.004, kit.segments(20, 8)), horn);
        b.rotation.x = Math.PI / 2;
        b.position.set(side * cx, cy - h * 0.15, frontZ(side * cx, cy) + 0.009);
        root.add(b);
      }
    }
    return root;
  },
  icon: { yaw: -14, pitch: 30, roll: 0, zoom: 1 },
});
