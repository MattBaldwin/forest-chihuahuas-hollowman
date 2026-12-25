import { Group, Mesh, MeshPhysicalMaterial, Vector3 } from 'three';
import { deform, displace, line, paint, roundedProfile, sweep } from '../kit/geometry';
import { fbm3, noise3 } from '../kit/noise';
import { defineItemModel, type ItemModelKit } from '../model';

/**
 * Three marshmallows, slightly squashed, one toasted gold and brown on one side: soft, powdery
 * and matte, with a faint sheen.
 */

const H = 0.03;
const R = 0.0165;

function mallow(kit: ItemModelKit, seed: number, squash: number, toast: number) {
  const g = sweep({
    path: line(new Vector3(0, -H / 2, 0), new Vector3(0, H / 2, 0)),
    radius: (t, a) =>
      roundedProfile(t, H, R, 0.0075) * (1 + 0.025 * noise3(a * 1.5, t * 3, 0, seed)),
    lengthSegments: kit.segments(64, 8),
    radialSegments: kit.segments(64, 10),
    uRepeat: 2,
    vScale: 0.05,
  });
  deform(g, (p) => p.set(p.x * (1 + squash * 0.5), p.y * (1 - squash), p.z * (1 + squash * 0.35)));
  displace(g, (p) => 0.00035 * fbm3(p.x * 260, p.y * 260, p.z * 260, 4, seed));
  paint(g, (p) => {
    // Toast: golden brown climbing one side, darker where it caught.
    const side = Math.max(0, (p.x / R + 0.2 + 0.25 * noise3(p.y * 90, p.z * 90, 0, seed)) / 1.2);
    const t = Math.min(1, side * toast);
    const burnt = Math.max(0, t - 0.75) * 4;
    const gold: [number, number, number] = [0.86, 0.6, 0.34];
    const brown: [number, number, number] = [0.42, 0.24, 0.12];
    const base: [number, number, number] = [1, 1, 1];
    return base.map((b, i) => {
      const g1 = b + ((gold[i] as number) - b) * Math.min(1, t * 1.4);
      return g1 + ((brown[i] as number) - g1) * burnt;
    }) as [number, number, number];
  });
  return g;
}

export default defineItemModel({
  asset: 'models/items/marshmallow',
  uses: [],
  async build(kit) {
    const powder = new MeshPhysicalMaterial({
      color: 0xf3eee4,
      roughness: 0.92,
      sheen: 0.6,
      sheenRoughness: 0.8,
      sheenColor: 0xffffff,
      vertexColors: true,
    });
    const root = new Group();
    const a = new Mesh(mallow(kit, 1, 0.12, 0), powder);
    a.position.set(-0.012, 0.004, -0.012);
    a.rotation.set(0.1, 0, 0.08);
    const b = new Mesh(mallow(kit, 2, 0.2, 0), powder);
    b.position.set(0.02, -0.006, -0.004);
    b.rotation.set(Math.PI / 2, 0.4, 0.1);
    const c = new Mesh(mallow(kit, 3, 0.16, 1), powder);
    c.position.set(-0.006, -0.009, 0.022);
    c.rotation.set(Math.PI / 2 - 0.15, -2.2, 0);
    root.add(a, b, c);
    return root;
  },
  icon: { yaw: -15, pitch: 30, roll: 0 },
});
