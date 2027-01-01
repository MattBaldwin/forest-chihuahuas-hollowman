import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  TorusGeometry,
  Vector3,
} from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { deform, paint, smoothNormals, sweep } from '../kit/geometry';
import { bakeTransforms, reduceScans } from '../kit/kit';
import { paintedTexture } from '../kit/canvas';
import { fbm3 } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * A drowned man's thigh waders, the pair left standing. Each is the hiking boot's scanned rubber
 * boot (Poly Haven "Rubber Boots", left) kept whole and drawn up past the knee, in dark olive
 * rubber: wet-glossy, river mud drying pale up to the calf, green slime in the creases at the
 * ankle. A webbing strap with a rusted buckle hangs from the top of each, where it would have
 * clipped to a belt.
 */

/** Metres above the sole where the foot ends and the shaft is drawn up from. */
const ANKLE = 0.12;
/** How much taller the shaft is made. */
const STRETCH = 2.1;
/** How much wider it opens toward the thigh. */
const FLARE = 0.35;
const SOLE = 0.02;

/** Green slime, linear. */
function slimeC(c: number): number {
  return [0.035, 0.07, 0.015][c]!;
}

/** A copy of `g` mirrored in x, its triangles rewound so it still faces outward. */
function mirrored(g: BufferGeometry): BufferGeometry {
  const m = g.clone();
  m.scale(-1, 1, 1);
  const index = m.getIndex();
  if (index) {
    for (let i = 0; i + 2 < index.count; i += 3) {
      const b = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, b);
    }
  } else {
    for (const attr of Object.values(m.attributes)) {
      const n = attr.itemSize;
      const arr = attr.array as Float32Array;
      for (let v = 0; v + 2 < attr.count; v += 3) {
        for (let c = 0; c < n; c++) {
          const a = (v + 1) * n + c;
          const b = (v + 2) * n + c;
          const t = arr[a]!;
          arr[a] = arr[b]!;
          arr[b] = t;
        }
      }
    }
  }
  return m;
}

export default defineItemModel({
  asset: 'models/items/drowned-mans-waders',
  uses: ['models/items/hiking-boots', ...surfaceRefs('canvas'), ...surfaceRefs('rust')],
  async build(kit) {
    const root = new Group();
    const scan = await kit.scan('models/items/hiking-boots');
    // Thinned before it is made finer: the bake thins scans only after the build, and the
    // tessellated shaft is no longer one (#341's ground limit). Nothing changes at full detail.
    await reduceScans(scan, kit.detail);
    const [boot] = bakeTransforms(scan);
    if (!boot) throw new Error('drowned-mans-waders: no mesh');
    const g = boot.geometry;
    g.computeBoundingBox();
    const box0 = g.boundingBox as Box3;
    const floor = box0.min.y;
    const height0 = box0.max.y - floor;
    const centre0 = box0.getCenter(new Vector3());

    // The shaft's own axis: the middle of its top ring, to flare around.
    const pos = g.getAttribute('position');
    const top0: Vector3[] = [];
    for (let i = 0; i < pos.count; i++)
      if (pos.getY(i) > box0.max.y - 0.01) top0.push(new Vector3(pos.getX(i), 0, pos.getZ(i)));
    const axis = new Box3().setFromPoints(top0).getCenter(new Vector3());

    deform(g, (p) => {
      const h = p.y - floor;
      if (h <= ANKLE) return p;
      const up = (h - ANKLE) / (height0 - ANKLE); // 0 at the ankle, 1 at the old top
      const widen = 1 + FLARE * up * up;
      return new Vector3(
        axis.x + (p.x - axis.x) * widen,
        floor + ANKLE + (h - ANKLE) * STRETCH,
        axis.z + (p.z - axis.z) * widen,
      );
    });
    // Finer triangles up the stretched shaft, so the mud's broken edge, the waterline and the
    // runs can be painted in vertex colour.
    const fine = new TessellateModifier(kit.edge(0.006), kit.segments(8, 1)).modify(g);
    boot.geometry = fine;
    smoothNormals(fine);
    const height = ANKLE + (height0 - ANKLE) * STRETCH;
    paint(fine, (p) => {
      const h = p.y - floor;
      if (h < SOLE) return [0.012, 0.011, 0.01];
      const n = 0.5 + 0.5 * fbm3(p.x * 30, p.y * 30, p.z * 30, 4, 91);
      const flake = fbm3(p.x * 45, p.y * 45, p.z * 45, 3, 98);
      // Round the shaft: runs and the splash edge follow it.
      const around = Math.atan2(p.z - axis.z, p.x - axis.x);
      // Mud up to the calf, its edge broken: the line wanders, and spatter flies above it.
      const mudLine =
        0.19 +
        0.05 * fbm3(p.x * 12, 0, p.z * 12, 3, 92) +
        0.025 * fbm3(p.x * 60, 0, p.z * 60, 2, 93);
      const spatter =
        h > mudLine &&
        h < mudLine + 0.07 &&
        fbm3(p.x * 140, p.y * 140, p.z * 140, 2, 94) > 0.32 - (h - mudLine) * 2
          ? 1
          : 0;
      const mud =
        h < mudLine
          ? Math.min(1, (mudLine - h) / 0.015) * (flake < -0.3 && h > 0.06 ? 0.15 : 1)
          : spatter * 0.85;
      // A waterline high on the thigh where the river stood: a thin ring of pale silt...
      const water =
        0.43 + 0.012 * Math.sin(around * 3 + 1) + 0.006 * fbm3(p.x * 40, 0, p.z * 40, 2, 95);
      const ring = Math.max(0, 1 - Math.abs(h - water) / 0.006) * (0.6 + 0.4 * n);
      // ...and dried runs from it, down toward the mud, thinning as they fall.
      const lane = fbm3(Math.cos(around) * 9, Math.sin(around) * 9, 0, 2, 96);
      const run =
        h < water && h > mudLine && lane > 0.38
          ? Math.pow((h - mudLine) / (water - mudLine), 1.5) * 0.55
          : 0;
      // Slime in the creases over the foot.
      const slime = h < ANKLE * 1.2 && n > 0.62 ? (n - 0.62) * 2.5 : 0;
      const rubber: [number, number, number] = [0.03, 0.036, 0.023];
      // Dried mud pale at its top, darker and wetter low down.
      const dry = Math.min(1, Math.max(0, (h - 0.04) / 0.12));
      // Patchy: flakes fallen off to the rubber, cracks dark through the rest.
      const crack = Math.abs(fbm3(p.x * 90, p.y * 90, p.z * 90, 2, 99)) < 0.03 ? 0.45 : 1;
      const m = (0.35 + 0.65 * dry * n) * crack;
      const mudC: [number, number, number] = [0.06 + 0.17 * m, 0.045 + 0.13 * m, 0.03 + 0.09 * m];
      const siltC: [number, number, number] = [0.2, 0.17, 0.13];
      return [0, 1, 2].map((c) => {
        let r = rubber[c]! + (siltC[c]! - rubber[c]!) * Math.max(ring, run);
        r = r + (mudC[c]! - r) * mud;
        return r + (slimeC(c) - r) * slime;
      }) as [number, number, number];
    });
    // Wet rubber, its shine uneven: glossy in patches, dulled where silt dried on it.
    boot.material = new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      roughnessMap: paintedTexture(
        256,
        (ctx, size) => {
          const img = ctx.createImageData(size, size);
          for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
              const v = fbm3(x / 22, y / 22, 0, 4, 97);
              const r = Math.round(255 * Math.min(0.85, Math.max(0.22, 0.45 + 0.6 * v)));
              const i = (y * size + x) * 4;
              img.data[i] = r;
              img.data[i + 1] = r;
              img.data[i + 2] = r;
              img.data[i + 3] = 255;
            }
          ctx.putImageData(img, 0, 0);
        },
        { color: false },
      ),
      metalness: 0,
      vertexColors: true,
    });

    fine.computeBoundingBox();
    const box = fine.boundingBox as Box3;
    const topY = box.max.y;
    const rim: Vector3[] = [];
    const finePos = fine.getAttribute('position');
    for (let i = 0; i < finePos.count; i++)
      if (finePos.getY(i) > topY - 0.008)
        rim.push(new Vector3(finePos.getX(i), finePos.getY(i), finePos.getZ(i)));
    const rimBox = new Box3().setFromPoints(rim);
    const rimCentre = rimBox.getCenter(new Vector3());
    const rimSize = rimBox.getSize(new Vector3());

    const wader = new Group();
    wader.add(boot);
    // The top folded over: a cuff of the same rubber, measured off the shaft all round, so it
    // follows the real (slanted) top rather than sitting on it like a ring.
    const BINS = kit.segments(48, 16);
    const CUFF = 0.045;
    const FOLD: [number, number][] = [
      // (out from the shaft's surface, up from its top), inside to outside over the fold
      [-0.0032, -0.006],
      [-0.0026, 0.0015],
      [0, 0.0052],
      [0.0034, 0.0022],
      [0.0042, -0.012],
      [0.0042, -CUFF + 0.004],
      [0.0034, -CUFF],
      [0.0006, -CUFF - 0.0008],
    ];
    // The shaft's outer radius round its axis, at each angle and a few depths below the top.
    const DEPTHS = [0, 0.012, 0.024, 0.036, CUFF + 0.002];
    const radiusAt: number[][] = DEPTHS.map(() => new Array(BINS).fill(0));
    const topAt: number[] = new Array(BINS).fill(-Infinity);
    for (let i = 0; i < finePos.count; i++) {
      const x = finePos.getX(i) - rimCentre.x;
      const z = finePos.getZ(i) - rimCentre.z;
      const bin = Math.floor(((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1) * BINS) % BINS;
      topAt[bin] = Math.max(topAt[bin]!, finePos.getY(i));
    }
    for (let i = 0; i < finePos.count; i++) {
      const x = finePos.getX(i) - rimCentre.x;
      const z = finePos.getZ(i) - rimCentre.z;
      const bin = Math.floor(((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1) * BINS) % BINS;
      const down = topAt[bin]! - finePos.getY(i);
      DEPTHS.forEach((d, k) => {
        if (Math.abs(down - d) < 0.007)
          radiusAt[k]![bin] = Math.max(radiusAt[k]![bin]!, Math.hypot(x, z));
      });
    }
    // Fill any empty bin from its neighbours.
    for (const row of [...radiusAt, topAt])
      for (let j = 0; j < BINS; j++)
        if (!Number.isFinite(row[j]!) || row[j] === 0) row[j] = row[(j + BINS - 1) % BINS]!;
    const radiusDown = (bin: number, down: number) => {
      const d = Math.max(0, Math.min(CUFF + 0.002, down));
      let k = 0;
      while (k + 2 < DEPTHS.length && DEPTHS[k + 1]! < d) k++;
      const f = (d - DEPTHS[k]!) / (DEPTHS[k + 1]! - DEPTHS[k]!);
      return radiusAt[k]![bin]! + (radiusAt[k + 1]![bin]! - radiusAt[k]![bin]!) * f;
    };
    const cuffPos: number[] = [];
    const cuffIdx: number[] = [];
    for (let j = 0; j <= BINS; j++) {
      const bin = j % BINS;
      const a = ((bin + 0.5) / BINS) * Math.PI * 2;
      for (const [out, up] of FOLD) {
        const r = radiusDown(bin, -up) + out;
        cuffPos.push(
          rimCentre.x + Math.cos(a) * r,
          topAt[bin]! + up,
          rimCentre.z + Math.sin(a) * r,
        );
      }
    }
    const m = FOLD.length;
    for (let j = 0; j < BINS; j++)
      for (let k = 0; k + 1 < m; k++) {
        const p0 = j * m + k;
        const p1 = (j + 1) * m + k;
        cuffIdx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1);
      }
    const cuffUv: number[] = [];
    for (let j = 0; j <= BINS; j++) for (let k = 0; k < m; k++) cuffUv.push((j / BINS) * 3, k / m);
    const cuff = new BufferGeometry();
    cuff.setAttribute('position', new BufferAttribute(new Float32Array(cuffPos), 3));
    cuff.setAttribute('uv', new BufferAttribute(new Float32Array(cuffUv), 2));
    cuff.setIndex(cuffIdx);
    smoothNormals(cuff);
    paint(cuff, (p) => {
      const n = 0.5 + 0.5 * fbm3(p.x * 40, p.y * 40, p.z * 40, 3, 100);
      return [0.03 + 0.008 * n, 0.036 + 0.008 * n, 0.023 + 0.005 * n];
    });
    wader.add(new Mesh(cuff, boot.material));
    const DEEP = 0.09;
    const lining = new CylinderGeometry(1, 1, DEEP, kit.segments(48, 24), kit.segments(8, 1), true);
    lining.translate(0, -DEEP / 2, 0);
    paint(lining, (p) => {
      const k = 0.05 + 0.95 * Math.pow(1 + p.y / DEEP, 3);
      return [k, k, k];
    });
    const inside = new Mesh(
      lining,
      new MeshStandardMaterial({
        color: 0x2a2c24,
        roughness: 0.5,
        side: DoubleSide,
        vertexColors: true,
      }),
    );
    inside.scale.set(rimSize.x * 0.46, 1, rimSize.z * 0.46);
    inside.position.copy(rimCentre).setY(topY + 0.001);
    wader.add(inside);
    const dark = new Mesh(
      new CircleGeometry(1, kit.segments(48, 24)),
      new MeshStandardMaterial({ color: 0x020302, roughness: 1 }),
    );
    dark.rotation.x = -Math.PI / 2;
    dark.scale.set(rimSize.x * 0.46, rimSize.z * 0.46, 1);
    dark.position.copy(rimCentre).setY(topY + 0.001 - DEEP);
    wader.add(dark);

    // The strap: from the rim's outer side, a loop of webbing hanging down, a buckle on it.
    const webbing = await kit.surface('canvas', {
      repeat: [1, 6],
      color: 0xa89a70,
      roughness: 0.9,
      normalScale: 1.2,
    });
    // On the outer front (−x and toward the toe on the left wader; its mirror puts the right
    // one's on its outer front too), where the icon's camera sees it.
    // Anchored on the shaft itself, a little below the top, at its outermost point toward the
    // outer front, and stood just off it.
    let strapTop = new Vector3(rimCentre.x - rimSize.x / 2, topY - 0.02, rimCentre.z);
    let best = -Infinity;
    for (let i = 0; i < finePos.count; i++) {
      const y = finePos.getY(i);
      if (Math.abs(y - (topY - 0.02)) > 0.006) continue;
      const x = finePos.getX(i);
      const z = finePos.getZ(i);
      const score = -(x - rimCentre.x) + 0.6 * (z - rimCentre.z);
      if (score > best) {
        best = score;
        strapTop = new Vector3(x, y, z);
      }
    }
    const out = new Vector3(strapTop.x - rimCentre.x, 0, strapTop.z - rimCentre.z).normalize();
    strapTop.addScaledVector(out, 0.0095);
    const strap = sweep({
      path: (t) =>
        strapTop
          .clone()
          .add(new Vector3(-0.012 * Math.sin(t * Math.PI) - 0.004 * t, -0.16 * t, 0.01 * t)),
      radius: (t) => {
        const d = Math.min(t, 1 - t);
        return 0.016 * (d < 0.02 ? 0.3 + 0.7 * Math.sqrt(d / 0.02) : 1);
      },
      lengthSegments: kit.segments(40, 8),
      radialSegments: kit.segments(16, 6),
      uRepeat: 1,
      vScale: 0.05,
    });
    // Flattened into a band: thin across x.
    deform(strap, (p) => {
      const t = (strapTop.y - p.y) / 0.16;
      const c = strapTop.x - 0.012 * Math.sin(Math.max(0, Math.min(1, t)) * Math.PI) - 0.004 * t;
      return p.setX(c + (p.x - c) * 0.18);
    });
    smoothNormals(strap);
    wader.add(new Mesh(strap, webbing));
    const rust = await kit.surface('rust', { repeat: [1, 1], roughness: 0.8, metalness: 0.4 });
    const buckle = new Mesh(
      new TorusGeometry(0.018, 0.003, kit.segments(8, 3), kit.segments(4, 4)),
      rust,
    );
    buckle.rotation.set(0, Math.PI / 2, Math.PI / 4);
    buckle.position.copy(strapTop).add(new Vector3(-0.01, -0.08, 0.005));
    wader.add(buckle);

    // The pair: the right one the left mirrored in its geometry (a negative scale would turn it
    // inside out wherever transforms are baked), a little apart, one toed out.
    const gap = box.max.x - box.min.x;
    const right = new Group();
    for (const mesh of bakeTransforms(wader))
      right.add(new Mesh(mirrored(mesh.geometry), mesh.material));
    wader.position.x = -gap * 0.55 - centre0.x;
    wader.rotation.y = 0.12;
    right.position.x = gap * 0.55 + centre0.x;
    right.rotation.y = -0.25;
    root.add(wader, right);
    root.position.y = -floor - height / 2;
    return root;
  },
  icon: { yaw: -35, pitch: 28, roll: 0, zoom: 0.95 },
});
