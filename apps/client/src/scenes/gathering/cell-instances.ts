import {
  type Camera,
  Frustum,
  type Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Matrix4,
  Matrix4 as Mat4,
  Sphere,
} from 'three';

/**
 * Side of the square map cells props are grouped by (#433). One group per kind and cell, each
 * with its own bounds, so three culls it against the view and, for its shadow, against the
 * shadow camera, which covers only some tens of metres around the player (`moonShadowExtent`).
 * Small enough that a turn leaves most groups out; large enough that the draw calls stay few.
 */
export const PROP_CELL = 48;

/**
 * How far beyond the view a group still casts its shadow (m): a prop's shadow is no longer than
 * about this with the sun or moon low, so a shadow that falls into view is never left out.
 */
export const SHADOW_REACH = 6;

/**
 * The cell a point lies in, as one number (cells from -32768 to 32767 on each axis). The camp, at
 * the origin, lies in the middle of one cell rather than where four meet, so its props are few groups.
 */
export function cellOf(x: number, z: number): number {
  const cx = Math.floor(x / PROP_CELL + 0.5) + 32768;
  const cz = Math.floor(z / PROP_CELL + 0.5) + 32768;
  return cx * 65536 + cz;
}

export interface CellInstances {
  /** Start a refill: every group empty until `add`. */
  begin(): void;
  /** Place an instance of kind `kind` (an index into the templates) at `matrix`, in the cell of x, z. */
  add(kind: number, x: number, z: number, matrix: Matrix4): void;
  /**
   * End the refill: each group draws what was added to it. A group whose instances are the same
   * as before uploads nothing. Returns the instances placed.
   */
  commit(): number;
  /**
   * Each frame, before drawing: a group casts its shadow only when the shadow could fall into the
   * view the game was drawn with last (#433), its bounds grown by `SHADOW_REACH`. Until a view
   * has been drawn, every group casts as its kind does.
   */
  shade(): void;
  /** Groups made so far (tests). */
  readonly groups: readonly InstancedMesh[];
  dispose(): void;
}

interface Cell {
  mesh: InstancedMesh;
  kind: number;
  used: number;
  /** Instance matrices added in this refill, laid out as `instanceMatrix.array`. */
  next: Float32Array;
  /** How many the mesh drew after the last commit. */
  shown: number;
}

/**
 * Props of each kind, grouped by map cell (#433). `templates` are the kinds' meshes, kept in the
 * scene but never drawn: what other parts of the game do to them (the occluder fade patches their
 * materials, the new look dresses them with its own and an instance colour) a group takes from
 * its kind's template when it is made, so a group made later looks the same. `capacity(kind,
 * cell)` is the most instances of a kind a cell can hold (all its sites).
 */
export function createCellInstances(
  root: Group,
  templates: readonly InstancedMesh[],
  capacity: (kind: number, cell: number) => number,
): CellInstances {
  for (const t of templates) {
    t.count = 0;
    t.visible = false;
  }
  const cells = new Map<string, Cell>();
  const groups: InstancedMesh[] = [];
  // The camera the groups were last drawn with (the view, never the shadow camera).
  let seenBy: Camera | null = null;
  const remember = (_r: unknown, _s: unknown, camera: Camera) => {
    if ((camera as { isPerspectiveCamera?: boolean }).isPerspectiveCamera) seenBy = camera;
  };
  const frustum = new Frustum();
  const viewProjection = new Mat4();
  const grown = new Sphere();
  const cellFor = (kind: number, cell: number): Cell => {
    const key = `${kind}:${cell}`;
    let c = cells.get(key);
    if (!c) {
      const t = templates[kind]!;
      const cap = Math.max(1, capacity(kind, cell));
      const mesh = new InstancedMesh(t.geometry, t.material, cap);
      mesh.name = t.name;
      mesh.castShadow = t.castShadow;
      mesh.receiveShadow = t.receiveShadow;
      mesh.layers.mask = t.layers.mask;
      mesh.renderOrder = t.renderOrder;
      if (t.instanceColor)
        mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      mesh.count = 0;
      mesh.visible = false;
      mesh.onBeforeRender = remember;
      root.add(mesh);
      groups.push(mesh);
      c = { mesh, kind, used: 0, next: new Float32Array(cap * 16), shown: 0 };
      cells.set(key, c);
    }
    return c;
  };
  return {
    groups,
    shade() {
      if (!seenBy) return;
      viewProjection.multiplyMatrices(seenBy.projectionMatrix, seenBy.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProjection);
      for (const c of cells.values()) {
        const { mesh } = c;
        if (!mesh.visible || !mesh.boundingSphere) continue;
        const casts = templates[c.kind]!.castShadow;
        grown.copy(mesh.boundingSphere).applyMatrix4(mesh.matrixWorld);
        grown.radius += SHADOW_REACH;
        mesh.castShadow = casts && frustum.intersectsSphere(grown);
      }
    },
    begin() {
      for (const c of cells.values()) c.used = 0;
    },
    add(kind, x, z, matrix) {
      const c = cellFor(kind, cellOf(x, z));
      // A cell never holds more than its sites; a bad capacity leaves the rest out, never throws.
      if (c.used * 16 >= c.next.length) return;
      matrix.toArray(c.next, c.used * 16);
      c.used++;
    },
    commit() {
      let placed = 0;
      for (const c of cells.values()) {
        const { mesh } = c;
        // Follow the template (the new look may dress the kinds after groups exist).
        const t = templates[c.kind]!;
        if (mesh.material !== t.material) mesh.material = t.material;
        if (t.instanceColor && !mesh.instanceColor) {
          const cap = mesh.instanceMatrix.count;
          mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
        }
        placed += c.used;
        const n = c.used * 16;
        const now = mesh.instanceMatrix.array as Float32Array;
        let same = c.used === c.shown;
        for (let i = 0; same && i < n; i++) if (now[i] !== c.next[i]) same = false;
        if (!same) {
          now.set(c.next.subarray(0, n));
          mesh.instanceMatrix.needsUpdate = true;
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, n);
          // Bounds from the new instances, for culling.
          mesh.count = c.used;
          mesh.boundingSphere = null;
          mesh.boundingBox = null;
          if (c.used > 0) mesh.computeBoundingSphere();
        }
        mesh.count = c.used;
        mesh.visible = c.used > 0;
        c.shown = c.used;
      }
      return placed;
    },
    dispose() {
      for (const g of groups) {
        g.removeFromParent();
        g.dispose();
      }
      groups.length = 0;
      cells.clear();
    },
  };
}
