import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, Vector2, Vector3 } from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { deform, displace, paint, smoothNormals, sweep } from '../kit/geometry';
import { fbm3, noise3 } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * An orchard pruning hook: a long, slightly crooked pole of weathered, silvered ash (Poly Haven
 * "Rough Wood", greyed), bound with cord where the hands go, with a rusted iron socket held by two
 * rivets, and a broad billhook blade that sweeps forward and curls back into a hook. The blade is
 * drawn from the side and thinned to a ground edge along its inner curve, the maul's way; it is
 * dark with old rust, with a wide bright band where the edge has been honed and worn.
 */

/** Pole, metres along y. */
const POLE_BOTTOM = -0.62;
const POLE_TOP = 0.46;
/** Socket: from the pole's top, down. */
const SOCKET = 0.13;
/** The blade drawn larger than life, as the maul's head is, so the hook reads at phone size. */
const BLADE_SCALE = 2.3;
/** The pole's radius at its foot, and the socket's at its mouth. */
const POLE_R = 0.0217;
const SOCKET_R = 0.0255;
/** Half the blade's thickness at its back (x). */
const BACK_HALF = 0.005;
/** Where the hands go: cord-bound stretches of the pole, as [from, to] in t along it. */
const GRIPS: readonly [number, number][] = [
  [0.04, 0.2],
  [0.58, 0.7],
];

/** The pole's bends: (t, x, z) control points, joined straight, so it is crooked, not bowed. */
const BENDS: readonly [number, number, number][] = [
  [0, 0, 0],
  [0.28, 0.011, -0.004],
  [0.52, 0.004, 0.006],
  [0.78, 0.013, 0.002],
  [1, 0, 0],
];

function poleAt(t: number): Vector3 {
  let i = 0;
  while (i + 2 < BENDS.length && (BENDS[i + 1] as [number, number, number])[0] < t) i++;
  const [ta, xa, za] = BENDS[i] as [number, number, number];
  const [tb, xb, zb] = BENDS[i + 1] as [number, number, number];
  const k = (t - ta) / (tb - ta);
  return new Vector3(
    xa + (xb - xa) * k,
    POLE_BOTTOM + t * (POLE_TOP - POLE_BOTTOM),
    za + (zb - za) * k,
  );
}

/** The blade's side profile in (z, y), from the socket up: its back, the hook, its inner edge. */
function bladeProfile(): { shape: Shape; edge: (z: number, y: number) => number } {
  const outer: [number, number][] = [];
  const inner: [number, number][] = [];
  // The back rises from the socket and curls forward and down into the hook's point.
  const n = 28;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const a = Math.PI * 0.95 * t; // how far round the curl
    const r = 0.11 - 0.035 * t;
    outer.push([0.06 - Math.cos(a) * r + 0.05 * t, 0.02 + Math.sin(a) * r * 1.5]);
    const w = 0.048 * (1 - t) ** 0.7 + 0.003; // the blade's width, to nothing at the point
    const ri = r - w;
    inner.push([0.06 - Math.cos(a) * ri + 0.05 * t, 0.02 + Math.sin(a) * ri * 1.5]);
  }
  const pts = [...outer, ...inner.slice(0, -1).reverse()];
  // Down to the socket's tang.
  pts.push([0.0, 0.0], [-0.012, 0.0], [-0.012, 0.03]);
  const shape = new Shape(pts.map(([z, y]) => new Vector2(z, y)));
  // Distance (in the profile) from the inner curve: the ground edge is along it.
  const edge = (z: number, y: number) => {
    let best = Infinity;
    for (let i = 0; i + 1 < inner.length; i++) {
      const [az, ay] = inner[i] as [number, number];
      const [bz, by] = inner[i + 1] as [number, number];
      const dz = bz - az;
      const dy = by - ay;
      const t = Math.max(0, Math.min(1, ((z - az) * dz + (y - ay) * dy) / (dz * dz + dy * dy)));
      best = Math.min(best, Math.hypot(z - az - dz * t, y - ay - dy * t));
    }
    return best;
  };
  return { shape, edge };
}

export default defineItemModel({
  asset: 'models/items/orchard-pruning-hook',
  uses: [...surfaceRefs('split-wood'), ...surfaceRefs('rust'), ...surfaceRefs('canvas')],
  async build(kit) {
    const root = new Group();

    // Pole: long, a little crooked, silver-grey with age.
    const pole = sweep({
      path: poleAt,
      radius: (t, a) => {
        const r = POLE_R - 0.004 * t;
        const capT = 0.006;
        const d = Math.min(t, 1 - t);
        const close = d < capT ? Math.sqrt(1 - Math.pow(1 - d / capT, 2)) : 1;
        return r * close * (1 + 0.02 * noise3(a * 2, t * 40, 0, 81));
      },
      lengthSegments: kit.segments(160, 40),
      radialSegments: kit.segments(24, 8),
      uRepeat: 1,
      vScale: 0.5,
    });
    // Long grain in the grey, darker checks along it, and the wood worn pale and smooth where the
    // hands slide between the grips.
    paint(pole, (p) => {
      const grain = fbm3(p.x * 300, p.y * 4, p.z * 300, 3, 87);
      const check = Math.abs(fbm3(p.x * 120, p.y * 2.5, p.z * 120, 2, 88)) < 0.03 ? 0.45 : 1;
      const t = (p.y - POLE_BOTTOM) / (POLE_TOP - POLE_BOTTOM);
      const worn = Math.exp(-Math.pow((t - 0.38) / 0.14, 2)) * 0.35;
      const k = (0.78 + 0.22 * grain) * check * (1 + worn);
      return [k, k * 0.97, k * 0.92];
    });
    const ash = await kit.surface('split-wood', {
      repeat: [1, 1],
      color: 0xb4aca0,
      roughness: 0.85,
      normalScale: 1.4,
      vertexColors: true,
    });
    root.add(new Mesh(pole, ash));

    // Socket: a tapered iron sleeve over the pole's top, with a nail through it.
    const iron = await kit.surface('rust', {
      repeat: [1, 1],
      color: 0x7a5a44,
      roughness: 0.85,
      metalness: 0.25,
    });
    const socket = sweep({
      path: (t) => new Vector3(0, POLE_TOP - SOCKET + t * (SOCKET + 0.02), 0),
      radius: (t, a) => {
        const r = SOCKET_R - 0.008 * t;
        const lip = t < 0.05 ? 1.1 : 1;
        const d = 1 - t;
        const pitted = 1 + 0.03 * fbm3(a * 2, t * 20, 0, 3, 84);
        return r * lip * pitted * (d < 0.04 ? Math.sqrt(d / 0.04) : 1);
      },
      lengthSegments: kit.segments(48, 8),
      radialSegments: kit.segments(24, 8),
      uRepeat: 1,
      vScale: 0.1,
    });
    root.add(new Mesh(socket, iron));

    const rivet = new MeshStandardMaterial({ color: 0x5c5650, metalness: 0.7, roughness: 0.45 });
    // Two rivets through the socket, one low and one high, on opposite faces: domed heads.
    for (const [y, side] of [
      [POLE_TOP - SOCKET + 0.03, 1],
      [POLE_TOP - SOCKET + 0.085, -1],
    ] as const) {
      const out = SOCKET_R - 0.008 * ((y - (POLE_TOP - SOCKET)) / (SOCKET + 0.02));
      const head = sweep({
        path: (t) => new Vector3(side * (out - 0.001 + t * 0.005), y, 0),
        radius: (t) => 0.0062 * Math.sqrt(Math.max(0, 1 - t * t)),
        lengthSegments: kit.segments(8, 3),
        radialSegments: kit.segments(14, 6),
      });
      root.add(new Mesh(head, rivet));
    }

    // Cord bound round the pole where the hands go: a close helix of turns, each a ridge.
    const cord = await kit.surface('canvas', {
      repeat: [2, 10],
      color: 0x6b5a44,
      roughness: 0.9,
      normalScale: 1.2,
    });
    for (const [t0, t1] of GRIPS) {
      const turns = Math.round(((t1 - t0) * (POLE_TOP - POLE_BOTTOM)) / 0.006);
      const grip = sweep({
        path: (t) => poleAt(t0 + (t1 - t0) * t),
        radius: (t, a) => {
          const r = POLE_R - 0.004 * (t0 + (t1 - t0) * t) + 0.0024;
          const ridge = Math.pow(Math.abs(Math.cos(a / 2 - t * Math.PI * turns)), 0.35);
          const d = Math.min(t, 1 - t);
          const close = d < 0.02 ? 0.86 + 0.14 * (d / 0.02) : 1;
          return r * close * (0.94 + 0.06 * ridge);
        },
        lengthSegments: kit.segments(turns * 6, 12),
        radialSegments: kit.segments(24, 8),
        uRepeat: 1,
        vScale: 0.05,
      });
      root.add(new Mesh(grip, cord));
    }

    // Blade: the profile extruded through its back's thickness, thinned to the inner edge.
    const { shape, edge } = bladeProfile();
    const depth = BACK_HALF * 2;
    const blade = new TessellateModifier(kit.edge(0.003), 14).modify(
      new ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness: 0.001,
        bevelSize: 0.001,
        bevelSegments: kit.segments(2, 1),
        curveSegments: kit.segments(6, 2),
      }),
    );
    const bladeY = POLE_TOP + 0.01;
    deform(blade, (p) => {
      const d = edge(p.x, p.y);
      const half = BACK_HALF * Math.min(1, 0.15 + d / 0.02);
      const across = -((p.z - depth / 2) / BACK_HALF) * half;
      return new Vector3(across, bladeY + p.y * BLADE_SCALE, p.x * BLADE_SCALE);
    });
    if (kit.detail >= 1) displace(blade, (p) => 0.0003 * fbm3(p.x * 80, p.y * 80, p.z * 80, 3, 82));
    smoothNormals(blade);
    paint(blade, (p) => {
      const d = edge(p.z / BLADE_SCALE, (p.y - bladeY) / BLADE_SCALE);
      const band = 0.009 + 0.002 * noise3(p.y * 40, p.z * 40, 0, 85);
      const honed = d < band ? Math.pow(1 - d / band, 0.6) : 0;
      // Old rust in patches over dark iron, pitted.
      const patch = Math.min(1, Math.max(0, 0.5 + 1.6 * fbm3(p.x * 25, p.y * 25, p.z * 25, 4, 83)));
      const pit = Math.max(0, fbm3(p.x * 220, p.y * 220, p.z * 220, 2, 86) - 0.25) * 0.6;
      const base: [number, number, number] = [
        (0.05 + 0.1 * patch) * (1 - pit),
        (0.045 + 0.035 * patch) * (1 - pit),
        (0.04 + 0.005 * patch) * (1 - pit),
      ];
      const k = honed;
      return [
        base[0] + (0.78 - base[0]) * k,
        base[1] + (0.76 - base[1]) * k,
        base[2] + (0.72 - base[2]) * k,
      ];
    });
    root.add(
      new Mesh(
        blade,
        new MeshStandardMaterial({
          color: 0xffffff,
          metalness: 0.6,
          roughness: 0.5,
          vertexColors: true,
        }),
      ),
    );
    return root;
  },
  icon: { yaw: 80, pitch: 20, roll: 24, zoom: 1.05 },
});
