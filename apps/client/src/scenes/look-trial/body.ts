import { BufferAttribute, BufferGeometry, type Camera, type Object3D, Vector3 } from 'three';

export interface Body {
  /** Its index holds three models over the same vertices; `showDetail` picks one. */
  geometry: BufferGeometry;
  /** Joint names, in the order `skinIndex` counts them. */
  joints: string[];
}

/** Beyond this many metres the lighter model is drawn: smaller than its triangles, detail only flickers. */
const FAR = 7;
const eye = new Vector3();
const at = new Vector3();

/** Sets which of a sculpt's three models is drawn: by how far `mesh` is from `camera`, or the shadow's. */
export function showDetail(mesh: Object3D, geometry: BufferGeometry, camera: Camera | null): void {
  const { full, far } = geometry.userData as { full: number; far: number };
  if (!camera) geometry.setDrawRange(full + far, Infinity);
  else {
    eye.setFromMatrixPosition(camera.matrixWorld);
    at.setFromMatrixPosition(mesh.matrixWorld);
    if (eye.distanceTo(at) > FAR) geometry.setDrawRange(full, far);
    else geometry.setDrawRange(0, full);
  }
}

/** Reads a sculpt that `scripts/look-trial/pack.ts` wrote. */
export function readBody(buffer: ArrayBuffer): Body {
  const length = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as {
    vertices: number;
    indices: number;
    full: number;
    far: number;
    joints: string[];
    eyes: number[][];
  };
  const n = head.vertices;
  let offset = 4 + length;
  const words = (count: number) => {
    const block = new Int16Array(buffer, offset, count);
    offset += count * 2;
    return block;
  };
  const bytes = (count: number) => {
    const block = new Uint8Array(buffer, offset, count);
    offset += count;
    return block;
  };
  const geometry = new BufferGeometry();
  const position = Float32Array.from(words(n * 3), (v) => (v / 32767) * 2);
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(words(n * 3), 3, true));
  const uv = new Uint16Array(buffer, offset, n * 2);
  offset += n * 4;
  geometry.setAttribute('uv', new BufferAttribute(uv, 2, true));
  if (head.joints.length) {
    geometry.setAttribute('skinIndex', new BufferAttribute(bytes(n * 4), 4));
    geometry.setAttribute('skinWeight', new BufferAttribute(bytes(n * 4), 4, true));
  }
  geometry.setIndex(new BufferAttribute(new Uint16Array(buffer, offset, head.indices), 1));
  geometry.userData.full = head.full;
  geometry.userData.far = head.far;
  geometry.userData.eyes = head.eyes;
  geometry.setDrawRange(0, head.full);
  geometry.computeBoundingSphere();
  return { geometry, joints: head.joints };
}
