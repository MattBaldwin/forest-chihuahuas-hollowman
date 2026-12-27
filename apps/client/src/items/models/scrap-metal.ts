import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  TubeGeometry,
  Vector3,
} from 'three';
import { deform } from '../kit/geometry';
import { fbm3, noise3 } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * Scrap metal: a torn-off piece of corrugated roofing steel, bent over along a crease and dented,
 * rusted through (Poly Haven "Rust Coarse 01") with bright steel along its torn edges and where
 * the ridges are scraped, and two bent nails still through it.
 */

const W = 0.24;
const H = 0.17;
/** The sheet's grid at full detail. */
const FULL_COLS = 220;
const FULL_ROWS = 150;
/** Corrugation pitch and depth. */
const PITCH = 0.034;
const DEPTH = 0.0075;
/** The crease: a line across the sheet, and how far the far side is bent over. */
const FOLD_ANGLE = -0.75;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** > 0 inside the torn outline; small near the edge. */
function inside(x: number, y: number): number {
  const jag = (v: number, seed: number) =>
    0.08 * noise3(v * 30, seed, 0, 3) + 0.035 * noise3(v * 120, seed, 1, 3);
  const ex = 1 - Math.abs(x) / (W / 2) + jag(y, x > 0 ? 1 : 2);
  const ey = 1 - Math.abs(y) / (H / 2) + jag(x, y > 0 ? 3 : 4);
  return Math.min(ex, ey);
}

/** Signed distance from the crease (positive on the side that is bent over). */
function creaseDistance(x: number, y: number): number {
  // The crease runs diagonally across the corrugations.
  const nx = 0.42;
  const ny = 0.91;
  return x * nx + y * ny - 0.025;
}

function sheet(
  COLS: number,
  ROWS: number,
): { geometry: BufferGeometry; edge: number[]; rust: number[] } {
  const positions: number[] = [];
  const uvs: number[] = [];
  const keep: number[] = [];
  for (let j = 0; j <= ROWS; j++) {
    for (let i = 0; i <= COLS; i++) {
      const x = (i / COLS - 0.5) * W * 1.15;
      const y = (j / ROWS - 0.5) * H * 1.15;
      keep.push(inside(x, y));
      const corrugation = DEPTH * Math.sin((x / PITCH) * Math.PI * 2);
      // Dents and a general warp, stronger near the torn corner.
      const dent =
        -0.012 * Math.exp(-(Math.pow((x + 0.05) / 0.035, 2) + Math.pow((y + 0.03) / 0.03, 2))) +
        0.006 * fbm3(x * 9, y * 9, 0, 3, 61);
      positions.push(x, y, corrugation + dent);
      uvs.push(x / W + 0.5, y / H + 0.5);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  // Bend the far side over the crease, with a rounded bend.
  const nx = 0.42;
  const ny = 0.91;
  deform(geometry, (p) => {
    const d = creaseDistance(p.x, p.y);
    if (d <= 0) return p;
    const theta = FOLD_ANGLE * smoothstep(0, 0.03, d);
    const base = new Vector3(p.x - nx * d, p.y - ny * d, 0);
    const n = new Vector3(nx, ny, 0);
    return base
      .addScaledVector(n, d * Math.cos(theta) - p.z * Math.sin(theta))
      .add(new Vector3(0, 0, d * Math.sin(theta) + p.z * Math.cos(theta)));
  });

  // Triangles inside the torn outline: bright bare steel along the tear and on scraped ridges,
  // rust everywhere else.
  const edge: number[] = [];
  const rust: number[] = [];
  const stride = COLS + 1;
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * stride + i;
      const quad = [a, a + 1, a + stride, a + stride + 1];
      const v = quad.map((k) => keep[k] as number);
      if (v.some((x) => x <= 0)) continue;
      const x = (i / COLS - 0.5) * W * 1.15;
      const y = (j / ROWS - 0.5) * H * 1.15;
      const ridge = Math.sin((x / PITCH) * Math.PI * 2) > 0.85;
      const scrape = ridge && noise3(x * 25, y * 60, 0, 62) > 0.25;
      const bare = Math.min(...v) < 0.05 + 0.03 * noise3(x * 80, y * 80, 2, 63) || scrape;
      // Counter-clockwise seen from +z, the face the camera sees.
      (bare ? edge : rust).push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
    }
  }
  geometry.setIndex([...rust, ...edge]);
  geometry.addGroup(0, rust.length, 0);
  geometry.addGroup(rust.length, edge.length, 1);
  geometry.computeVertexNormals();
  return { geometry, edge, rust };
}

/** A bent nail, rusted. */
function nail(material: MeshStandardMaterial, bend: number, seed: number): Group {
  const g = new Group();
  const curve = new CatmullRomCurve3([
    new Vector3(0, -0.01, 0),
    new Vector3(0, 0.03, 0),
    new Vector3(bend * 0.012, 0.05, 0),
    new Vector3(bend * 0.03, 0.058, 0),
  ]);
  const shaft = new TubeGeometry(curve, 24, 0.0022, 8, false);
  deform(shaft, (p) =>
    p.addScaledVector(new Vector3(1, 0, 1), 0.0006 * noise3(p.y * 200, seed, 0)),
  );
  g.add(new Mesh(shaft, material));
  g.add(new Mesh(new CylinderGeometry(0.0058, 0.0058, 0.0016, 16), material));
  return g;
}

export default defineItemModel({
  asset: 'models/items/scrap-metal',
  uses: surfaceRefs('rust'),
  async build(kit) {
    const rust = await kit.surface('rust', {
      repeat: [2.5, 2.5],
      metalness: 0.15,
      roughness: 1,
      color: 0xd09a80,
      normalScale: 1.4,
    });
    rust.side = DoubleSide;
    const steel = new MeshStandardMaterial({
      color: 0xa2a8ae,
      metalness: 0.9,
      roughness: 0.32,
      side: DoubleSide,
    });
    const root = new Group();
    root.add(
      new Mesh(sheet(kit.segments(FULL_COLS, 24), kit.segments(FULL_ROWS, 16)).geometry, [
        rust,
        steel,
      ]),
    );
    // Two nails still through the flat part, bent where the sheet was torn off the roof.
    const n1 = nail(rust, 1, 1);
    n1.position.set(-0.07, -0.045, 0.004);
    n1.rotation.set(Math.PI / 2, 0.3, 0.4);
    const n2 = nail(rust, -0.8, 2);
    n2.position.set(0.035, -0.06, 0.004);
    n2.rotation.set(Math.PI / 2, -0.4, -0.9);
    root.add(n1, n2);
    return root;
  },
  icon: { yaw: 20, pitch: -25, roll: 8, zoom: 1 },
});
