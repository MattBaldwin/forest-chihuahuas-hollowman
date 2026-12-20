import { Mesh, Vector3 } from 'three';
import { displace, paint, sweep } from '../kit/geometry';
import { fbm3, noise3 } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * A long bone picked clean: a gently bowed shaft flaring into knuckled ends, in an aged ivory
 * from a scanned rough plaster (Poly Haven "White Plaster Rough 01").
 */

const LENGTH = 0.3;
const SHAFT = 0.0115;
const HEAD = 0.028;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export default defineItemModel({
  asset: 'models/items/bone',
  uses: surfaceRefs('bone'),
  async build(kit) {
    const geometry = sweep({
      path: (t) => new Vector3(0.008 * Math.sin(t * Math.PI), (t - 0.5) * LENGTH, 0),
      radius: (t, a) => {
        const d = Math.min(t, 1 - t);
        const flare = 1 - smoothstep(0.02, 0.2, d);
        // Two knuckles at each end, turned a quarter between the ends.
        const turn = t < 0.5 ? 0 : Math.PI / 2;
        const lobes = Math.pow(Math.abs(Math.cos(a - turn)), 3);
        const r = SHAFT + (HEAD - SHAFT) * flare * flare * (0.62 + 0.55 * lobes);
        // Round the very ends closed.
        const capT = 0.02;
        const close = d < capT ? Math.sqrt(1 - Math.pow(1 - d / capT, 2)) : 1;
        return r * close * (1 + 0.035 * noise3(a * 2, t * 14, 0, 4));
      },
      lengthSegments: 160,
      radialSegments: 48,
      uRepeat: 1,
      vScale: 0.12,
    });
    displace(geometry, (p) => 0.0006 * fbm3(p.x * 300, p.y * 300, p.z * 300, 3, 11));
    paint(geometry, (p) => {
      const end = smoothstep(0.08, 0.14, Math.abs(p.y));
      const dirt = 0.5 + 0.5 * fbm3(p.x * 60, p.y * 60, p.z * 60, 3, 5);
      const k = 1 - 0.25 * end * dirt - 0.08 * dirt;
      return [k, k * 0.95, k * 0.86];
    });
    const material = await kit.surface('bone', {
      repeat: [1, 1],
      color: 0xf0e6d0,
      roughness: 0.9,
      normalScale: 0.8,
      vertexColors: true,
    });
    return new Mesh(geometry, material);
  },
  icon: { yaw: 0, pitch: 20, roll: -40 },
});
