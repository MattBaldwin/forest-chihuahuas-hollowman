import {
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { displace, paint, smoothNormals, sweep } from '../kit/geometry';
import { fbm3, noise3 } from '../kit/noise';
import { defineItemModel, surfaceRefs, type ItemModelKit } from '../model';

/**
 * A heartwood sliver: a piece split from the Hollowman's chest, which is dead leaves and roots
 * and gives off no light (art direction), so neither does this. A nearly straight stave of split
 * wood, flat-faced with long grain; one end torn blunt, the other broken into long splinters of
 * different lengths, pale like the face; bark only as a dark edge along one side;
 * the split face turned to the light is pale raw wood with long grain and two dark checks, where
 * two slow drips of black sap have run from a knot. Its
 * rarity's glow is the inventory's, not the model's; the icon is lifted with rim light only.
 */

const LENGTH = 0.16;
/** The stave's width (x) and thickness (z) at its middle. */
const WIDTH = 0.045;
const THICK = 0.015;
/** The flatness of its faces: a superellipse's power (2 is an ellipse). */
const FLAT = 5;

/** Half-width and half-thickness at t along the stave: a slight taper toward the broken end. */
function halfSize(t: number): [number, number] {
  const k = 1 - 0.18 * t;
  return [(WIDTH / 2) * k, (THICK / 2) * k];
}

/** The stave's centre line: nearly straight, the faintest bend. */
function centre(t: number): Vector3 {
  return new Vector3(
    0.003 * Math.sin(t * Math.PI),
    -LENGTH / 2 + t * LENGTH,
    0.0015 * Math.sin(t * 2.4),
  );
}

/**
 * Distance from the centre of a flat-faced section (a superellipse) along angle a. For a path
 * running up y, the sweep's ring starts on −z (cos) and turns through −x (sin), so the width is
 * on sin and the thickness on cos.
 */
function section(a: number, hx: number, hz: number): number {
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return 1 / Math.pow(Math.pow(s / hx, FLAT) + Math.pow(c / hz, FLAT), 1 / FLAT);
}

/**
 * Split wood, linear colour. The split face (toward +z) is pale raw wood over most of its width,
 * with long grain and two dark checks; the bark side (−x) is a dark edge; the back and the
 * other side are older, darker wood.
 */
function woodColour(p: Vector3, seed: number, splinter = false): [number, number, number] {
  const t = Math.min(1, Math.max(0, (p.y + LENGTH / 2) / LENGTH));
  const c = centre(t);
  const [hx, hz] = halfSize(t);
  const u = (p.x - c.x) / hx; // −1 at the bark side, 1 at the other
  const grain = 0.5 + 0.5 * fbm3(p.x * 500, p.y * 5, p.z * 500, 3, seed);
  const streak = Math.abs(fbm3(p.x * 220, p.y * 2.5, p.z * 220, 2, seed + 1)) < 0.05 ? 0.7 : 1;
  // Two checks: long dark cracks along the grain, at fixed places across the face.
  const check =
    Math.abs(u - 0.15 - 0.03 * noise3(p.y * 30, 0, 0, seed + 3)) < 0.035 ||
    Math.abs(u - 0.62 - 0.03 * noise3(p.y * 30, 1, 0, seed + 3)) < 0.03
      ? 0.18
      : 1;
  const face = p.z - c.z > hz * 0.55;
  const bark = u < -0.55 + 0.06 * noise3(p.y * 25, 2, 0, seed + 4);
  if (splinter || (face && !bark)) {
    const k = (0.42 + 0.2 * grain) * streak * (splinter ? 1 : check);
    return [k, k * 0.82, k * 0.58];
  }
  if (bark) {
    const k = 0.006 + 0.008 * grain;
    return [k, k * 0.92, k * 0.85];
  }
  const k = (0.05 + 0.05 * grain) * streak;
  return [k, k * 0.82, k * 0.62];
}

/** One splinter off the broken end: a thin flat sliver tapering to a point, leaning a little. */
function splinter(
  kit: ItemModelKit,
  from: Vector3,
  length: number,
  lean: Vector3,
  w: number,
  h: number,
  seed: number,
): BufferGeometry {
  const g = sweep({
    path: (t) => from.clone().add(new Vector3(lean.x * t * t, length * t, lean.z * t * t)),
    radius: (t, a) => {
      const k = Math.pow(1 - t, 0.9) * (t < 0.02 ? 0.6 + 20 * t : 1);
      return section(a, w * k + 0.0002, h * k + 0.0002);
    },
    lengthSegments: kit.segments(24, 6),
    radialSegments: kit.segments(12, 6),
  });
  if (kit.detail >= 1) displace(g, (p) => 0.0002 * noise3(p.x * 900, p.y * 60, p.z * 900, seed));
  smoothNormals(g);
  paint(g, (p) => woodColour(p, 140, true));
  return g;
}

export default defineItemModel({
  asset: 'models/items/heartwood-sliver',
  uses: surfaceRefs('bark'),
  async build(kit) {
    const root = new Group();
    const wood = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true });

    // The stave: flat faces; the bottom end torn blunt (closed over a few millimetres, ragged);
    // the top broken off short, where the splinters run on.
    const body = sweep({
      path: centre,
      radius: (t, a) => {
        const [hx, hz] = halfSize(t);
        const torn = 1 + 0.03 * noise3(Math.cos(a) * 4, t * 30, Math.sin(a) * 4, 141);
        const bottom = t < 0.025 ? Math.sqrt(t / 0.025) * 0.85 + 0.15 : 1;
        const stop = 0.955 + 0.03 * noise3(Math.cos(a) * 3, Math.sin(a) * 3, 0, 142);
        const top = t > stop ? Math.max(0, 1 - (t - stop) / (1 - stop)) : 1;
        return section(a, hx, hz) * torn * bottom * top;
      },
      lengthSegments: kit.segments(120, 16),
      radialSegments: kit.segments(48, 12),
    });
    if (kit.detail >= 1) {
      // Long grain in the surface: shallow grooves running the length.
      displace(
        body,
        (p) =>
          -0.00035 * Math.max(0, 0.6 - Math.abs(fbm3(p.x * 260, p.y * 3, p.z * 260, 2, 141)) * 15),
      );
    }
    smoothNormals(body);
    paint(body, (p) => woodColour(p, 140));
    root.add(new Mesh(body, wood));

    // Splinters off the broken end: five, of different lengths, spread across the width.
    const topT = 0.95;
    const [hx, hz] = halfSize(topT);
    const SPLINTERS: [number, number, number, number][] = [
      // x across (−1..1), z across (−1..1), length, lean
      [-0.55, 0.2, 0.062, -0.008],
      [-0.1, -0.3, 0.048, -0.002],
      [0.28, 0.25, 0.085, 0.003],
      [0.7, -0.1, 0.055, 0.008],
    ];
    SPLINTERS.forEach(([ax, az, len, lean], i) => {
      const c = centre(topT);
      const from = new Vector3(c.x + ax * hx * 0.9, c.y - 0.004, c.z + az * hz * 0.8);
      const w = hx * (0.42 + 0.1 * ((i * 7) % 3));
      root.add(
        new Mesh(
          splinter(kit, from, len, new Vector3(lean, 0, lean * 0.3), w, hz * 0.75, 143 + i),
          wood,
        ),
      );
    });

    // Bark on the back only: a rough black plate with a clear edge, shorter than the stave.
    const barkMat = await kit.surface('bark', {
      repeat: [1, 3],
      color: 0x2a2622,
      roughness: 0.95,
      normalScale: 2,
    });
    const plate = sweep({
      path: (t) => {
        const tt = 0.06 + 0.78 * t;
        const c = centre(tt);
        const [hxx] = halfSize(tt);
        return c.add(new Vector3(-hxx - 0.0008, 0, -0.001));
      },
      radius: (t, a) => {
        const tt = 0.06 + 0.78 * t;
        const [, hzz] = halfSize(tt);
        const ragged = 1.05 + 0.08 * noise3(t * 25, 0, 0, 144);
        const d = Math.min(t, 1 - t);
        const close = d < 0.03 ? 0.4 + 0.6 * (d / 0.03) : 1;
        return section(a, 0.0028 * close, hzz * ragged * close);
      },
      lengthSegments: kit.segments(80, 12),
      radialSegments: kit.segments(32, 10),
      uRepeat: 1,
      vScale: 0.05,
    });
    if (kit.detail >= 1)
      displace(plate, (p) => 0.0009 * Math.abs(fbm3(p.x * 180, p.y * 40, p.z * 180, 3, 145)));
    smoothNormals(plate);
    root.add(new Mesh(plate, barkMat));

    // A knot on the split face, and two slow drips of black sap running down from it: fat,
    // glossy, a bead at each foot.
    const KNOT_T = 0.66;
    const kc = centre(KNOT_T);
    const [khx, khz] = halfSize(KNOT_T);
    const knotAt = new Vector3(kc.x + khx * 0.35, kc.y, kc.z + khz);
    const knot = new Mesh(
      new SphereGeometry(1, kit.segments(20, 8), kit.segments(12, 6)),
      new MeshStandardMaterial({ color: 0x1c110a, roughness: 0.6 }),
    );
    knot.scale.set(0.0048, 0.0075, 0.0012);
    knot.position.copy(knotAt);
    root.add(knot);
    const sap = new MeshPhysicalMaterial({
      color: 0x060302,
      roughness: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
    });
    for (const [run, dx] of [
      [0.05, -0.0018],
      [0.032, 0.0022],
    ] as const) {
      const drip = sweep({
        path: (t) =>
          new Vector3(
            knotAt.x + dx + 0.0008 * Math.sin(t * 5),
            knotAt.y - 0.004 - run * t,
            knotAt.z + 0.0009,
          ),
        radius: (t, a) => {
          const r = 0.0016 + 0.0032 * Math.pow(t, 3);
          const close = t > 0.88 ? Math.sqrt(Math.max(0, 1 - ((t - 0.88) / 0.12) ** 2)) : 1;
          const start = t < 0.06 ? 0.5 + t / 0.12 : 1;
          return r * close * start * (Math.cos(a) < 0 ? 0.55 : 1);
        },
        lengthSegments: kit.segments(28, 6),
        radialSegments: kit.segments(14, 6),
      });
      root.add(new Mesh(drip, sap));
    }
    return root;
  },
  icon: { yaw: 14, pitch: 14, roll: -38, zoom: 1, rim: 2.2 },
});
