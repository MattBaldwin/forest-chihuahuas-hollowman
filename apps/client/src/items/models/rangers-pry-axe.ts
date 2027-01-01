import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, Vector2, Vector3 } from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { deform, displace, paint, smoothNormals, sweep } from '../kit/geometry';
import { fbm3, noise3 } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * A ranger's pry-axe: a hatchet head with a pry bar forged onto its back, on a short hickory
 * haft (Poly Haven "Rough Wood", tinted, as the splitting maul). The head is built the maul's way
 * (a side profile extruded and pinched into a wedge), painted service red, worn back to steel at
 * the ground edge and along the bar. The bar bends down to a flat claw with a nail notch, which is
 * what tells it from a plain hatchet at a glance.
 */

/** Haft, metres along y. */
const HAFT_BOTTOM = -0.2;
const HAFT_TOP = 0.24;
/** Centre height of the head on the haft. */
const HEAD_Y = 0.2;
/** Half the head's thickness at the eye (x). */
const EYE_HALF = 0.016;
/** z of the ground edge. */
const EDGE = 0.1;
/** Drawn a little heavy, as the maul's head is, so it reads at phone size. */
const HEAD_SCALE = 1.3;
/** The pry bar: from the back of the eye to its claw, and how far it bends down by then. */
const BAR_FROM = -0.018;
const BAR_TO = -0.115;
const BAR_DROP = 0.022;

/** The bit's side profile in (z, y): the eye's back, then a bearded hatchet bit in front. */
function bitProfile(): Shape {
  const pts: [number, number][] = [];
  const h = 0.024; // half the eye's height
  const from = 0.012;
  const to = EDGE - 0.004;
  // A beard: the lower edge drops further than the upper one rises.
  const upper = (z: number) => h + 0.016 * ((z - from) / (to - from)) ** 2;
  const lower = (z: number) => h + 0.03 * ((z - from) / (to - from)) ** 1.6;
  pts.push([-0.024, -h], [from, -h]);
  for (let k = 1; k < 14; k++) {
    const z = from + ((to - from) * k) / 14;
    pts.push([z, -lower(z)]);
  }
  const top = upper(to);
  const bottom = lower(to);
  for (let k = 0; k <= 12; k++) {
    const a = -Math.PI / 2 + (k / 12) * Math.PI;
    const y = ((Math.sin(a) + 1) / 2) * (top + bottom) - bottom;
    pts.push([to + Math.cos(a) * 0.006, y]);
  }
  for (let k = 13; k >= 1; k--) {
    const z = from + ((to - from) * k) / 14;
    pts.push([z, upper(z)]);
  }
  pts.push([from, h], [-0.024, h]);
  return new Shape(pts.map(([z, y]) => new Vector2(z, y)));
}

/** Half the bit's thickness at z: the eye's full width, down to a ground edge. */
function bitHalf(z: number): number {
  if (z <= 0.012) return EYE_HALF;
  const bevelFrom = EDGE - 0.022;
  if (z <= bevelFrom) return EYE_HALF + ((0.005 - EYE_HALF) * (z - 0.012)) / (bevelFrom - 0.012);
  const t = Math.min(1, (z - bevelFrom) / (EDGE - bevelFrom));
  return 0.005 * (1 - t) + 0.0007 * t;
}

/** The bar seen from above in (z, x): tapering back from the eye to a claw with a V notch. */
function barPlan(): Shape {
  const w0 = 0.014; // half width at the eye
  const w1 = 0.011; // half width at the claw
  const notch = 0.018;
  const pts: [number, number][] = [
    [BAR_FROM + 0.004, -w0],
    [BAR_TO + 0.01, -w1],
    [BAR_TO, -w1 * 0.9],
    [BAR_TO + notch, -0.0012],
    [BAR_TO + notch, 0.0012],
    [BAR_TO, w1 * 0.9],
    [BAR_TO + 0.01, w1],
    [BAR_FROM + 0.004, w0],
  ];
  return new Shape(pts.map(([z, x]) => new Vector2(z, x)));
}

export default defineItemModel({
  asset: 'models/items/rangers-pry-axe',
  uses: surfaceRefs('split-wood'),
  async build(kit) {
    const root = new Group();
    const steel = new MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.55,
      roughness: 0.5,
      vertexColors: true,
    });
    // Service red, chipped: the paint reads as paint, worn steel shows where the work is.
    const red = (p: Vector3, bare: number): [number, number, number] => {
      const chip = 0.5 + 0.5 * fbm3(p.x * 140, p.y * 140, p.z * 140, 3, 61);
      const k = Math.max(bare, chip > 0.78 ? 1 : 0);
      const paintRed: [number, number, number] = [0.3, 0.028, 0.018];
      const metal = 0.34 + 0.16 * chip;
      return [
        paintRed[0] + (metal - paintRed[0]) * k,
        paintRed[1] + (metal * 0.98 - paintRed[1]) * k,
        paintRed[2] + (metal * 0.96 - paintRed[2]) * k,
      ];
    };

    // The bit: extruded from the side, pinched into the wedge.
    const depth = EYE_HALF * 2;
    const bevel = 0.003;
    const bit = new TessellateModifier(kit.edge(0.0025), 14).modify(
      new ExtrudeGeometry(bitProfile(), {
        depth,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: kit.segments(4, 1),
        curveSegments: kit.segments(8, 2),
      }),
    );
    deform(bit, (p) => {
      const z = p.x;
      // Negated: swapping two axes mirrors the mesh, and a mirror would turn it inside out.
      const across = -((p.z - depth / 2) / EYE_HALF) * bitHalf(z);
      return new Vector3(across * HEAD_SCALE, HEAD_Y + p.y * HEAD_SCALE, z * HEAD_SCALE);
    });
    if (kit.detail >= 1) displace(bit, (p) => 0.0003 * fbm3(p.x * 90, p.y * 90, p.z * 90, 3, 62));
    smoothNormals(bit);
    paint(bit, (p) => {
      const z = p.z / HEAD_SCALE;
      return red(p, Math.min(1, Math.max(0, (z - (EDGE - 0.022)) / 0.005)));
    });
    root.add(new Mesh(bit, steel));

    // The bar: drawn from above, thinned toward the claw and bent down.
    const thick = 0.012;
    const bar = new TessellateModifier(kit.edge(0.003), 14).modify(
      new ExtrudeGeometry(barPlan(), {
        depth: thick,
        bevelEnabled: true,
        bevelThickness: 0.0015,
        bevelSize: 0.0015,
        bevelSegments: kit.segments(3, 1),
        curveSegments: kit.segments(4, 1),
      }),
    );
    deform(bar, (p) => {
      const z = p.x;
      const t = Math.min(1, Math.max(0, (BAR_FROM - z) / (BAR_FROM - BAR_TO)));
      // Full thickness at the eye, a flat claw at the end.
      const half = (thick / 2) * (1 - 0.6 * t);
      const y = ((p.z - thick / 2) / (thick / 2)) * half - BAR_DROP * t * t;
      // (z, x, thickness) → (x, y, z) is an even permutation: no mirror, no sign flip needed.
      return new Vector3(p.y * HEAD_SCALE, HEAD_Y + y * HEAD_SCALE, z * HEAD_SCALE);
    });
    smoothNormals(bar);
    paint(bar, (p) => {
      const z = p.z / HEAD_SCALE;
      // Worn bare along its working end: it is the part that gets used.
      return red(p, Math.min(1, Math.max(0, (BAR_FROM - 0.045 - z) / 0.03)));
    });
    root.add(new Mesh(bar, steel));

    // Haft: a short oval hickory handle, a slight swell to the grip and a knob at the foot.
    const length = HAFT_TOP - HAFT_BOTTOM;
    const haft = sweep({
      path: (t) => new Vector3(0, HAFT_BOTTOM + t * length, 0.004 * Math.sin(t * Math.PI)),
      radius: (t, a) => {
        const rx = 0.012;
        const rz = 0.016;
        const oval = 1 / Math.hypot(Math.cos(a) / rx, Math.sin(a) / rz);
        const knob = 1 + 0.3 * Math.exp(-Math.pow(t / 0.04, 2));
        const grip = 1 + 0.06 * Math.exp(-Math.pow((t - 0.25) / 0.12, 2));
        const capT = 0.015;
        const d = Math.min(t, 1 - t);
        const close = d < capT ? Math.sqrt(1 - Math.pow(1 - d / capT, 2)) : 1;
        return oval * knob * grip * close * (1 + 0.01 * noise3(a * 2, t * 30, 0, 63));
      },
      lengthSegments: kit.segments(110, 50),
      radialSegments: kit.segments(32, 8),
      uRepeat: 1,
      vScale: 0.4,
    });
    const hickory = await kit.surface('split-wood', {
      repeat: [1, 1],
      color: 0xf0cfa0,
      roughness: 0.75,
      normalScale: 0.8,
    });
    root.add(new Mesh(haft, hickory));
    return root;
  },
  icon: { yaw: 75, pitch: 60, roll: 25, zoom: 1 },
});
