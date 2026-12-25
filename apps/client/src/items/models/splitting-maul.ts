import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, Vector2, Vector3 } from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { deform, displace, paint, smoothNormals, sweep } from '../kit/geometry';
import { fbm3, noise3 } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * A splitting maul: a heavy forged wedge with a flat sledge poll, on a long straight hickory
 * haft (Poly Haven "Rough Wood", tinted). The head's profile is drawn from the side; its
 * thickness runs from a sharpened edge to the square poll, which is what tells a maul from an axe.
 */

/** Haft, metres along y. */
const HAFT_BOTTOM = -0.3;
const HAFT_TOP = 0.37;
/** Centre height of the head on the haft. */
const HEAD_Y = 0.325;
/** Half the poll's thickness (x). */
const POLL_HALF = 0.03;
/** z where the cheeks start to taper toward the edge, and the edge itself. */
const TAPER_FROM = -0.022;
const EDGE = 0.135;
/** The head drawn a little heavy, as icons do, so its mass reads at phone size. */
const HEAD_SCALE = 1.3;

/** The head's side profile in (z, y): the poll behind the haft, the flared blade in front. */
function profile(): Shape {
  const pts: [number, number][] = [];
  const add = (a: [number, number], b: [number, number], steps: number) => {
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  };
  const h = 0.035; // half the poll's height
  const waist = 0.029; // half the height at the eye
  const e = 0.058; // half the edge's height: an axe's flared bit
  const flareFrom = 0.025;
  const flareTo = EDGE - 0.004;
  const bit = (z: number) => waist + (e - waist) * ((z - flareFrom) / (flareTo - flareFrom)) ** 2;
  // Underside: the square sledge poll, a slight waist at the eye, then the flared bit.
  add([-0.09, -h], [-0.02, -h], 8);
  add([-0.02, -h], [flareFrom, -waist], 6);
  for (let k = 0; k < 14; k++) {
    const z = flareFrom + ((flareTo - flareFrom) * k) / 14;
    pts.push([z, -bit(z)]);
  }
  // The curved cutting edge.
  for (let k = 0; k <= 12; k++) {
    const a = -Math.PI / 2 + (k / 12) * Math.PI;
    pts.push([flareTo + Math.cos(a) * 0.007, Math.sin(a) * e]);
  }
  for (let k = 13; k >= 1; k--) {
    const z = flareFrom + ((flareTo - flareFrom) * k) / 14;
    pts.push([z, bit(z)]);
  }
  add([flareFrom, waist], [-0.02, h], 6);
  add([-0.02, h], [-0.09, h], 8);
  add([-0.09, h], [-0.09, -h], 6);
  return new Shape(pts.map(([z, y]) => new Vector2(z, y)));
}

/** Half the head's thickness at z: the full poll behind the taper, down to a ground edge. */
function halfThickness(z: number): number {
  if (z <= TAPER_FROM) return POLL_HALF;
  // The cheeks taper to a short, steeper ground bevel along the edge.
  const BEVEL_FROM = EDGE - 0.03;
  const cheek = (zz: number) =>
    POLL_HALF + ((0.007 - POLL_HALF) * (zz - TAPER_FROM)) / (BEVEL_FROM - TAPER_FROM);
  if (z <= BEVEL_FROM) return cheek(z);
  const t = Math.min(1, (z - BEVEL_FROM) / (EDGE - BEVEL_FROM));
  return 0.007 * (1 - t) + 0.0008 * t;
}

export default defineItemModel({
  asset: 'models/items/splitting-maul',
  uses: surfaceRefs('split-wood'),
  async build(kit) {
    const root = new Group();

    // Head: extrude the profile through the poll's thickness, then pinch it into the wedge.
    const depth = POLL_HALF * 2;
    const bevel = 0.004;
    const extruded = new ExtrudeGeometry(profile(), {
      depth,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: kit.segments(4, 1),
      curveSegments: kit.segments(8, 2),
    });
    const head = new TessellateModifier(kit.edge(0.0025), 14).modify(extruded);
    deform(head, (p) => {
      // Extruded (z, y, w) → world (x = across, y, z = toward the edge).
      const z = p.x;
      // Negated: swapping two axes mirrors the mesh, and a mirror would turn it inside out.
      const across = -((p.z - depth / 2) / POLL_HALF) * halfThickness(z);
      return new Vector3(across, HEAD_Y + p.y, z)
        .multiplyScalar(HEAD_SCALE)
        .setY(HEAD_Y + p.y * HEAD_SCALE);
    });
    // Forging: hammer marks on the cheeks (a third of a millimetre: only in the studio).
    if (kit.detail >= 1) displace(head, (p) => 0.0003 * fbm3(p.x * 90, p.y * 90, p.z * 90, 3, 41));
    smoothNormals(head);
    // Black forge scale on the body, bright steel where the edge is ground and the poll is struck.
    paint(head, (p) => {
      const scale = 0.5 + 0.5 * fbm3(p.x * 90, p.y * 90, p.z * 90, 3, 42);
      const z = p.z / HEAD_SCALE;
      const ground = Math.min(1, Math.max(0, (z - (EDGE - 0.034)) / 0.006));
      const struck = Math.min(1, Math.max(0, (-0.085 - z) / 0.005));
      const base = 0.42 + 0.22 * scale;
      const k = base + (1 - base) * Math.max(ground, struck);
      return [k, k * 0.98, k * 0.96];
    });
    const steel = new MeshStandardMaterial({
      color: 0x8f98a0,
      metalness: 0.7,
      roughness: 0.42,
      vertexColors: true,
    });
    root.add(new Mesh(head, steel));

    // Haft: a straight oval hickory handle with a swelled knob at the foot.
    const length = HAFT_TOP - HAFT_BOTTOM;
    const haft = sweep({
      path: (t) => new Vector3(0, HAFT_BOTTOM + t * length, 0),
      radius: (t, a) => {
        const rx = 0.0145;
        const rz = 0.0195;
        const oval = 1 / Math.hypot(Math.cos(a) / rx, Math.sin(a) / rz);
        const knob = 1 + 0.28 * Math.exp(-Math.pow(t / 0.035, 2));
        const neck = 1 - 0.1 * Math.exp(-Math.pow((t - 0.075) / 0.03, 2));
        const capT = 0.012;
        const d = Math.min(t, 1 - t);
        const close = d < capT ? Math.sqrt(1 - Math.pow(1 - d / capT, 2)) : 1;
        return oval * knob * neck * close * (1 + 0.01 * noise3(a * 2, t * 30, 0, 43));
      },
      lengthSegments: kit.segments(140, 70), // enough to keep the knob
      radialSegments: kit.segments(32, 8),
      uRepeat: 1,
      vScale: 0.5,
    });
    const hickory = await kit.surface('split-wood', {
      repeat: [1, 1],
      color: 0xffe2b4,
      roughness: 0.75,
      normalScale: 0.8,
    });
    root.add(new Mesh(haft, hickory));
    return root;
  },
  icon: { yaw: 75, pitch: 60, roll: 25, zoom: 1 },
});
