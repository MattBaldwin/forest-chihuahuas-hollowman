import { type BufferGeometry, type Color, Vector3 } from 'three';
import { MeshBuilder } from '../flora/mesh-builder';
import { cellUv, type ForestCell } from './cards';

/**
 * A `MeshBuilder` whose cards carry their own normals. A leaf card lit by its own plane reads as
 * a flat cut-out; lit by a normal that points out of the crown it belongs to, hundreds of cards
 * shade together as one rounded mass with a sunlit and a shadowed side (#259).
 */
export class FoliageBuilder extends MeshBuilder {
  private readonly cardNormals = new Map<number, Vector3>();

  /**
   * One card of `cell` from `base` to `tip`, `width` across along `across`, with `rows` cross
   * sections. `at` is called for each vertex to place, shade and light it.
   */
  leafCard(o: {
    cell: ForestCell;
    base: Vector3;
    tip: Vector3;
    across: Vector3;
    width: number;
    color: (p: Vector3) => Color;
    normal: (p: Vector3) => Vector3;
    /** Offset at `t` along the card (0 base .. 1 tip), e.g. a droop. */
    bend?: (t: number) => Vector3;
    rows?: number;
    /** Use only half the cell: −1 left of the stem, 1 right (a card folded along its stem). */
    half?: -1 | 1;
  }): void {
    const [uL, v0, uR, v1] = cellUv(o.cell);
    const uMid = (uL + uR) / 2;
    const [u0, u1] = o.half === -1 ? [uL, uMid] : o.half === 1 ? [uMid, uR] : [uL, uR];
    const from = o.half === 1 ? 0 : -0.5;
    const to = o.half === -1 ? 0 : 0.5;
    const rows = Math.max(2, o.rows ?? 2);
    const p = new Vector3();
    const add = (t: number, side: number, u: number) => {
      p.copy(o.base)
        .lerp(o.tip, t)
        .addScaledVector(o.across, side * o.width);
      if (o.bend) p.add(o.bend(t));
      const i = this.vertex(p, o.color(p), u, v0 + (v1 - v0) * t);
      this.cardNormals.set(i, o.normal(p).clone().normalize());
      return i;
    };
    let last: [number, number] | null = null;
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      const row: [number, number] = [add(t, from, u0), add(t, to, u1)];
      if (last) this.cards.push(last[0], last[1], row[1], last[0], row[1], row[0]);
      last = row;
    }
  }

  /** A solid two-sided leaf-shaped scrap (four corners), for shadows. */
  flake(a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: Color): void {
    const [i, j, k, l] = [a, b, c, d].map((p) => this.vertex(p, color)) as [
      number,
      number,
      number,
      number,
    ];
    this.solid.push(i, j, k, i, k, l, k, j, i, l, k, i);
  }

  override build(): BufferGeometry {
    const g = super.build();
    const normal = g.getAttribute('normal');
    for (const [i, n] of this.cardNormals) normal.setXYZ(i, n.x, n.y, n.z);
    return g;
  }
}
