import {
  Bone,
  BufferGeometry,
  DetachedBindMode,
  InstancedBufferAttribute,
  type Material,
  Matrix4,
  Skeleton,
  SkinnedMesh,
} from 'three';

/** One joint that never moves, so it goes to the graphics chip only once. */
class Still extends Skeleton {
  constructor() {
    super([new Bone()], [new Matrix4()]);
    super.update();
  }
  override update(): void {}
}

/** Every point hangs on that joint, and wholly: one entry for all of them, not one each. */
const FIRST = new InstancedBufferAttribute(new Uint8Array(4), 4);
const WHOLE = new InstancedBufferAttribute(new Float32Array([1, 0, 0, 0]), 4);

/** The same points and triangles, without the sculpt's own joints: `Stride` reads those from it. */
export function onOneJoint(shape: BufferGeometry): BufferGeometry {
  const own = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) own.setAttribute(name, shape.getAttribute(name));
  own.setAttribute('skinIndex', FIRST).setAttribute('skinWeight', WHOLE);
  own.setIndex(shape.getIndex());
  own.setDrawRange(shape.drawRange.start, shape.drawRange.count);
  own.boundingSphere = shape.boundingSphere;
  own.userData = shape.userData;
  return own;
}

/**
 * A figure that stands where it was put, drawn as if it had joints. With and without joints are two
 * shader programs, and Low has room for few: this way it shares the player's (#326).
 *
 * The sculpt's own weights would not do: in eight bits they don't quite add up to one, and every
 * point would move by up to 6 mm.
 */
export class PlacedBody extends SkinnedMesh {
  private static still?: Skeleton;

  constructor(shape: BufferGeometry, material: Material) {
    super(onOneJoint(shape), material);
    this.bindMode = DetachedBindMode;
    this.bind((PlacedBody.still ??= new Still()), new Matrix4());
    // As without joints: worked out from them, it would be the same and take a walk over every point.
    this.boundingSphere = shape.boundingSphere!;
  }
}
