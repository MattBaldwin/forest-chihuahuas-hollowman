import { BufferAttribute, BufferGeometry, Color, Vector3 } from 'three';
import { type CardCell, cardRect } from './textures';

/** Bark texture repeats per unit of model length, at most (keeps twigs from aliasing). */
const MAX_V_REPEAT = 40;

/**
 * Accumulates vertex-coloured, UV-mapped triangles for procedural placeholder models (trees,
 * undergrowth, site parts). Everything is generated in code, so placeholders cost no download
 * and need no third-party licence (ASSETS.md).
 *
 * The built geometry has two groups: 0 = solid surfaces (bark, stone; UVs tile the surface
 * maps) and 1 = alpha-tested cards (UVs inside a card-atlas cell). See `materials.ts`.
 */
export class MeshBuilder {
  protected readonly pos: number[] = [];
  protected readonly col: number[] = [];
  protected readonly uvs: number[] = [];
  protected readonly solid: number[] = [];
  protected readonly cards: number[] = [];

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  get triangleCount(): number {
    return (this.solid.length + this.cards.length) / 3;
  }

  vertex(p: Vector3, c: Color, u = 0, v = 0): number {
    this.pos.push(p.x, p.y, p.z);
    this.col.push(c.r, c.g, c.b);
    this.uvs.push(u, v);
    return this.pos.length / 3 - 1;
  }

  /** A vertex's position so far (to build on an existing ring, e.g. a sawn end). */
  positionOf(i: number): Vector3 {
    return new Vector3(this.pos[i * 3]!, this.pos[i * 3 + 1]!, this.pos[i * 3 + 2]!);
  }

  /** A vertex's colour so far. */
  colorOf(i: number): Color {
    return new Color(this.col[i * 3]!, this.col[i * 3 + 1]!, this.col[i * 3 + 2]!);
  }

  tri(a: number, b: number, c: number): void {
    this.solid.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.solid.push(a, b, c, a, c, d);
  }

  /**
   * A tapered tube along a polyline: `sides` around, one ring per point, capped at the far
   * end with a point (closed silhouettes read better under fog than open ends).
   */
  tube(
    path: readonly Vector3[],
    radii: readonly number[],
    sides: number,
    color: Color | ((t: number) => Color),
    /** False: one texel all over, so the surface shows no bark grain. */
    grain = true,
  ): void {
    const n = path.length;
    if (n < 2) return;
    const rings: number[][] = [];
    // Bark tiles around the tube a whole number of times; along it, at the same texel aspect.
    const meanR = radii.reduce((a, r) => a + r, 0) / Math.max(1, radii.length);
    const uRepeat = grain ? Math.max(1, Math.round(2 * Math.PI * meanR * 12)) : 0;
    const vRate = Math.min(MAX_V_REPEAT, uRepeat / Math.max(1e-4, 2 * Math.PI * meanR));
    let along = 0;
    const up = new Vector3(0, 1, 0);
    const side = new Vector3();
    const fwd = new Vector3();
    const tmp = new Vector3();
    let ref = new Vector3(1, 0, 0);
    for (let i = 0; i < n; i++) {
      const p = path[i] as Vector3;
      const a = path[Math.max(0, i - 1)] as Vector3;
      const b = path[Math.min(n - 1, i + 1)] as Vector3;
      fwd.subVectors(b, a).normalize();
      // A frame that turns smoothly along the path.
      side.crossVectors(fwd, Math.abs(fwd.dot(up)) > 0.95 ? ref : up).normalize();
      const other = new Vector3().crossVectors(side, fwd).normalize();
      ref = side.clone();
      const r = radii[i] ?? 0;
      const c = typeof color === 'function' ? color(i / (n - 1)) : color;
      if (i > 0) along += p.distanceTo(path[i - 1] as Vector3);
      const ring: number[] = [];
      // One extra vertex closes the seam with u = uRepeat.
      for (let s = 0; s <= sides; s++) {
        const th = (s / sides) * Math.PI * 2;
        tmp
          .copy(p)
          .addScaledVector(side, Math.cos(th) * r)
          .addScaledVector(other, Math.sin(th) * r);
        ring.push(this.vertex(tmp, c, (s / sides) * uRepeat, along * vRate));
      }
      rings.push(ring);
    }
    for (let i = 0; i + 1 < n; i++) {
      const r0 = rings[i] as number[];
      const r1 = rings[i + 1] as number[];
      for (let s = 0; s < sides; s++) {
        const s1 = s + 1;
        // Counter-clockwise seen from outside, so faces (and the smooth normals computed from
        // them) point away from the axis (#212: they pointed inwards, so the camera saw the
        // far wall's inside, lit as if facing it: trunks read as flat dark slabs).
        this.quad(r0[s] as number, r1[s] as number, r1[s1] as number, r0[s1] as number);
      }
    }
    const last = rings[n - 1] as number[];
    const lastR = radii[n - 1] ?? 0;
    if (lastR > 0) {
      const tipColor = typeof color === 'function' ? color(1) : color;
      const tip = this.vertex(
        tmp.copy(path[n - 1] as Vector3).addScaledVector(fwd, lastR),
        tipColor,
        uRepeat / 2,
        (along + lastR) * vRate,
      );
      for (let s = 0; s < sides; s++) this.tri(last[s] as number, tip, last[s + 1] as number);
    }
  }

  /**
   * An alpha-tested card showing one atlas cell, drawn from `base` (the cell's v = 0 edge) out
   * to `tip`, `width` across along `across` (unit), bent by `bend` (offset of its middle row,
   * e.g. to arch a spray up then let it droop). Cards render double-sided.
   */
  card(
    cell: CardCell,
    base: Vector3,
    tip: Vector3,
    across: Vector3,
    width: number,
    color: Color,
    bend?: Vector3,
  ): void {
    const [u0, v0, u1, v1] = cardRect(cell);
    const half = across.clone().multiplyScalar(width / 2);
    const rows = bend ? 3 : 2;
    const ids: [number, number][] = [];
    const p = new Vector3();
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      p.copy(base).lerp(tip, t);
      if (bend && r === 1) p.add(bend);
      const v = v0 + (v1 - v0) * t;
      ids.push([
        this.vertex(p.clone().sub(half), color, u0, v),
        this.vertex(p.clone().add(half), color, u1, v),
      ]);
    }
    for (let r = 0; r + 1 < rows; r++) {
      const [a, b] = ids[r] as [number, number];
      const [d, c] = ids[r + 1] as [number, number];
      this.cards.push(a, b, c, a, c, d);
    }
  }

  /** A lumpy low-poly blob (a tuft of needles, a rock): an octahedron-ish shell, subdivided. */
  blob(
    centre: Vector3,
    size: Vector3,
    color: Color | ((v: Vector3) => Color),
    jitter: (i: number, v: Vector3) => number,
    detail = 1,
    /** Lay the texture round it like a globe's map (rocks) instead of straight through it. */
    wrap = false,
  ): void {
    const verts: Vector3[] = [
      new Vector3(1, 0, 0),
      new Vector3(-1, 0, 0),
      new Vector3(0, 1, 0),
      new Vector3(0, -1, 0),
      new Vector3(0, 0, 1),
      new Vector3(0, 0, -1),
    ];
    let faces: [number, number, number][] = [
      [0, 2, 4],
      [4, 2, 1],
      [1, 2, 5],
      [5, 2, 0],
      [4, 3, 0],
      [1, 3, 4],
      [5, 3, 1],
      [0, 3, 5],
    ];
    for (let d = 0; d < detail; d++) {
      const mids = new Map<string, number>();
      const mid = (a: number, b: number) => {
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        let m = mids.get(key);
        if (m === undefined) {
          m = verts.length;
          verts.push(
            new Vector3().addVectors(verts[a] as Vector3, verts[b] as Vector3).normalize(),
          );
          mids.set(key, m);
        }
        return m;
      };
      faces = faces.flatMap(([a, b, c]) => {
        const ab = mid(a, b);
        const bc = mid(b, c);
        const ca = mid(c, a);
        return [
          [a, ab, ca],
          [ab, b, bc],
          [ca, bc, c],
          [ab, bc, ca],
        ] as [number, number, number][];
      });
    }
    const ids = verts.map((v, i) => {
      const k = jitter(i, v);
      const q = new Vector3(
        centre.x + v.x * size.x * k,
        centre.y + v.y * size.y * k,
        centre.z + v.z * size.z * k,
      );
      // A blended planar projection: no seam, stretch hidden by the noisy stone maps.
      const c = color instanceof Color ? color : color(v);
      // Folded at the back, so it has no seam; sideways it narrows to a point at the top only.
      if (wrap)
        return this.vertex(q, c, Math.abs(Math.atan2(v.z, v.x)) * 0.55, Math.asin(v.y) * 0.55);
      return this.vertex(q, c, (q.x + q.z * 0.6) * 1.6, (q.y + q.z * 0.6) * 1.6);
    });
    for (const [a, b, c] of faces) this.tri(ids[a] as number, ids[b] as number, ids[c] as number);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
    g.setIndex([...this.solid, ...this.cards]);
    g.addGroup(0, this.solid.length, 0);
    g.addGroup(this.solid.length, this.cards.length, 1);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** A colour with its lightness nudged by `amount` (−1..1). */
export function shade(c: Color, amount: number): Color {
  return c.clone().offsetHSL(0, 0, amount * 0.08);
}
