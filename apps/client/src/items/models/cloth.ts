import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  DoubleSide,
  Group,
  Mesh,
  TubeGeometry,
  Vector3,
} from 'three';
import { paintedTexture } from '../kit/canvas';
import { smoothNormals } from '../kit/geometry';
import { fbm3, noise3, seeded } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * A torn scrap of plaid flannel from a sleeping bag lining: crumpled, folded over at one corner,
 * with ragged torn edges and loose threads. The weave is a scanned fabric (Poly Haven "Denim
 * Fabric 04", greyed); the plaid is painted.
 */

const W = 0.26;
const H = 0.2;
/** The scrap's grid at full detail. */
const FULL_COLS = 140;
const FULL_ROWS = 108;

/** Muted buffalo-check flannel: faded red and charcoal with thin tan lines. */
function plaid() {
  return paintedTexture(512, (ctx, s) => {
    ctx.fillStyle = '#7a342b';
    ctx.fillRect(0, 0, s, s);
    const band = s / 4;
    ctx.fillStyle = 'rgba(26, 22, 20, 0.55)';
    for (let k = 0; k < 4; k += 2) {
      ctx.fillRect(k * band, 0, band, s);
      ctx.fillRect(0, k * band, s, band);
    }
    ctx.fillStyle = 'rgba(170, 150, 110, 0.35)';
    for (let k = 0; k < 4; k++) {
      ctx.fillRect(k * band + band * 0.48, 0, 3, s);
      ctx.fillRect(0, k * band + band * 0.48, s, 3);
    }
  });
}

/** Signed "inside" test for the torn outline: > 0 inside. */
function inside(x: number, y: number): number {
  const jag = (v: number, seed: number) =>
    0.06 * noise3(v * 40, seed, 0, 3) + 0.03 * noise3(v * 140, seed, 1, 3);
  const ex = 1 - Math.abs(x) / (W / 2) + jag(y, x > 0 ? 1 : 2);
  const ey = 1 - Math.abs(y) / (H / 2) + jag(x, y > 0 ? 3 : 4);
  return Math.min(ex, ey);
}

export default defineItemModel({
  asset: 'models/items/cloth',
  uses: surfaceRefs('canvas'),
  async build(kit) {
    const fabric = await kit.surface('canvas', {
      repeat: [6, 6],
      roughness: 1,
      normalScale: 1.5,
    });
    const map = plaid();
    map.repeat.set(1.6, 1.6);
    fabric.map = map;
    fabric.side = DoubleSide;

    const COLS = kit.segments(FULL_COLS, 16);
    const ROWS = kit.segments(FULL_ROWS, 12);
    const positions: number[] = [];
    const uvs: number[] = [];
    const keep: boolean[] = [];
    for (let j = 0; j <= ROWS; j++) {
      for (let i = 0; i <= COLS; i++) {
        const x = (i / COLS - 0.5) * W * 1.12;
        const y = (j / ROWS - 0.5) * H * 1.12;
        keep.push(inside(x, y) > 0);
        // Crumple, and two soft folds across the scrap.
        const z =
          0.01 * fbm3(x * 14, y * 14, 0, 4, 8) +
          0.014 * Math.exp(-Math.pow((x * 0.8 + y * 0.6 - 0.02) / 0.025, 2)) -
          0.008 * Math.exp(-Math.pow((x * 0.3 - y + 0.05) / 0.02, 2));
        positions.push(x, y, z);
        uvs.push(i / COLS, j / ROWS);
      }
    }
    const index: number[] = [];
    const at = (i: number, j: number) => j * (COLS + 1) + i;
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const a = at(i, j);
        const b = at(i + 1, j);
        const c = at(i, j + 1);
        const d = at(i + 1, j + 1);
        if (keep[a] && keep[b] && keep[d]) index.push(a, b, d);
        if (keep[a] && keep[d] && keep[c]) index.push(a, d, c);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    g.setIndex(index);
    smoothNormals(g);
    const root = new Group();
    root.add(new Mesh(g, fabric));

    // Loose threads hanging off the torn edges.
    const rnd = seeded(5);
    const thread = fabric.clone();
    thread.map = null;
    thread.color.setRGB(0.36, 0.17, 0.14);
    for (let k = 0; k < 18; k++) {
      const side = k % 4;
      const t = rnd() - 0.5;
      const edge =
        side < 2
          ? new Vector3((side === 0 ? -1 : 1) * W * 0.5 * (0.92 + rnd() * 0.05), t * H * 0.8, 0)
          : new Vector3(t * W * 0.6, (side === 2 ? -1 : 1) * H * 0.5 * (0.9 + rnd() * 0.05), 0);
      if (inside(edge.x, edge.y) < -0.04) continue;
      const out = edge.clone().setZ(0).normalize();
      const len = 0.01 + rnd() * 0.018;
      const curve = new CatmullRomCurve3([
        edge.clone().addScaledVector(out, -0.004),
        edge
          .clone()
          .addScaledVector(out, len * 0.5)
          .add(new Vector3(0, 0, 0.002)),
        edge
          .clone()
          .addScaledVector(out, len)
          .add(new Vector3((rnd() - 0.5) * 0.008, (rnd() - 0.5) * 0.008, -0.002)),
      ]);
      root.add(new Mesh(new TubeGeometry(curve, 8, 0.0006, 5, false), thread));
    }
    return root;
  },
  icon: { yaw: 0, pitch: -28, roll: 10 },
});
