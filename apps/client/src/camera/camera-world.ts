import type { PhysicsWorld, StaticPrimitive, StaticWorldData } from '@fch/sim';
import type { StaticQueries, ThinQueries } from './camera-collider';

/**
 * The follow camera's own collision world (#277, ADR 0060).
 *
 * The camera used to sweep the local predictor's Rapier world, which holds every tree trunk: in a
 * dense forest a trunk behind the player pulled the boom in until the back of the head filled the
 * screen. Thin scenery does not need to block the camera, because the occluder fade cuts a window
 * through whatever stands between the camera and the player. So the camera queries a world of its
 * own, built from the same static data minus the thin parts: the terrain, fallen logs, boulders,
 * buildings and site parts. The trunks go into a small grid (`ThinIndex`), used only so the
 * camera eases out of a trunk it would otherwise sit inside.
 *
 * The sim's world is left exactly as it is. Splitting its per-chunk compounds into a solid and a
 * thin one was tried: Rapier's character controller then visits contacts in another order, and
 * 688 of 14,400 seeded moves came out different (by up to 0.31 m). A separate world costs about
 * 11 ms to build and 3 MB for the whole forest, and changes nothing in the game.
 */

/**
 * Thin static parts: an upright cylinder or capsule no wider than this radius (tree trunks,
 * posts, a totem), chosen by shape and size, never by content.
 */
export const THIN_RADIUS = 0.6;
/** How far from vertical a thin part's axis may lean: about 30°. */
const THIN_MAX_LEAN_COS = Math.cos(Math.PI / 6);

/** How far a hull reaches from where it stands, seen from above, and how high and low (m). */
function hullSize(points: readonly number[]): { radius: number; bottom: number; top: number } {
  let [radius, bottom, top] = [0, Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 3) {
    radius = Math.max(radius, Math.hypot(points[i]!, points[i + 2]!));
    bottom = Math.min(bottom, points[i + 1]!);
    top = Math.max(top, points[i + 1]!);
  }
  return { radius, bottom, top };
}

/** Whether a static part is thin (see `THIN_RADIUS`). */
export function isThinPrimitive(p: StaticPrimitive): boolean {
  const s = p.shape;
  if (s.type === 'HULL') return hullSize(s.points).radius <= THIN_RADIUS;
  if (s.type !== 'CYLINDER' && s.type !== 'CAPSULE') return false;
  if (!(s.radius <= THIN_RADIUS)) return false;
  // The shape's axis is its local +Y. Rotated, its vertical component is 1 - 2(x² + z²) for a
  // unit quaternion.
  const r = p.rotation;
  const up = r ? 1 - 2 * (r.x * r.x + r.z * r.z) : 1;
  return Math.abs(up) >= THIN_MAX_LEAN_COS;
}

/** The static data with its thin parts taken out, and those thin parts. */
export function splitThin(data: StaticWorldData): {
  solid: StaticWorldData;
  thin: StaticPrimitive[];
} {
  const solid: StaticPrimitive[] = [];
  const thin: StaticPrimitive[] = [];
  for (const p of data.primitives ?? []) (isThinPrimitive(p) ? thin : solid).push(p);
  return { solid: { heightfields: data.heightfields, primitives: solid }, thin };
}

/** Grid cell size (m): larger than any inflated thin radius, so a 3×3 block covers a query. */
const CELL = 2;
/** Cell keys: x and z cell indices offset into a 2^15 square (worlds are well under 64 km). */
const KEY_OFFSET = 1 << 14;
const KEY_STRIDE = 1 << 15;

/**
 * The thin parts as vertical cylinders in a uniform grid. Built once; queries allocate nothing.
 */
export class ThinIndex {
  private readonly cx: Float64Array;
  private readonly cz: Float64Array;
  private readonly radius: Float64Array;
  private readonly bottom: Float64Array;
  private readonly top: Float64Array;
  private readonly cells = new Map<number, Int32Array>();

  constructor(parts: readonly StaticPrimitive[]) {
    const n = parts.length;
    this.cx = new Float64Array(n);
    this.cz = new Float64Array(n);
    this.radius = new Float64Array(n);
    this.bottom = new Float64Array(n);
    this.top = new Float64Array(n);
    const lists = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      const p = parts[i]!;
      const s = p.shape;
      this.cx[i] = p.position.x;
      this.cz[i] = p.position.z;
      if (s.type === 'HULL') {
        const { radius, bottom, top } = hullSize(s.points);
        this.radius[i] = radius;
        this.bottom[i] = p.position.y + bottom;
        this.top[i] = p.position.y + top;
      } else if (s.type === 'CYLINDER' || s.type === 'CAPSULE') {
        const half = s.halfHeight + (s.type === 'CAPSULE' ? s.radius : 0);
        this.radius[i] = s.radius;
        this.bottom[i] = p.position.y - half;
        this.top[i] = p.position.y + half;
      }
      const key = cellKey(Math.floor(p.position.x / CELL), Math.floor(p.position.z / CELL));
      const list = lists.get(key);
      if (list) list.push(i);
      else lists.set(key, [i]);
    }
    for (const [key, list] of lists) this.cells.set(key, Int32Array.from(list));
  }

  get size(): number {
    return this.cx.length;
  }

  /**
   * Whether the point `dist` along the ray from (`ox`, `oy`, `oz`) in the unit direction
   * (`dx`, `dy`, `dz`) lies inside a thin part widened by `margin`. If so, writes to `out[0]` how
   * far along the ray it enters the first such part (0 to `dist`), so the camera can stand just in
   * front of it, and returns true.
   */
  thinEntry(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    dist: number,
    margin: number,
    out: Float64Array,
  ): boolean {
    const px = ox + dx * dist;
    const py = oy + dy * dist;
    const pz = oz + dz * dist;
    const ix = Math.floor(px / CELL);
    const iz = Math.floor(pz / CELL);
    let best = Infinity;
    for (let gx = ix - 1; gx <= ix + 1; gx++) {
      for (let gz = iz - 1; gz <= iz + 1; gz++) {
        const list = this.cells.get(cellKey(gx, gz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const i = list[k]!;
          if (py < this.bottom[i]! || py > this.top[i]!) continue;
          const r = this.radius[i]! + margin;
          const ex = px - this.cx[i]!;
          const ez = pz - this.cz[i]!;
          if (ex * ex + ez * ez > r * r) continue;
          // Where the ray enters the widened cylinder, in the horizontal plane.
          const a = dx * dx + dz * dz;
          let t = 0;
          if (a > 1e-9) {
            const qx = ox - this.cx[i]!;
            const qz = oz - this.cz[i]!;
            const b = qx * dx + qz * dz;
            const c = qx * qx + qz * qz - r * r;
            const disc = b * b - a * c;
            t = disc > 0 ? Math.max(0, (-b - Math.sqrt(disc)) / a) : 0;
          }
          if (t < best) best = t;
        }
      }
    }
    if (best === Infinity) return false;
    out[0] = Math.min(best, dist);
    return true;
  }
}

function cellKey(ix: number, iz: number): number {
  return (ix + KEY_OFFSET) * KEY_STRIDE + (iz + KEY_OFFSET);
}

/**
 * The camera world: a Rapier world of the solid static parts and the terrain (`StaticQueries`),
 * and the thin parts' grid (`ThinQueries`). Free it with `dispose()` when the scene goes.
 */
export class CameraWorld implements StaticQueries, ThinQueries {
  readonly thin: ThinIndex;
  private physics: PhysicsWorld | null;

  /** `PhysicsWorldClass` is `@fch/sim`'s, passed in so the sim stays in its own chunk. */
  constructor(PhysicsWorldClass: new (dt: number) => PhysicsWorld, data: StaticWorldData) {
    const { solid, thin } = splitThin(data);
    this.physics = new PhysicsWorldClass(1 / 20);
    this.physics.addStaticWorld(solid);
    // Rapier finds new colliders after a step (its broad phase).
    this.physics.step();
    this.thin = new ThinIndex(thin);
  }

  /** Solid colliders in the camera world (tests; the tripwire against the sim's world). */
  get colliderCount(): number {
    return this.physics?.world.colliders.len() ?? 0;
  }

  get disposed(): boolean {
    return this.physics === null;
  }

  sweepStaticSphere(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    radius: number,
  ): number | null {
    return this.physics?.sweepStaticSphere(ox, oy, oz, dx, dy, dz, maxDist, radius) ?? null;
  }

  castStaticRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
  ): number | null {
    return this.physics?.castStaticRay(ox, oy, oz, dx, dy, dz, maxDist) ?? null;
  }

  thinEntry(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    dist: number,
    margin: number,
    out: Float64Array,
  ): boolean {
    return this.physics ? this.thin.thinEntry(ox, oy, oz, dx, dy, dz, dist, margin, out) : false;
  }

  dispose(): void {
    this.physics?.dispose();
    this.physics = null;
  }
}
