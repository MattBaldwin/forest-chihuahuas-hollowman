import { BufferAttribute, BufferGeometry, type Camera, type Object3D, Vector3 } from 'three';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';

export interface Body {
  /** Its index holds three or four models over the same vertices; `showDetail` picks one. */
  geometry: BufferGeometry;
  /** Joint names, in the order `skinIndex` counts them. */
  joints: string[];
}

/** Beyond this many metres the lighter model is drawn: smaller than its triangles, detail only flickers. */
let far = 7;
/** And beyond this one, on Low, the lightest, if the sculpt has it. */
let further = Infinity;
/** Low quality has fewer triangles to spend and passes a shorter distance. */
export function setDetailDistance(metres: number): void {
  far = metres;
  further = metres < 5 ? 2 * metres : Infinity;
}
const eye = new Vector3();
const at = new Vector3();

/** Sets which of a sculpt's models is drawn: by how far `mesh` is from `camera`, or the shadow's. */
export function showDetail(mesh: Object3D, geometry: BufferGeometry, camera: Camera | null): void {
  const { full, far: light, least } = geometry.userData as Record<'full' | 'far' | 'least', number>;
  if (!camera) geometry.setDrawRange(full + light + least, Infinity);
  else {
    eye.setFromMatrixPosition(camera.matrixWorld);
    at.setFromMatrixPosition(mesh.matrixWorld);
    const off = eye.distanceTo(at);
    if (off > further && least) geometry.setDrawRange(full + light, least);
    else if (off > far) geometry.setDrawRange(full, light);
    else geometry.setDrawRange(0, full);
  }
}

const fetched = new Map<string, Promise<ArrayBuffer>>();

/**
 * A packed body from `url`, fetched once however many ask (the trial's figures and its new people
 * both stand the Hollowed up: it was downloaded twice before play, build 5). `readBody` only
 * reads it, so all share the one buffer.
 */
export function fetchBody(url: string, what: string): Promise<ArrayBuffer> {
  let packed = fetched.get(url);
  if (!packed) {
    packed = fetch(url).then((response) => {
      if (!response.ok) throw new Error(`${what}: ${response.status}`);
      return response.arrayBuffer();
    });
    fetched.set(url, packed);
    packed.catch(() => fetched.delete(url));
  }
  return packed;
}

/** Reads a sculpt that `scripts/look-trial/pack.ts` wrote. */
export function readBody(packed: ArrayBuffer): Body {
  // Packed in the file: a host compresses what it knows for text or code, and this is neither.
  const { buffer } = gunzipSync(new Uint8Array(packed)).slice();
  const length = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as {
    vertices: number;
    indices: number;
    full: number;
    far: number;
    least?: number;
    joints: string[];
    eyes: number[][];
    rest: number[][];
    parts?: [string, number][];
    under?: number;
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
  // Skin under the clothes, which only a part that is cut off shows (`severed-parts.ts`).
  if (head.under)
    geometry.userData.under = new Uint16Array(buffer, offset + head.indices * 2, head.under);
  geometry.userData.full = head.full;
  geometry.userData.far = head.far;
  geometry.userData.least = head.least ?? 0;
  geometry.userData.eyes = head.eyes;
  geometry.userData.rest = head.rest;
  geometry.userData.joints = head.joints;
  geometry.userData.parts = head.parts ?? [];
  geometry.setDrawRange(0, head.full);
  geometry.computeBoundingSphere();
  return { geometry, joints: head.joints };
}
