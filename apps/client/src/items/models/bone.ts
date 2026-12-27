import { type BufferGeometry, Group, Mesh, SphereGeometry, Vector3 } from 'three';
import { deform, displace, paint, smoothNormals, sweep } from '../kit/geometry';
import { fbm3, noise3 } from '../kit/noise';
import { defineItemModel, surfaceRefs, type ItemModelKit } from '../model';

/**
 * A long bone picked clean: a gently bowed shaft widening into a knobbed joint at each end, two
 * rounded condyles side by side, in aged off-white from a scanned rough plaster (Poly Haven
 * "White Plaster Rough 01") with grime worked into the joints.
 */

const HALF = 0.13;
const SHAFT = 0.0105;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The shaft's bow: x offset at height y. */
const bow = (y: number) => 0.007 * Math.cos((y / HALF) * (Math.PI / 2));

/** A condyle: a slightly squashed, lumpy ball. */
function condyle(kit: ItemModelKit, centre: Vector3, r: number, seed: number): BufferGeometry {
  const g = new SphereGeometry(r, kit.segments(48, 10), kit.segments(32, 6));
  deform(g, (p) => {
    const lump = 1 + 0.06 * noise3(p.x / r, p.y / r, p.z / r + seed, seed);
    return new Vector3(p.x * lump, p.y * 0.85 * lump, p.z * 0.9 * lump).add(centre);
  });
  return g;
}

/** Aged ivory, darker and greyer toward the joints and in the hollows of the noise. */
function grime(geometry: BufferGeometry): void {
  paint(geometry, (p) => {
    const end = smoothstep(0.07, 0.13, Math.abs(p.y));
    const dirt = 0.5 + 0.5 * fbm3(p.x * 70, p.y * 70, p.z * 70, 3, 5);
    const k = 1 - 0.3 * end * dirt - 0.1 * dirt;
    return [k, k * 0.94, k * 0.84];
  });
}

export default defineItemModel({
  asset: 'models/items/bone',
  uses: surfaceRefs('bone'),
  async build(kit) {
    const material = await kit.surface('bone', {
      repeat: [1, 1],
      color: 0xeee2c8,
      roughness: 0.85,
      normalScale: 0.9,
      vertexColors: true,
    });
    const root = new Group();
    const parts: BufferGeometry[] = [];

    // The shaft: narrow and round in the middle, flaring flat and wide into each joint.
    parts.push(
      sweep({
        path: (t) => {
          const y = (t - 0.5) * 2 * (HALF - 0.02);
          return new Vector3(bow(y), y, 0);
        },
        radius: (t, a) => {
          const d = Math.min(t, 1 - t);
          const flare = 1 - smoothstep(0.0, 0.3, d);
          // Widen across x (where the condyles sit) more than front to back.
          const wide = 1 + 0.45 * flare * flare * Math.abs(Math.cos(a));
          const r = SHAFT * (1 + 0.6 * flare * flare) * wide;
          const capT = 0.06;
          const close = d < capT ? Math.sqrt(1 - Math.pow(1 - d / capT, 2)) : 1;
          return r * close * (1 + 0.03 * noise3(a * 2, t * 12, 0, 4));
        },
        lengthSegments: kit.segments(160, 12),
        radialSegments: kit.segments(48, 8),
        uRepeat: 1,
        vScale: 0.12,
      }),
    );
    // Two condyles at each end, side by side across x, with a groove between them.
    for (const end of [-1, 1]) {
      const y = end * (HALF - 0.016);
      for (const side of [-1, 1]) {
        const r = end > 0 ? 0.0185 : 0.017;
        parts.push(
          condyle(kit, new Vector3(bow(y) + side * 0.0125, y, side * 0.002), r, end * 3 + side),
        );
      }
    }
    for (const g of parts) {
      displace(g, (p) => 0.0005 * fbm3(p.x * 300, p.y * 300, p.z * 300, 3, 11));
      smoothNormals(g);
      grime(g);
      root.add(new Mesh(g, material));
    }
    return root;
  },
  icon: { yaw: 0, pitch: 25, roll: -42, zoom: 1 },
});
