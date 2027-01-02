import type { BufferGeometry } from 'three';

/**
 * The outline of a model as it is drawn (#296 round 3), for the interact tag: the tag sits 12 to
 * 20 pt above what the player sees, so its bounds come from the model's own vertices, not a
 * cylinder that runs above a low pile. In the model's own units (instances scale and turn it).
 */
export interface DrawnShape {
  /**
   * Points whose projection bounds the model on screen: the highest vertex in each cell of a
   * grid over its footprint (of the parts thicker than a hair, `HAIR`), then its footprint's four
   * corners on the ground. x, y, z triples.
   */
  readonly points: Float32Array;
  /** Its height: the highest vertex. */
  readonly height: number;
  /**
   * How far its body reaches from the centre across the ground (most vertices standing above
   * the litter lie inside it): the marker ring goes round this.
   */
  readonly radius: number;
}

/** Grid cells across the footprint, each way. */
const CELLS = 4;
/** Vertices lower than this are litter on the ground, not the body (model units). */
const LITTER = 0.04;
/** The share of body vertices inside the radius. */
const BODY_SHARE = 0.9;
/**
 * Parts thinner than this, model units (a triangle whose shortest edge is shorter): a cattail's
 * bare spike, a stalk, a twig. They draw a pixel or two wide, so they are not what the eye reads
 * as the thing's top (#397 blind review of 8bf8fb88: the "Dry reeds" tip ended on grass over the
 * seed heads, level with the spikes above them). The outline's top points skip them.
 */
export const HAIR = 0.014;

/**
 * Which vertices belong to a part the eye reads: used by a triangle whose shortest edge is at
 * least `HAIR`. Null when no triangle is (then every vertex counts).
 */
function readVertices(geometry: BufferGeometry): Uint8Array | null {
  const pos = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const tris = index ? index.count : pos.count;
  const read = new Uint8Array(pos.count);
  let any = false;
  const at = (k: number) => (index ? index.getX(k) : k);
  const gap = (a: number, b: number) =>
    Math.hypot(pos.getX(a) - pos.getX(b), pos.getY(a) - pos.getY(b), pos.getZ(a) - pos.getZ(b));
  for (let t = 0; t + 2 < tris; t += 3) {
    const a = at(t);
    const b = at(t + 1);
    const c = at(t + 2);
    if (Math.min(gap(a, b), gap(b, c), gap(c, a)) < HAIR) continue;
    read[a] = read[b] = read[c] = 1;
    any = true;
  }
  return any ? read : null;
}

/** The drawn outline of `geometry` (its position attribute). */
export function drawnShape(geometry: BufferGeometry): DrawnShape {
  const pos = geometry.getAttribute('position');
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let height = 0;
  const reach: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < LITTER) continue;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
    height = Math.max(height, y);
    reach.push(Math.hypot(x, z));
  }
  if (reach.length === 0) return { points: new Float32Array(3), height: 0, radius: 0 };
  reach.sort((a, b) => a - b);
  const radius = reach[Math.min(reach.length - 1, Math.floor(reach.length * BODY_SHARE))]!;
  // The highest vertex the eye reads in each cell of the body's footprint.
  const read = readVertices(geometry);
  const top = new Float32Array(CELLS * CELLS * 3);
  const has = new Uint8Array(CELLS * CELLS);
  const w = Math.max(1e-6, maxX - minX);
  const d = Math.max(1e-6, maxZ - minZ);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < LITTER || (read && !read[i])) continue;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const cx = Math.min(CELLS - 1, Math.floor(((x - minX) / w) * CELLS));
    const cz = Math.min(CELLS - 1, Math.floor(((z - minZ) / d) * CELLS));
    const c = cz * CELLS + cx;
    if (!has[c] || y > top[c * 3 + 1]!) {
      has[c] = 1;
      top[c * 3] = x;
      top[c * 3 + 1] = y;
      top[c * 3 + 2] = z;
    }
  }
  const out: number[] = [];
  for (let c = 0; c < CELLS * CELLS; c++) {
    if (has[c]) out.push(top[c * 3]!, top[c * 3 + 1]!, top[c * 3 + 2]!);
  }
  out.push(minX, 0, minZ, maxX, 0, minZ, minX, 0, maxZ, maxX, 0, maxZ);
  return { points: new Float32Array(out), height, radius };
}
