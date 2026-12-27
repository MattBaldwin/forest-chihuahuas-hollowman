import {
  CatmullRomCurve3,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { paintedTexture } from '../kit/canvas';
import { smoothNormals, sweep } from '../kit/geometry';
import { noise3, seeded } from '../kit/noise';
import { defineItemModel } from '../model';

/**
 * A lucky acorn, rubbed smooth and glossy, under a rough scaly cap with a twig of stem.
 */

const NUT = 0.026;
const R = 0.0092;

function nutSkin() {
  return paintedTexture(512, (ctx, s) => {
    const rnd = seeded(31);
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#45301f');
    g.addColorStop(0.5, '#6e5034');
    g.addColorStop(1, '#503826');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    // Faint lengthwise streaks; u is around, v along the nut.
    for (let k = 0; k < 60; k++) {
      ctx.fillStyle = `rgba(${rnd() < 0.5 ? '40,26,14' : '150,112,70'}, ${0.03 + rnd() * 0.06})`;
      ctx.fillRect(rnd() * s, 0, 2 + rnd() * 8, s);
    }
  });
}

export default defineItemModel({
  asset: 'models/items/lucky-acorn',
  uses: [],
  async build(kit) {
    const root = new Group();
    const nut = sweep({
      path: (t) => new Vector3(0, t * NUT, 0),
      radius: (t) => {
        // A blunt point at the base, widest a little above the middle, cut flat under the cap.
        const shape = Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.58) / 0.58, 2)));
        const tip = t < 0.06 ? 0.4 + 0.6 * (t / 0.06) : 1;
        return R * shape * tip;
      },
      lengthSegments: kit.segments(80, 10),
      radialSegments: kit.segments(64, 10),
      vScale: NUT,
    });
    root.add(
      new Mesh(nut, new MeshStandardMaterial({ map: nutSkin(), roughness: 0.3, metalness: 0 })),
    );
    // A little point at the base.
    const point = new Mesh(
      new SphereGeometry(0.0011, 12, 8),
      new MeshStandardMaterial({ color: 0x3a2818, roughness: 0.6 }),
    );
    point.position.y = 0.0004;
    root.add(point);

    // The cap: a shallow cup of overlapping scales.
    const capR = R * 1.08;
    // Its scales are geometry: kept fine enough to read even on the ground.
    const cap = new SphereGeometry(
      capR,
      kit.segments(96, 64),
      kit.segments(48, 32),
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.56,
    );
    const pos = cap.getAttribute('position');
    const uv = cap.getAttribute('uv');
    const n = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i);
      const v = 1 - uv.getY(i); // 0 at the top
      const row = v * 11;
      const col = u * 26 + (Math.floor(row) % 2) * 0.5;
      const fr = row - Math.floor(row);
      const fc = col - Math.floor(col);
      // Each scale a rounded tile, its lower edge lifted.
      const bump = Math.sin(Math.PI * fc) * Math.pow(fr, 0.7) * 0.0009;
      const jitter = 0.00025 * noise3(u * 60, v * 30, 0, 41);
      n.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
      const k = 1 + (bump + jitter) / capR;
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.72, pos.getZ(i) * k);
    }
    smoothNormals(cap);
    const capMesh = new Mesh(cap, new MeshStandardMaterial({ color: 0x6a5842, roughness: 0.92 }));
    capMesh.position.y = NUT * 0.8;
    root.add(capMesh);
    const stem = new CatmullRomCurve3([
      new Vector3(0, NUT * 0.8 + capR * 0.7, 0),
      new Vector3(0.0006, NUT * 0.8 + capR * 0.7 + 0.003, 0),
      new Vector3(0.0022, NUT * 0.8 + capR * 0.7 + 0.0052, 0.0004),
    ]);
    root.add(
      new Mesh(
        new TubeGeometry(stem, 12, 0.0011, 10, false),
        new MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.9 }),
      ),
    );
    root.position.y = -NUT / 2;
    const outer = new Group();
    outer.add(root);
    return outer;
  },
  icon: { yaw: 0, pitch: 15, roll: -18 },
});
