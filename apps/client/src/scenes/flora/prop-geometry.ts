import type { GroundCoverDef, Placeholder } from '@fch/content';
import { createRng } from '@fch/shared';
import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { valueNoise } from '../gathering/node-geometry';
import { MeshBuilder, shade } from './mesh-builder';
import { buildOrganicShape, type Build, NEAR } from './prop-shapes';
import { CARD } from './textures';

type Cover = Pick<GroundCoverDef, 'id' | 'form' | 'color' | 'colorAlt'>;

/**
 * Placeholder ground cover, one unit across (instances scale it by the piece's size): split
 * stones and boulders, frost-killed fern fans, dead grass and reed tussocks, bare twiggy
 * shrubs, leaf drifts and fallen branches. Fronds, blades and leaves are alpha-tested cards. Generated in code from the content's form and colours.
 */
export function buildCoverGeometry(c: Cover): BufferGeometry {
  const b = new MeshBuilder();
  const rng = createRng(`cover-model/${c.id}`);
  const base = new Color(c.color);
  const alt = new Color(c.colorAlt ?? c.color);
  switch (c.form) {
    case 'STONE':
      b.blob(
        new Vector3(0, 0.12, 0),
        new Vector3(0.5, 0.32, 0.42),
        base,
        () => rng.float(0.85, 1.12),
        2,
        true,
      );
      break;
    case 'BOULDER': {
      // Two halves of a split rock: worn round, with broad dents and a rough skin.
      const worn = (seed: number) => (_: number, v: Vector3) =>
        0.84 +
        0.26 * valueNoise(v.x * 1.7, v.y * 1.7, v.z * 1.7, seed) +
        0.08 * valueNoise(v.x * 5, v.y * 5, v.z * 5, seed + 1);
      // Moss lies on what faces up, thicker in the dents, with a ragged edge.
      const mossy = (stone: Color, seed: number) => (v: Vector3) => {
        const ragged = valueNoise(v.x * 3.1, v.y * 3.1, v.z * 3.1, seed) - 0.5;
        const t = Math.min(1, Math.max(0, (v.y + ragged * 0.9 - 0.45) / 0.25));
        return stone.clone().lerp(alt, t);
      };
      const [left, right] = [new Vector3(-0.14, 0.26, 0), new Vector3(0.2, 0.2, 0.04)];
      b.blob(left, new Vector3(0.34, 0.42, 0.46), mossy(base, 41), worn(11), 3, true);
      const half = shade(base, -0.5);
      b.blob(right, new Vector3(0.3, 0.36, 0.4), mossy(half, 43), worn(23), 3, true);
      break;
    }
    case 'FERN': {
      // Frost-killed bracken: fronds rising, then collapsing outwards.
      const fronds = 9;
      for (let i = 0; i < fronds; i++) {
        const th = (i / fronds) * Math.PI * 2 + rng.float(-0.3, 0.3);
        const dir = new Vector3(Math.cos(th), 0, Math.sin(th));
        const across = new Vector3(-dir.z, rng.float(-0.25, 0.25), dir.x).normalize();
        const len = rng.float(0.42, 0.55);
        const lift = rng.float(0.25, 0.45);
        const col = shade(base.clone().lerp(alt, rng.next()), rng.float(-1, 1));
        const tip = dir
          .clone()
          .multiplyScalar(len)
          .setY(lift * 0.2);
        b.card(
          CARD.FROND,
          new Vector3(0, 0.01, 0),
          tip,
          across,
          len * 0.75,
          col,
          new Vector3(0, lift * 0.75, 0),
        );
      }
      break;
    }
    case 'GRASS': {
      // A tussock: crossed blade cards around the clump, leaning out.
      const cards = 6;
      for (let i = 0; i < cards; i++) {
        const th = (i / cards) * Math.PI + rng.float(-0.2, 0.2);
        const across = new Vector3(Math.cos(th), 0, Math.sin(th));
        const lean = new Vector3(-across.z, 0, across.x).multiplyScalar(rng.float(-0.18, 0.18));
        const col = shade(base.clone().lerp(alt, rng.next()), rng.float(-1, 1));
        b.card(
          CARD.BLADES,
          new Vector3(0, -0.02, 0),
          new Vector3(lean.x, rng.float(0.75, 1), lean.z),
          across,
          rng.float(0.7, 0.95),
          col,
        );
      }
      break;
    }
    case 'SHRUB': {
      const stems = 8;
      for (let i = 0; i < stems; i++) {
        const th = rng.float(0, Math.PI * 2);
        const lean = rng.float(0.1, 0.45);
        const top = new Vector3(Math.cos(th) * lean, rng.float(0.55, 1), Math.sin(th) * lean);
        const mid = top
          .clone()
          .multiplyScalar(0.5)
          .add(new Vector3(rng.float(-0.06, 0.06), 0, rng.float(-0.06, 0.06)));
        b.tube([new Vector3(0, 0, 0), mid, top], [0.025, 0.014, 0.004], 3, base);
        for (let t = 0; t < 2; t++) {
          const from = mid.clone().lerp(top, rng.float(0.1, 0.9));
          const to = from
            .clone()
            .add(new Vector3(rng.float(-0.2, 0.2), rng.float(0.05, 0.2), rng.float(-0.2, 0.2)));
          b.tube([from, to], [0.008, 0.002], 3, shade(base, 0.6));
        }
      }
      break;
    }
    case 'LEAF_PILE': {
      // A low, irregular mound of leaves.
      const ring = 10;
      const centre = b.vertex(new Vector3(0, 0.1, 0), alt);
      const ids: number[] = [];
      const mid: number[] = [];
      for (let i = 0; i < ring; i++) {
        const th = (i / ring) * Math.PI * 2;
        const r = rng.float(0.38, 0.5);
        ids.push(
          b.vertex(
            new Vector3(Math.cos(th) * r, -0.01, Math.sin(th) * r),
            shade(base, rng.float(-1, 1)),
          ),
        );
        mid.push(
          b.vertex(
            new Vector3(Math.cos(th) * r * 0.5, rng.float(0.05, 0.09), Math.sin(th) * r * 0.5),
            base.clone().lerp(alt, rng.next()),
          ),
        );
      }
      for (let i = 0; i < ring; i++) {
        const j = (i + 1) % ring;
        b.tri(centre, mid[j] as number, mid[i] as number);
        b.quad(mid[i] as number, mid[j] as number, ids[j] as number, ids[i] as number);
      }
      // Loose leaves lying on and around the mound break up its outline.
      for (let i = 0; i < 16; i++) {
        const th = rng.float(0, Math.PI * 2);
        const d = rng.float(0, 0.55);
        const at = new Vector3(Math.cos(th) * d, 0.1 * (1 - d / 0.55) + 0.02, Math.sin(th) * d);
        const dir = new Vector3(rng.float(-1, 1), rng.float(-0.1, 0.2), rng.float(-1, 1))
          .normalize()
          .multiplyScalar(0.12);
        const across = new Vector3(-dir.z, rng.float(-0.2, 0.2), dir.x).normalize();
        b.card(
          CARD.LEAF,
          at,
          at.clone().add(dir),
          across,
          0.1,
          shade(base.clone().lerp(alt, rng.next()), rng.float(-1, 1)),
        );
      }
      break;
    }
    case 'BRANCH': {
      const a = new Vector3(-0.5, 0.04, 0);
      const m = new Vector3(0, 0.05, rng.float(-0.06, 0.06));
      const e = new Vector3(0.5, 0.03, rng.float(-0.08, 0.08));
      b.tube([a, m, e], [0.04, 0.03, 0.012], 4, base);
      for (let i = 0; i < 3; i++) {
        const from = a.clone().lerp(e, rng.float(0.2, 0.8));
        const to = from
          .clone()
          .add(new Vector3(rng.float(-0.1, 0.2), rng.float(0.02, 0.15), rng.float(-0.25, 0.25)));
        b.tube([from, to], [0.015, 0.003], 3, shade(base, 0.5));
      }
      break;
    }
  }
  return b.build();
}

/** A triangular prism with its ridge along Z, filling a 1×1×1 box centred on the origin. */
function wedge(): BufferGeometry {
  const g = new CylinderGeometry(0.5, 0.5, 1, 3, 1);
  // A three-sided cylinder lying along Z, one edge up: the ridge.
  g.rotateX(Math.PI / 2);
  g.rotateZ(Math.PI);
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const size = new Vector3();
  box.getSize(size);
  const centre = new Vector3();
  box.getCenter(centre);
  g.translate(-centre.x, -centre.y, -centre.z);
  g.scale(1 / size.x, 1 / size.y, 1 / size.z);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/**
 * Segments round a shape `across` metres wide: a tent peg needs far fewer than a wheel, and every
 * copy of a prop in a ring is drawn at once (#259).
 */
const roundness = (across: number, least: number, most: number) =>
  Math.round(least + (most - least) * Math.min(1, across / 0.4));

/**
 * A placeholder model from its content primitives (boxes, cylinders, cones, spheres, wedges),
 * merged into one vertex-coloured, UV-mapped geometry (drawn with the stone material).
 */
export function buildPlaceholderGeometry(shapes: Placeholder): BufferGeometry {
  const parts = buildPlaceholderParts(shapes);
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** The same model primitive by primitive.  */
export function buildPlaceholderParts(shapes: Placeholder, how: Build = NEAR): BufferGeometry[] {
  return shapes.map((s, i) => {
    let g: BufferGeometry;
    // Built to size already, so their corners, folds and thickness are not stretched.
    let toSize = false;
    switch (s.shape) {
      case 'BOX':
        // Corners rounder than this show; finer ones are slats and book covers, seen as sharp.
        toSize = s.bevel !== undefined && s.bevel >= 0.012;
        g =
          toSize && s.bevel
            ? new RoundedBoxGeometry(
                ...s.size,
                s.bevel < 0.1 ? 1 : 2,
                Math.min(s.bevel, Math.min(...s.size) / 2),
              )
            : new BoxGeometry(1, 1, 1);
        break;
      case 'CYLINDER':
        g = new CylinderGeometry(0.5, 0.5, 1, roundness(Math.max(s.size[0], s.size[2]), 5, 18));
        break;
      case 'CONE':
        g = new ConeGeometry(0.5, 1, 10);
        break;
      case 'SPHERE':
        g = new SphereGeometry(
          0.5,
          roundness(Math.max(...s.size), 6, 16),
          roundness(Math.max(...s.size), 4, 11),
        );
        break;
      case 'WEDGE':
        g = wedge();
        break;
      default:
        toSize = true;
        g = buildOrganicShape({ ...s, shape: s.shape }, `${i}/${s.at.join()}`, how);
    }
    g = g.index ? g.toNonIndexed() : g;
    const c = new Color(s.color);
    const n = g.attributes.position!.count;
    const colors = new Float32Array(n * 3);
    const top = s.colorTop ? new Color(s.colorTop) : c;
    // Taken before the shape is turned: "top" is its own.
    const y = g.attributes.position!;
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const here = new Color();
    for (let v = 0; v < n; v++) {
      const up = max.y > min.y ? (y.getY(v) - min.y) / (max.y - min.y) : 0;
      here.lerpColors(c, top, up).toArray(colors, v * 3);
    }
    const m = new Matrix4().compose(
      new Vector3(...s.at),
      new Quaternion().setFromEuler(new Euler(...(s.rotation ?? [0, 0, 0]))),
      toSize ? new Vector3(1, 1, 1) : new Vector3(...s.size),
    );
    g.applyMatrix4(m);
    const tone = g.attributes.color?.array;
    if (s.stain) {
      const at = g.attributes.position!;
      const soot = new Color(s.stain.color);
      const ashen = new Color();
      for (let v = 0; v < n; v++) {
        // Tongues round the shape, each of its own height.
        const th = Math.atan2(at.getZ(v) - s.at[2], at.getX(v) - s.at[0]);
        const lick = 0.5 * Math.sin(th * 3 + i) + 0.5 * Math.sin(th * 7 + i * 2.3);
        const edge = s.stain.height + s.stain.ragged * lick;
        const k = Math.min(1, Math.max(0, 0.5 + (edge - at.getY(v)) / 0.16));
        // Streaked: burnt through here, ash or bare wood there.
        const streak = 1 + 0.28 * Math.sin(th * 5 + at.getY(v) * 2.6 + i);
        here
          .fromArray(colors, v * 3)
          .lerp(ashen.copy(soot).multiplyScalar(streak), k)
          .toArray(colors, v * 3);
      }
    }
    if (tone) for (let i = 0; i < colors.length; i++) colors[i]! *= tone[i]!;
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    return g;
  });
}
