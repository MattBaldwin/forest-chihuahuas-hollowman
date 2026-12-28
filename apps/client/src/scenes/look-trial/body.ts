import { BufferAttribute, BufferGeometry } from 'three';

export interface Body {
  /** Drawn from the first `userData.full` indices; the rest are a coarse copy for shadows. */
  geometry: BufferGeometry;
  /** Joint names, in the order `skinIndex` counts them. */
  joints: string[];
}

/** Reads the sculpted player that `scripts/look-trial/build-body.ts` wrote. */
export function readBody(buffer: ArrayBuffer): Body {
  const length = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as {
    vertices: number;
    indices: number;
    full: number;
    joints: string[];
  };
  const n = head.vertices;
  let at = 4 + length;
  const words = (count: number) => {
    const block = new Int16Array(buffer, at, count);
    at += count * 2;
    return block;
  };
  const bytes = (count: number) => {
    const block = new Uint8Array(buffer, at, count);
    at += count;
    return block;
  };
  const geometry = new BufferGeometry();
  const position = Float32Array.from(words(n * 3), (v) => (v / 32767) * 2);
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(words(n * 3), 3, true));
  // Stored as square roots, so the darks keep their steps.
  const color = Float32Array.from(bytes(n * 3), (v) => (v / 255) ** 2 * 2.2);
  geometry.setAttribute('color', new BufferAttribute(color, 3));
  geometry.setAttribute('kind', new BufferAttribute(Float32Array.from(bytes(n)), 1));
  geometry.setAttribute('skinIndex', new BufferAttribute(bytes(n * 4), 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(bytes(n * 4), 4, true));
  geometry.setIndex(new BufferAttribute(new Uint16Array(buffer, at, head.indices), 1));
  geometry.userData.full = head.full;
  geometry.setDrawRange(0, head.full);
  geometry.computeBoundingSphere();
  return { geometry, joints: head.joints };
}
