import { type Object3D, Raycaster, type Intersection, Vector3 } from 'three';

/**
 * What the third-person camera collides with. Arguments are scalars and results are numbers, so
 * a query allocates nothing on the JavaScript side.
 */
export interface CameraCollider {
  /**
   * Sweep a sphere of `radius` from (`ox`, `oy`, `oz`) along the unit direction (`dx`, `dy`,
   * `dz`). Returns how far its centre travels before touching anything (0 when it starts
   * touching), or null when it travels `maxDist` freely.
   */
  sweepSphere(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    radius: number,
  ): number | null;
  /** Distance along a ray to the first hit, or null within `maxDist`. */
  castRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
  ): number | null;
  /**
   * Thin scenery the camera passes through rather than collides with (#277; see `ThinQueries`).
   * Optional: without it, nothing is thin.
   */
  thinEntry?(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    dist: number,
    margin: number,
    out: Float64Array,
  ): boolean;
}

/**
 * Thin scenery (tree trunks) that does not block the camera (#277): the occluder fade cuts a window
 * through it instead. The camera only eases out of one it would otherwise sit inside.
 */
export interface ThinQueries {
  /**
   * Whether the point `dist` along the ray lies inside a thin part widened by `margin`; if so,
   * writes to `out[0]` how far along the ray it enters that part (an out-parameter, so nothing is
   * boxed per frame). See `ThinIndex.thinEntry`.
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
  ): boolean;
}

/** The static-query surface of the sim's `PhysicsWorld` the camera needs. */
export interface StaticQueries {
  sweepStaticSphere(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    radius: number,
  ): number | null;
  castStaticRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
  ): number | null;
}

/**
 * Camera collision against a Rapier world: in game, the camera's own world (`CameraWorld`, #277:
 * the heightfield, logs, boulders and site parts the authority collides with, without the tree
 * trunks, which it eases out of through `thinEntry` instead). Rapier's broad phase (and each
 * chunk's compound tree) visits only the colliders near the cast, so the cost stays flat as the
 * forest grows, where a Three.js raycast tests every mesh (and every instance of an
 * `InstancedMesh`).
 *
 * The world is attached while a game scene is up and detached before it is freed; with none
 * attached the camera is unobstructed.
 */
export class PhysicsCameraCollider implements CameraCollider {
  private physics: (StaticQueries & Partial<ThinQueries>) | null = null;

  /** Query `physics` from now on (null detaches). */
  attach(physics: (StaticQueries & Partial<ThinQueries>) | null): void {
    this.physics = physics;
  }

  /** Detach `physics` if it is the one attached (call before freeing it). */
  detach(physics: StaticQueries): void {
    if (this.physics === physics) this.physics = null;
  }

  get attached(): boolean {
    return this.physics !== null;
  }

  sweepSphere(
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

  castRay(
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
    return this.physics?.thinEntry?.(ox, oy, oz, dx, dy, dz, dist, margin, out) ?? false;
  }
}

/**
 * Camera collision against Three.js meshes, for scenes without a physics world (look-dev, tests).
 * The sphere is approximated by a bundle of five parallel rays (centre and a ring at 0.8 × the
 * radius), as the camera did before it used Rapier. It tests every mesh it is given: use
 * `PhysicsCameraCollider` in game.
 */
export class MeshCameraCollider implements CameraCollider {
  private readonly raycaster = new Raycaster();
  private readonly origin = new Vector3();
  private readonly dir = new Vector3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly hits: Intersection[] = [];
  private readonly objects: Object3D[];

  constructor(objects: readonly Object3D[]) {
    this.objects = [...objects];
  }

  castRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
  ): number | null {
    if (this.objects.length === 0) return null;
    this.raycaster.set(this.origin.set(ox, oy, oz), this.dir.set(dx, dy, dz));
    this.raycaster.far = maxDist;
    this.hits.length = 0;
    this.raycaster.intersectObjects(this.objects, true, this.hits);
    const hit = this.hits[0];
    return hit ? hit.distance : null;
  }

  sweepSphere(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    radius: number,
  ): number | null {
    // Two axes perpendicular to the direction, for the ring of rays.
    const a = this.a.set(dx, dy, dz);
    if (Math.abs(dy) < 0.99) a.cross(this.b.set(0, 1, 0));
    else a.cross(this.b.set(1, 0, 0));
    a.normalize();
    const b = this.b.set(dx, dy, dz).cross(a).normalize();
    const r = radius * 0.8;
    const reach = maxDist + radius;
    let nearest = Infinity;
    for (let i = 0; i < 5; i++) {
      const ka = i === 1 ? r : i === 3 ? -r : 0;
      const kb = i === 2 ? r : i === 4 ? -r : 0;
      const hit = this.castRay(
        ox + a.x * ka + b.x * kb,
        oy + a.y * ka + b.y * kb,
        oz + a.z * ka + b.z * kb,
        dx,
        dy,
        dz,
        reach,
      );
      if (hit !== null && hit < nearest) nearest = hit;
    }
    if (nearest === Infinity) return null;
    const travel = Math.max(0, nearest - radius);
    return travel >= maxDist ? null : travel;
  }
}
