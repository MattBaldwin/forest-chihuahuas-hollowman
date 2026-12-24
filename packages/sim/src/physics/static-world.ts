/**
 * Static collision geometry, as produced by worldgen and consumed by the sim.
 * Plain data (no Rapier types) so worldgen and tests can build it without WASM.
 */

/**
 * A regular height grid centred on (`centerX`, `centerZ`). `heights` holds
 * `(rows + 1) × (cols + 1)` samples in metres, row-major: index = row × (cols + 1) + col,
 * where rows run along +Z and columns along +X.
 */
export interface HeightfieldData {
  rows: number;
  cols: number;
  heights: ArrayLike<number>;
  /** Size of one grid cell in metres. */
  cellSize: number;
  centerX: number;
  centerZ: number;
}

export type PrimitiveShape =
  | { type: 'BOX'; halfExtents: { x: number; y: number; z: number } }
  | { type: 'SPHERE'; radius: number }
  | { type: 'CAPSULE'; halfHeight: number; radius: number }
  | { type: 'CYLINDER'; halfHeight: number; radius: number };

export interface StaticPrimitive {
  shape: PrimitiveShape;
  position: { x: number; y: number; z: number };
  /** Rotation as a unit quaternion. Defaults to identity. */
  rotation?: { x: number; y: number; z: number; w: number };
  /**
   * `false` for an upright cylinder nobody may stand on (the camp fire, #280): a character that
   * comes to rest on its top is slid off the edge. Absent means standable.
   */
  standable?: boolean;
}

export interface StaticWorldData {
  heightfields?: HeightfieldData[];
  primitives?: StaticPrimitive[];
}

/**
 * A 2 km flat ground at y = 0 for sims created without worldgen data. It is a
 * heightfield of 50 m cells: very large boxes lose float precision in contact
 * generation and let characters sink into (or fall through) the ground.
 */
export const FLAT_GROUND: StaticWorldData = {
  heightfields: [
    {
      rows: 40,
      cols: 40,
      heights: new Array<number>(41 * 41).fill(0),
      cellSize: 50,
      centerX: 0,
      centerZ: 0,
    },
  ],
};

/** Quaternion for a rotation of `angle` radians around the axis (x, y, z) (normalized here). */
export function axisAngle(x: number, y: number, z: number, angle: number) {
  const len = Math.hypot(x, y, z) || 1;
  const s = Math.sin(angle / 2) / len;
  return { x: x * s, y: y * s, z: z * s, w: Math.cos(angle / 2) };
}
