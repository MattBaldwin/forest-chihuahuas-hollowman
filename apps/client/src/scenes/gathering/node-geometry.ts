import type { ResourceNodeDef } from '@fch/content';
import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { MeshBuilder, shade } from '../flora/mesh-builder';
import { CARD } from '../flora/textures';

type Node = Pick<ResourceNodeDef, 'id' | 'form' | 'color' | 'colorAlt'>;

/** Which material pair a node form is drawn with. */
export type NodeSurface = 'WOOD' | 'STONE' | 'METAL';

export function nodeSurface(form: ResourceNodeDef['form']): NodeSurface {
  switch (form) {
    case 'STONE_PILE':
    case 'BONE_PILE':
      return 'STONE';
    case 'SCRAP_HEAP':
      return 'METAL';
    default:
      return 'WOOD';
  }
}

/** A flat disc facing `normal` (a log's sawn end), in the solid group. */
function disc(
  b: MeshBuilder,
  centre: Vector3,
  normal: Vector3,
  radius: number,
  color: Color,
  sides = 8,
): void {
  const n = normal.clone().normalize();
  const u = new Vector3(0, 1, 0).cross(n);
  if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
  u.normalize();
  const v = n.clone().cross(u).normalize();
  // End grain: rings drawn from the middle of the bark texture, darker towards the rim.
  const mid = b.vertex(centre, shade(color, 0.25), 0.5, 0.5);
  const rim: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const p = centre
      .clone()
      .addScaledVector(u, Math.cos(a) * radius)
      .addScaledVector(v, Math.sin(a) * radius);
    rim.push(b.vertex(p, shade(color, -0.35), 0.5 + Math.cos(a) * 0.08, 0.5 + Math.sin(a) * 0.08));
  }
  for (let i = 0; i < sides; i++) b.tri(mid, rim[i] as number, rim[(i + 1) % sides] as number);
}

/** A thin box (a metal sheet, a crate slat) centred on `centre`, turned by yaw then tilt. */
function box(
  b: MeshBuilder,
  centre: Vector3,
  size: Vector3,
  yaw: number,
  tilt: number,
  color: Color,
): void {
  const corners: number[] = [];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  for (let i = 0; i < 8; i++) {
    const x = (i & 1 ? 0.5 : -0.5) * size.x;
    const y0 = (i & 2 ? 0.5 : -0.5) * size.y;
    const z0 = (i & 4 ? 0.5 : -0.5) * size.z;
    // Tilt about X, then turn about Y.
    const y = y0 * ct - z0 * st;
    const z = y0 * st + z0 * ct;
    const p = new Vector3(centre.x + x * c + z * s, centre.y + y, centre.z - x * s + z * c);
    corners.push(b.vertex(p, shade(color, (i % 3) * 0.2 - 0.2), x * 2 + 0.5, z * 2 + 0.5));
  }
  // Listed counter-clockwise seen from inside; drawn reversed, so faces point outwards.
  const q = (a: number, b2: number, c2: number, d: number) =>
    b.quad(corners[d]!, corners[c2]!, corners[b2]!, corners[a]!);
  q(0, 1, 3, 2);
  q(4, 6, 7, 5);
  q(0, 4, 5, 1);
  q(2, 3, 7, 6);
  q(0, 2, 6, 4);
  q(1, 5, 7, 3);
}

/** A split round or branch lying from `a` to `e`, sawn at both ends. */
function round(b: MeshBuilder, a: Vector3, e: Vector3, r: number, bark: Color, cut: Color): void {
  b.tube([a, a.clone().lerp(e, 0.5), e], [r, r * 0.97, r * 0.94], 8, bark);
  const dir = e.clone().sub(a).normalize();
  disc(b, a, dir.clone().negate(), r * 1.0, cut);
  disc(b, e, dir, r * 0.94, cut);
}

function stick(b: MeshBuilder, rng: Rng, from: Vector3, to: Vector3, color: Color): void {
  const mid = from
    .clone()
    .lerp(to, 0.5)
    .add(new Vector3(rng.float(-0.03, 0.03), rng.float(0, 0.03), rng.float(-0.03, 0.03)));
  b.tube([from, mid, to], [0.018, 0.014, 0.006], 4, color);
}

/**
 * A resource node's model, one unit across (instances scale it by the node's size), generated
 * in code from its form and colours like the ground cover (art direction: stylized, readable
 * shapes, textured PBR; nothing pixelated). Group 0 is solid, group 1 alpha-tested cards.
 */
export function buildNodeGeometry(def: Node): BufferGeometry {
  const b = new MeshBuilder();
  const rng = createRng(`node-model/${def.id}`);
  const base = new Color(def.color);
  const alt = new Color(def.colorAlt ?? def.color);
  switch (def.form) {
    case 'WOOD_PILE': {
      // Split rounds stacked two deep, with a few dry sticks thrown on top.
      for (let i = 0; i < 3; i++) {
        const z = (i - 1) * 0.17 + rng.float(-0.02, 0.02);
        const half = rng.float(0.36, 0.44);
        const skew = rng.float(-0.05, 0.05);
        round(
          b,
          new Vector3(-half, 0.075, z - skew),
          new Vector3(half, 0.075, z + skew),
          0.075,
          shade(base, rng.float(-0.4, 0.4)),
          alt,
        );
      }
      for (let i = 0; i < 2; i++) {
        const z = (i - 0.5) * 0.17 + rng.float(-0.02, 0.02);
        const half = rng.float(0.3, 0.38);
        round(
          b,
          new Vector3(-half + 0.05, 0.215, z),
          new Vector3(half + 0.05, 0.22, z + rng.float(-0.04, 0.04)),
          0.07,
          shade(base, rng.float(-0.4, 0.4)),
          alt,
        );
      }
      for (let i = 0; i < 4; i++) {
        const th = rng.float(0, Math.PI);
        const len = rng.float(0.35, 0.5);
        const dir = new Vector3(Math.cos(th), 0, Math.sin(th)).multiplyScalar(len);
        const at = new Vector3(rng.float(-0.15, 0.15), rng.float(0.26, 0.31), rng.float(-0.1, 0.1));
        stick(
          b,
          rng,
          at.clone().sub(dir),
          at
            .clone()
            .add(dir)
            .setY(at.y - 0.05),
          base,
        );
      }
      break;
    }
    case 'LOG': {
      // A fallen trunk: sawn at one end, snapped at the other, broken limbs along it.
      const r = 0.075;
      const path = [
        new Vector3(-0.5, r * 0.9, 0),
        new Vector3(-0.15, r * 0.92, rng.float(-0.02, 0.02)),
        new Vector3(0.2, r * 0.85, rng.float(-0.03, 0.03)),
        new Vector3(0.5, r * 0.75, rng.float(-0.04, 0.04)),
      ];
      b.tube(path, [r, r * 0.95, r * 0.86, r * 0.6], 10, (t) => shade(base, 0.3 - t * 0.5));
      disc(b, path[0]!, new Vector3(-1, 0, 0), r, alt, 10);
      for (let i = 0; i < 3; i++) {
        const t = rng.float(0.2, 0.85);
        const from = path[1]!.clone().lerp(path[2]!, t);
        from.y += r * 0.6;
        const side = i % 2 === 0 ? 1 : -1;
        const to = from
          .clone()
          .add(
            new Vector3(
              rng.float(-0.05, 0.08),
              rng.float(0.05, 0.16),
              side * rng.float(0.08, 0.16),
            ),
          );
        b.tube([from, to], [0.022, 0.006], 5, shade(base, -0.2));
      }
      break;
    }
    case 'STONE_PILE': {
      // Loose stones heaped where frost pushed them up.
      const stones = 7;
      for (let i = 0; i < stones; i++) {
        const th = (i / stones) * Math.PI * 2 + rng.float(-0.3, 0.3);
        const d = i === 0 ? 0 : rng.float(0.18, 0.36);
        const big = i === 0 ? 0.24 : rng.float(0.09, 0.16);
        const col = shade(base.clone().lerp(alt, rng.next() * 0.7), rng.float(-0.6, 0.6));
        b.blob(
          new Vector3(Math.cos(th) * d, big * 0.55, Math.sin(th) * d),
          new Vector3(big, big * rng.float(0.6, 0.8), big * rng.float(0.8, 1.05)),
          col,
          () => rng.float(0.82, 1.12),
          2,
        );
      }
      break;
    }
    case 'FIBER_PATCH': {
      // Dry reeds with split milkweed pods on thin stalks.
      const cards = 10;
      for (let i = 0; i < cards; i++) {
        const th = (i / cards) * Math.PI + rng.float(-0.2, 0.2);
        const across = new Vector3(Math.cos(th), 0, Math.sin(th));
        const lean = new Vector3(-across.z, 0, across.x).multiplyScalar(rng.float(-0.22, 0.22));
        const col = shade(base.clone().lerp(alt, rng.next()), rng.float(-0.8, 0.8));
        b.card(
          CARD.BLADES,
          new Vector3(rng.float(-0.08, 0.08), -0.02, rng.float(-0.08, 0.08)),
          new Vector3(lean.x, rng.float(0.8, 1.05), lean.z),
          across,
          rng.float(0.55, 0.75),
          col,
        );
      }
      for (let i = 0; i < 4; i++) {
        const th = rng.float(0, Math.PI * 2);
        const top = new Vector3(Math.cos(th) * 0.18, rng.float(0.55, 0.75), Math.sin(th) * 0.18);
        b.tube([new Vector3(top.x * 0.3, 0, top.z * 0.3), top], [0.012, 0.006], 4, base);
        b.blob(
          top.clone().add(new Vector3(0, 0.05, 0)),
          new Vector3(0.035, 0.08, 0.035),
          alt,
          () => rng.float(0.9, 1.1),
          1,
        );
      }
      break;
    }
    case 'SCRAP_HEAP': {
      // Dumped junk: corrugated sheets, a drum on its side, a bent pipe, cans.
      for (let i = 0; i < 4; i++) {
        box(
          b,
          new Vector3(rng.float(-0.2, 0.2), 0.05 + i * 0.03, rng.float(-0.2, 0.2)),
          new Vector3(rng.float(0.35, 0.5), 0.012, rng.float(0.22, 0.32)),
          rng.float(0, Math.PI),
          rng.float(-0.35, 0.35),
          shade(base.clone().lerp(alt, rng.next()), rng.float(-0.5, 0.5)),
        );
      }
      const drum = new Vector3(0.18, 0.13, -0.12);
      b.tube(
        [
          drum.clone().add(new Vector3(-0.16, 0, 0.05)),
          drum.clone().add(new Vector3(0.16, 0, -0.05)),
        ],
        [0.13, 0.13],
        12,
        shade(alt, -0.2),
      );
      disc(
        b,
        drum.clone().add(new Vector3(-0.16, 0, 0.05)),
        new Vector3(-1, 0, 0.3),
        0.13,
        alt,
        12,
      );
      b.tube(
        [
          new Vector3(-0.42, 0.03, 0.2),
          new Vector3(-0.1, 0.06, 0.28),
          new Vector3(0.05, 0.22, 0.32),
        ],
        [0.025, 0.025, 0.025],
        6,
        shade(base, 0.2),
      );
      for (let i = 0; i < 3; i++) {
        const at = new Vector3(rng.float(-0.35, 0.35), 0.04, rng.float(0.05, 0.4));
        b.tube(
          [at, at.clone().add(new Vector3(0.09, 0, 0.02))],
          [0.035, 0.035],
          8,
          shade(alt, 0.3),
        );
      }
      break;
    }
    case 'BONE_PILE': {
      // Long bones half sunk in the leaves, and the curve of a few ribs.
      for (let i = 0; i < 6; i++) {
        const th = rng.float(0, Math.PI);
        const len = rng.float(0.28, 0.42);
        const dir = new Vector3(Math.cos(th), 0, Math.sin(th)).multiplyScalar(len / 2);
        const at = new Vector3(rng.float(-0.25, 0.25), 0.03 + i * 0.008, rng.float(-0.25, 0.25));
        const a = at.clone().sub(dir);
        const e = at.clone().add(dir);
        const col = shade(base.clone().lerp(alt, rng.next() * 0.4), rng.float(-0.4, 0.4));
        b.tube([a, at, e], [0.022, 0.015, 0.022], 6, col);
        for (const end of [a, e]) {
          b.blob(end, new Vector3(0.035, 0.03, 0.035), col, () => rng.float(0.85, 1.1), 1);
        }
      }
      for (let i = 0; i < 4; i++) {
        const x = -0.1 + i * 0.07;
        b.tube(
          [
            new Vector3(x, 0.02, -0.28),
            new Vector3(x + 0.02, 0.15, -0.1),
            new Vector3(x + 0.04, 0.12, 0.08),
            new Vector3(x + 0.05, 0.02, 0.16),
          ],
          [0.012, 0.011, 0.01, 0.006],
          4,
          shade(base, rng.float(-0.3, 0.2)),
        );
      }
      break;
    }
  }
  return b.build();
}
