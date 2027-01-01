import {
  CatmullRomCurve3,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { deform, displace, paint, smoothNormals, sweep } from '../kit/geometry';
import { fbm3, seeded } from '../kit/noise';
import { defineItemModel, surfaceRefs, type ItemModelKit } from '../model';

/**
 * A cairnstone coat laid out flat, the camp jacket's way: a long, narrow canvas coat (the scanned
 * weave, Poly Haven "Denim Fabric 04", tinted a dead grey-brown) with a flat stitched collar, full
 * sleeves and heavy folds hanging to the hem. Over its shoulders and chest, eleven thick, split
 * slates, dark as if wet, with lichen on them, overlap like scales: each hangs from heavy tarred
 * stitches along its top, and the row above lies over the row below. They read at icon size.
 */

/** The right half of the body's outline (x ≥ 0), hem centre to neck centre: to the knee. */
const RIGHT: [number, number][] = [
  [0, -0.46],
  [0.1, -0.475],
  [0.2, -0.465],
  [0.182, -0.1],
  [0.172, 0.1], // armpit
  [0.168, 0.185],
  [0.158, 0.208], // shoulder point
  [0.12, 0.228],
  [0.062, 0.255], // neck side
  [0.036, 0.235],
  [0, 0.2],
];

const DEPTH = 0.002;
const BEVEL = 0.011;
const FRONT = DEPTH + BEVEL;

const OUTLINE: [number, number][] = [
  ...RIGHT,
  ...RIGHT.slice(1, -1)
    .reverse()
    .map(([x, y]) => [-x, y] as [number, number]),
];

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

/** The padded front's height above the flat body: flatter than the jacket, dragged down. */
function puff(x: number, y: number): number {
  const d = Math.min(1, edgeDistance(x, y) / 0.08);
  // Folds hang from the waist to the hem, deepening as they fall.
  const hang = Math.min(1, Math.max(0, (-0.06 - y) / 0.36));
  const fold = 0.009 * hang * Math.sin(x * 62 + 1.3 * fbm3(x * 4, y * 3, 0, 2, 104));
  // The front's closing: the right panel laps over the left, from under the slates to the hem.
  const below = Math.min(1, Math.max(0, (0.02 - y) / 0.06));
  const lap =
    0.014 * below * (1 / (1 + Math.exp(-x / 0.0012)) - 1) -
    0.009 * below * Math.exp(-Math.pow(x / 0.0025, 2));
  return 0.026 * Math.sqrt(d) + 0.004 * fbm3(x * 9, y * 9, 0, 3, 101) * d + fold * d + lap * d;
}

const frontZ = (x: number, y: number) => FRONT + puff(x, y);

/** A sleeve, as the jacket's: a flattened tube creased at the elbow, hanging straighter. */
function sleeve(kit: ItemModelKit, side: number): BufferGeometry {
  const curve = new CatmullRomCurve3([
    new Vector3(side * 0.1, 0.17, 0.03),
    new Vector3(side * 0.18, 0.04, 0.034),
    new Vector3(side * 0.215, -0.09, 0.034),
    new Vector3(side * 0.228, -0.23, 0.03),
    new Vector3(side * 0.228, -0.28, 0.028),
  ]);
  const g = sweep({
    path: (t) => curve.getPoint(t),
    radius: (t, a) => {
      const r = 0.052 - 0.014 * t;
      const elbow = Math.exp(-Math.pow((t - 0.5) / 0.1, 2));
      const folds = 0.06 * Math.sin(t * 60 + Math.cos(a) * 1.5) * elbow;
      const wrinkle = 0.05 * fbm3(Math.cos(a) * 2, Math.sin(a) * 2, t * 12, 3, 102 + side);
      const end =
        t > 0.97 ? Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.97) / 0.03, 2))) * 0.25 + 0.75 : 1;
      return r * (1 + folds + wrinkle) * end;
    },
    lengthSegments: kit.segments(110, 12),
    radialSegments: kit.segments(32, 8),
    uRepeat: 4,
    vScale: 0.07,
  });
  return deform(g, (p) => p.setZ(0.032 + (p.z - 0.032) * 0.6));
}

/** One slate on the coat: where it hangs and how. */
interface Slate {
  x: number;
  /** Its top edge, where it is stitched. */
  top: number;
  w: number;
  h: number;
  /** Turn in the picture plane, radians. */
  turn: number;
  /** Rank in the overlap: higher lies over lower. */
  layer: number;
}

/**
 * The slates, shoulders first, then the chest in rows, each row's tops tucked under the row
 * above's lower edges: scales, not tiles. Eleven.
 */
const SLATES_AT: readonly Slate[] = [
  { x: -0.105, top: 0.2, w: 0.1, h: 0.085, turn: 0.42, layer: 4 },
  { x: 0.105, top: 0.2, w: 0.1, h: 0.085, turn: -0.42, layer: 4 },
  { x: -0.118, top: 0.155, w: 0.092, h: 0.098, turn: 0.1, layer: 3 },
  { x: -0.04, top: 0.17, w: 0.085, h: 0.1, turn: -0.05, layer: 3 },
  { x: 0.042, top: 0.168, w: 0.088, h: 0.096, turn: 0.06, layer: 3 },
  { x: 0.12, top: 0.153, w: 0.09, h: 0.1, turn: -0.12, layer: 3 },
  { x: -0.085, top: 0.085, w: 0.098, h: 0.102, turn: 0.08, layer: 2 },
  { x: 0.004, top: 0.093, w: 0.09, h: 0.106, turn: -0.03, layer: 2 },
  { x: 0.09, top: 0.082, w: 0.096, h: 0.1, turn: -0.09, layer: 2 },
  { x: -0.045, top: 0.005, w: 0.094, h: 0.098, turn: 0.05, layer: 1 },
  { x: 0.05, top: 0.0, w: 0.092, h: 0.1, turn: -0.07, layer: 1 },
];

/** Laid out small, then grown about the shoulders' top so they cover shoulders and chest. */
const GROW = 1.22;
const SLATES: readonly Slate[] = SLATES_AT.map((sl) => ({
  ...sl,
  x: sl.x * 1.12,
  top: 0.235 - (0.235 - sl.top) * GROW,
  w: sl.w * GROW,
  h: sl.h * GROW,
}));

/** A slate's outline, about its top centre: split, never round; widest a third of the way down. */
function slateOutline(w: number, h: number, seed: number): [number, number][] {
  const rnd = seeded(seed);
  const n = 9;
  const pts: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
    const r = 0.78 + 0.24 * rnd();
    // An egg, fat at the top, narrowing to a blunt point below.
    const sy = Math.sin(a);
    const wide = sy > 0 ? 1 : 1 - 0.3 * -sy;
    pts.push([Math.cos(a) * (w / 2) * r * wide, -h * 0.42 + sy * (h / 2) * r]);
  }
  return pts;
}

/** A thick slate hung on the front, its lower edge standing off the canvas. */
function stone(kit: ItemModelKit, sl: Slate, seed: number) {
  const outline = slateOutline(sl.w, sl.h, seed);
  const s = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
  const t = 0.013;
  const g = new TessellateModifier(kit.edge(0.012), 8).modify(
    new ExtrudeGeometry(s, {
      depth: t * 0.45,
      bevelEnabled: true,
      bevelThickness: t * 0.28,
      bevelSize: t * 0.35,
      bevelSegments: kit.segments(3, 1),
      curveSegments: 1,
    }),
  );
  const c = Math.cos(sl.turn);
  const sn = Math.sin(sl.turn);
  deform(g, (p) => {
    const x = sl.x + p.x * c - p.y * sn;
    const y = sl.top + p.x * sn + p.y * c;
    // Hangs from its top: the lower edge lifts off the one beneath.
    const lift = Math.max(0, -p.y) * 0.14;
    return p.set(x, y, p.z + frontZ(x, y) + 0.001 + 0.0055 * sl.layer + lift);
  });
  if (kit.detail >= 1) {
    displace(g, (p) => 0.0014 * fbm3(p.x * 45, p.y * 45, p.z * 45, 3, seed));
    // Split faces: a few shallow steps across each slate.
    displace(g, (p) => 0.0012 * Math.round(2 * fbm3(p.x * 18, p.y * 18, seed, 2, seed + 3)));
  }
  smoothNormals(g);
  paint(g, (p) => {
    const grain = 0.5 + 0.5 * fbm3(p.x * 60, p.y * 90, seed, 4, seed + 1);
    const l = fbm3(p.x * 30, p.y * 30, seed, 3, seed + 2);
    // Linear: near-black wet blue slate; lichen in pale grey-green crusts and a few yellow spots.
    const k = 0.022 + 0.03 * grain;
    if (l > 0.42) return [0.19, 0.22, 0.15];
    if (l > 0.36) return [0.1, 0.12, 0.08];
    if (fbm3(p.x * 160, p.y * 160, seed, 2, seed + 4) > 0.62) return [0.26, 0.23, 0.08];
    return [k * 0.9, k, k * 1.2];
  });
  return g;
}

export default defineItemModel({
  asset: 'models/items/cairnstone-coat',
  uses: surfaceRefs('canvas'),
  async build(kit) {
    const canvas = await kit.surface('canvas', {
      repeat: [14, 20],
      color: 0x5e5646,
      roughness: 0.7,
      normalScale: 1.4,
    });
    const sleeveCanvas = await kit.surface('canvas', {
      repeat: [1, 1],
      color: 0x5e5646,
      roughness: 0.7,
      normalScale: 1.4,
    });
    const root = new Group();

    const body = new ExtrudeGeometry(new Shape(OUTLINE.map(([x, y]) => new Vector2(x, y))), {
      depth: DEPTH,
      bevelEnabled: true,
      bevelThickness: BEVEL,
      bevelSize: 0.012,
      bevelSegments: kit.segments(10, 2),
      curveSegments: kit.segments(12, 3),
    });
    const fine = new TessellateModifier(kit.edge(0.014), 10).modify(body);
    deform(fine, (p) => {
      const k = Math.max(-1, Math.min(1, (p.z - DEPTH / 2) / (DEPTH / 2 + BEVEL)));
      const lift = puff(p.x, p.y);
      return p.setZ(p.z + (k > 0 ? lift * k : lift * 0.25 * k));
    });
    smoothNormals(fine);
    root.add(new Mesh(fine, canvas));
    for (const side of [-1, 1]) {
      const arm = sleeve(kit, side);
      displace(arm, (p) => 0.0008 * fbm3(p.x * 60, p.y * 60, p.z * 60, 3, 103));
      smoothNormals(arm);
      root.add(new Mesh(arm, sleeveCanvas));
    }

    // The slates, wet-dark and a little glossy, hung from heavy tarred stitches along the top.
    const slate = new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      vertexColors: true,
    });
    const tar = new MeshStandardMaterial({ color: 0x1a1610, roughness: 0.55 });
    SLATES.forEach((sl, i) => {
      const seed = 110 + i * 7;
      root.add(new Mesh(stone(kit, sl, seed), slate));
      const c = Math.cos(sl.turn);
      const sn = Math.sin(sl.turn);
      // Slate-local (across, down from its top) to the coat's front.
      const at = (lx: number, ly: number): [number, number] => [
        sl.x + lx * c - ly * sn,
        sl.top + lx * sn + ly * c,
      ];
      // The slate's face stands this far off the canvas at its top edge.
      const face = 0.001 + 0.0055 * sl.layer + 0.0095;
      for (const u of [-0.026, 0, 0.026]) {
        const lx = u * (sl.w / 0.09);
        // Pulled tight: from the canvas above the slate, over its top edge, down onto its face.
        const pts = (
          [
            [0.02, 0.0005 + 0.0055 * sl.layer],
            [0.011, face * 0.75],
            [0.004, face + 0.0022],
            [-0.004, face + 0.0018],
            [-0.009, face + 0.0012],
          ] as const
        ).map(([ly, dz]) => {
          const [x, y] = at(lx, ly);
          return new Vector3(x, y, frontZ(x, y) + dz);
        });
        root.add(
          new Mesh(
            new TubeGeometry(
              new CatmullRomCurve3(pts),
              kit.segments(10, 4),
              0.0032,
              kit.segments(6, 4),
              false,
            ),
            tar,
          ),
        );
      }
    });

    // A flat collar lying on the shoulders: a band cut round the neck, its outer edge stitched.
    const NECK: [number, number][] = [];
    for (let k = 0; k <= 24; k++) {
      const u = k / 24; // right shoulder to left, round the back of the neck line
      const a = Math.PI * (0.08 + 0.84 * u);
      NECK.push([Math.cos(a) * 0.066, 0.262 - Math.sin(a) * 0.05]);
    }
    const band = 0.04;
    const outer = NECK.map(([x, y], k): [number, number] => {
      const a = Math.PI * (0.08 + 0.84 * (k / 24));
      // Widest over the shoulders, narrower at the throat.
      const w = band * (0.75 + 0.35 * Math.abs(Math.cos(a)));
      return [x + Math.cos(a) * w, y - Math.sin(a) * w];
    });
    const collarShape = new Shape([
      ...NECK.map(([x, y]) => new Vector2(x, y)),
      ...outer.reverse().map(([x, y]) => new Vector2(x, y)),
    ]);
    const collar = new TessellateModifier(kit.edge(0.008), 8).modify(
      new ExtrudeGeometry(collarShape, {
        depth: 0.003,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: kit.segments(2, 1),
        curveSegments: 1,
      }),
    );
    // Laid on the front, over everything else there.
    deform(collar, (p) => p.setZ(p.z + frontZ(p.x, p.y) + 0.0055 * 5 + 0.016));
    smoothNormals(collar);
    root.add(new Mesh(collar, sleeveCanvas));
    // Its stitching: short dashes along the outer edge, a few millimetres in.
    outer.reverse();
    for (let k = 1; k < 24; k += 1) {
      const [x0, y0] = NECK[k] as [number, number];
      const [x1, y1] = outer[k] as [number, number];
      const inset = 0.8;
      const x = x0 + (x1 - x0) * inset;
      const y = y0 + (y1 - y0) * inset;
      const [xn, yn] = outer[k + 1] ?? outer[k]!;
      const dx = (xn - x1) * 0.35;
      const dy = (yn - y1) * 0.35;
      const z = frontZ(x, y) + 0.0055 * 5 + 0.016 + 0.0052;
      root.add(
        new Mesh(
          new TubeGeometry(
            new CatmullRomCurve3([new Vector3(x, y, z), new Vector3(x + dx, y + dy, z)]),
            2,
            0.0013,
            kit.segments(5, 3),
            false,
          ),
          tar,
        ),
      );
    }

    // A toggle at the throat, of bone.
    const toggle = new Mesh(
      new SphereGeometry(0.008, kit.segments(16, 6), kit.segments(10, 4)),
      new MeshStandardMaterial({ color: 0xcfc3a8, roughness: 0.5 }),
    );
    toggle.scale.set(2.2, 1, 1);
    toggle.position.set(0, 0.196, frontZ(0, 0.196) + 0.04);
    root.add(toggle);
    return root;
  },
  icon: { yaw: -14, pitch: 30, roll: 0, zoom: 1 },
});
