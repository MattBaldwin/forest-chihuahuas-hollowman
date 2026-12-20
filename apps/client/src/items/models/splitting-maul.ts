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
const TAPER_FROM = -0.005;
const EDGE = 0.13;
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
  const h = 0.036; // half the body's height
  const e = 0.042; // half the edge's height: barely flared, unlike an axe
  // Underside, poll to blade, then the curved edge, then the top back to the long sledge poll.
  add([-0.09, -h], [0.04, -h], 12);
  add([0.04, -h], [EDGE - 0.004, -e], 8);
  for (let k = 0; k <= 12; k++) {
    const a = -Math.PI / 2 + (k / 12) * Math.PI;
    pts.push([EDGE - 0.004 + Math.cos(a) * 0.006, Math.sin(a) * e]);
  }
  add([EDGE - 0.004, e], [0.04, h], 8);
  add([0.04, h], [-0.09, h], 12);
  add([-0.09, h], [-0.09, -h], 6);
  return new Shape(pts.map(([z, y]) => new Vector2(z, y)));
}

/** Half the head's thickness at z: the full poll behind the taper, down to a ground edge. */
function halfThickness(z: number): number {
  if (z <= TAPER_FROM) return POLL_HALF;
  // The cheeks taper to a short, steeper ground bevel along the edge.
  const BEVEL_FROM = EDGE - 0.022;
  const cheek = (zz: number) =>
    POLL_HALF + ((0.009 - POLL_HALF) * (zz - TAPER_FROM)) / (BEVEL_FROM - TAPER_FROM);
  if (z <= BEVEL_FROM) return cheek(z);
  const t = Math.min(1, (z - BEVEL_FROM) / (EDGE - BEVEL_FROM));
  return 0.009 * (1 - t) + 0.0012 * t;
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
      bevelSegments: 4,
      curveSegments: 8,
    });
    const head = new TessellateModifier(0.006, 8).modify(extruded);
    deform(head, (p) => {
      // Extruded (z, y, w) → world (x = across, y, z = toward the edge).
      const z = p.x;
      // Negated: swapping two axes mirrors the mesh, and a mirror would turn it inside out.
      const across = -((p.z - depth / 2) / POLL_HALF) * halfThickness(z);
      return new Vector3(across, HEAD_Y + p.y, z)
        .multiplyScalar(HEAD_SCALE)
        .setY(HEAD_Y + p.y * HEAD_SCALE);
    });
    // Forging: hammer marks on the cheeks.
    displace(head, (p) => 0.0005 * fbm3(p.x * 200, p.y * 200, p.z * 200, 3, 41));
    smoothNormals(head);
    // Black forge scale on the body, bright steel where the edge is ground and the poll is struck.
    paint(head, (p) => {
      const scale = 0.5 + 0.5 * fbm3(p.x * 90, p.y * 90, p.z * 90, 3, 42);
      const z = p.z / HEAD_SCALE;
      const ground = Math.min(1, Math.max(0, (z - (EDGE - 0.026)) / 0.006));
      const struck = Math.min(1, Math.max(0, (-0.084 - z) / 0.006));
      const base = 0.34 + 0.22 * scale;
      const k = base + (1 - base) * Math.max(ground, struck);
      return [k, k * 0.98, k * 0.96];
    });
    const steel = new MeshStandardMaterial({
      color: 0x7d868e,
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
      lengthSegments: 140,
      radialSegments: 32,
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
  icon: { yaw: 40, pitch: 55, roll: -38, zoom: 1 },
});
