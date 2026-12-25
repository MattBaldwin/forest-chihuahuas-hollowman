/**
 * Lighter character meshes on the LOW preset (#151). The faces, skin and hair are dense enough
 * for Medium and above to stay smooth up close; on LOW, ten of them at the camp would break the
 * preset's triangle budget. So each surface with a `lowDetail` share gets a second, simplified
 * index buffer over the same vertices: no new vertex data, no new materials or programs, and
 * the mesh's open border (seams with the neck, the hairline) is locked, so nothing parts.
 *
 * Both index buffers are kept: `setLowDetail` switches between them, so a scene on another
 * preset that shares the cached model gets the full meshes back.
 */
import type { BufferGeometry, Material, Object3D } from 'three';
import { BufferAttribute, Mesh } from 'three';
import type { SurfaceSpec } from './surfaces';

/** The meshoptimizer simplifier, as `MeshoptSimplifier.simplify` takes it. */
export type Simplify = (
  indices: Uint32Array,
  positions: Float32Array,
  stride: number,
  targetIndexCount: number,
  targetError: number,
  flags: ('LockBorder' | 'Sparse' | 'ErrorAbsolute')[],
) => [Uint32Array, number];

interface Detail {
  full: BufferAttribute;
  low: BufferAttribute;
}

const details = new WeakMap<BufferGeometry, Detail>();

/** Relative error the simplifier may reach before it stops short of the target. */
const MAX_ERROR = 0.05;

const surfaceOf = (
  mesh: Mesh,
  surfaces: Readonly<Record<string, SurfaceSpec>>,
): SurfaceSpec | undefined => {
  const m = mesh.material as Material | Material[];
  return Array.isArray(m) ? undefined : surfaces[m.name];
};

/** Build the simplified index buffer of every surface with a `lowDetail` share (once each). */
export function prepareLowDetail(
  model: Object3D,
  surfaces: Readonly<Record<string, SurfaceSpec>>,
  simplify: Simplify,
): void {
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const geometry = node.geometry as BufferGeometry;
    const share = surfaceOf(node, surfaces)?.lowDetail;
    const index = geometry.index;
    if (share === undefined || !index || details.has(geometry)) return;
    const position = geometry.getAttribute('position');
    const positions = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      positions[i * 3] = position.getX(i);
      positions[i * 3 + 1] = position.getY(i);
      positions[i * 3 + 2] = position.getZ(i);
    }
    const indices = Uint32Array.from(index.array as ArrayLike<number>);
    const target = Math.max(3, Math.floor((indices.length / 3) * share) * 3);
    const [low] = simplify(indices, positions, 3, target, MAX_ERROR, ['LockBorder']);
    const array = position.count <= 0xffff ? Uint16Array.from(low) : low;
    details.set(geometry, { full: index, low: new BufferAttribute(array, 1) });
  });
}

/** The simplified index buffer prepared for a geometry, for a caller that switches per mesh. */
export function lowDetailIndex(geometry: BufferGeometry): BufferAttribute | undefined {
  return details.get(geometry)?.low;
}

/** Draw the simplified (true) or the full (false) index buffers prepared on `model`. */
export function setLowDetail(model: Object3D, low: boolean): void {
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const geometry = node.geometry as BufferGeometry;
    const d = details.get(geometry);
    if (d) geometry.setIndex(low ? d.low : d.full);
  });
}

/** Load the simplifier (only on LOW: it stays out of every other preset's download). */
export async function loadSimplifier(): Promise<Simplify> {
  const { MeshoptSimplifier } = await import('meshoptimizer/simplifier');
  await MeshoptSimplifier.ready;
  return (indices, positions, stride, target, error, flags) =>
    MeshoptSimplifier.simplify(indices, positions, stride, target, error, flags);
}
