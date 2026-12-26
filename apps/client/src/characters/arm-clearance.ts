import {
  Matrix4,
  type Object3D,
  PropertyBinding,
  Quaternion,
  type SkinnedMesh,
  Vector3,
} from 'three';

/**
 * Arm clearance (#198): the arms never pass through the torso or the thighs. The clips were made
 * for a slimmer rig; on these bodies a hanging hand sat inside the hips and the walk's leading
 * thigh swept through the hand on its side.
 *
 * Each body part is read once, from the bind-pose mesh, as a solid round its axis bone: per
 * height band and direction (round the bone's own axis), how far its surface reaches. Each frame,
 * after the mixer, a few points down each forearm and hand are tested against every solid, and an
 * upper arm whose points are inside is swung out, about the shoulder, just far enough to clear
 * them. Nothing is allocated per frame.
 */

/** A body part: the vertices skinned mostly to `bones`, read round `axis`. */
export interface SolidSpec {
  readonly axis: string;
  readonly bones: readonly string[];
}

/** One arm's chain: `[upper arm, forearm, hand, middle knuckle, thumb]`. */
export type ArmSpec = readonly [string, string, string, string, string];

type ArmBones = readonly [Object3D, Object3D, Object3D, Object3D, Object3D];

export interface ArmClearanceSpec {
  readonly solids: readonly SolidSpec[];
  readonly arms: readonly ArmSpec[];
  /** Clearance kept between the surface and the arm points (metres): half a hand's thickness. */
  readonly margin: number;
}

/** Height band and angle bins of a solid's profile. */
export const HEIGHT_BIN = 0.03;
export const ANGLE_BINS = 24;

/** A solid's profile: per (height band, angle bin), the surface's distance from the axis. */
interface Profile {
  readonly axis: string;
  /** Lowest band index and band count. */
  readonly band0: number;
  readonly bands: number;
  /** `bands × ANGLE_BINS` radii (metres; 0 = no surface there). */
  readonly radius: Float32Array;
}

const sanitize = (n: string) => PropertyBinding.sanitizeNodeName(n);

function angleBin(x: number, z: number): number {
  return Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * ANGLE_BINS) % ANGLE_BINS;
}

/**
 * Close the gaps a low-poly mesh leaves between its vertices: each bin takes the largest radius
 * within two bins round and one band up or down, so a point cannot slip between two vertices.
 */
export function fillProfile(radius: Float32Array, bands: number): Float32Array {
  const out = new Float32Array(radius.length);
  for (let b = 0; b < bands; b++) {
    for (let a = 0; a < ANGLE_BINS; a++) {
      let r = 0;
      for (let db = -1; db <= 1; db++) {
        const bb = b + db;
        if (bb < 0 || bb >= bands) continue;
        for (let da = -2; da <= 2; da++) {
          const v = radius[bb * ANGLE_BINS + ((a + da + ANGLE_BINS) % ANGLE_BINS)]!;
          if (v > r) r = v;
        }
      }
      out[b * ANGLE_BINS + a] = r;
    }
  }
  return out;
}

const profiles = new WeakMap<Object3D, Profile[]>();

/** The solids' profiles for a model standing in its bind pose (cached per model). */
export function readProfiles(model: Object3D, solids: readonly SolidSpec[]): Profile[] {
  const cached = profiles.get(model);
  if (cached) return cached;
  model.updateMatrixWorld(true);
  const meshes: SkinnedMesh[] = [];
  model.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh);
  });
  const v = new Vector3();
  const out: Profile[] = [];
  for (const solid of solids) {
    const axis = model.getObjectByName(sanitize(solid.axis));
    if (!axis) continue;
    const names = new Set(solid.bones.map(sanitize));
    const toAxis = new Matrix4().copy(axis.matrixWorld).invert();
    const unit = new Vector3().setFromMatrixScale(axis.matrixWorld).x;
    const points: [number, number, number][] = [];
    for (const mesh of meshes) {
      mesh.skeleton.update();
      const idx = mesh.geometry.getAttribute('skinIndex');
      const wts = mesh.geometry.getAttribute('skinWeight');
      if (!idx || !wts) continue;
      for (let i = 0; i < idx.count; i++) {
        let best = 0;
        let joint = -1;
        for (let k = 0; k < 4; k++) {
          const w = wts.getComponent(i, k);
          if (w > best) {
            best = w;
            joint = idx.getComponent(i, k);
          }
        }
        const bone = mesh.skeleton.bones[joint];
        if (!bone || !names.has(bone.name)) continue;
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(toAxis);
        v.multiplyScalar(unit);
        points.push([Math.round(v.y / HEIGHT_BIN), angleBin(v.x, v.z), Math.hypot(v.x, v.z)]);
      }
    }
    if (!points.length) continue;
    const band0 = Math.min(...points.map((p) => p[0]));
    const bands = Math.max(...points.map((p) => p[0])) - band0 + 1;
    const radius = new Float32Array(bands * ANGLE_BINS);
    for (const [b, a, r] of points) {
      const k = (b - band0) * ANGLE_BINS + a;
      if (r > radius[k]!) radius[k] = r;
    }
    out.push({ axis: axis.name, band0, bands, radius: fillProfile(radius, bands) });
  }
  profiles.set(model, out);
  return out;
}

/** Points tested per arm: forearm middle, wrist, knuckles, fingertips, thumb tip. */
const POINTS = 5;
/** How far past the knuckles the fingertips reach, as a fraction of wrist → knuckles. */
const FINGER_REACH = 0.85;
/** How far past its base the thumb reaches, as a fraction of wrist → thumb base. */
const THUMB_REACH = 1.0;
/**
 * How fast the push out of the body may change (rad/s). A walk's changes far slower; but a body bent
 * hard by a blow passes an arm that lay before it, whose way out is then round its other side, and
 * the hand was there in one frame (#310).
 */
const FASTEST = 10;
/** Passes per frame (pushing off one solid can touch another). */
const PASSES = 4;

/** One character's arm clearance. */
export class ArmClearance {
  private readonly solids: { readonly bone: Object3D; readonly profile: Profile }[];
  private readonly arms: ArmBones[];
  private readonly margin: number;
  /** The push each arm got last frame (its turn, in the shoulder's frame). */
  private readonly given: Quaternion[];
  private known = false;
  private readonly before = new Quaternion();
  // Scratch.
  private readonly m = new Matrix4();
  private readonly inv = new Matrix4();
  private readonly pts = Array.from({ length: POINTS }, () => new Vector3());
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();
  private readonly d = new Vector3();
  private readonly push = new Vector3();
  private readonly local = new Vector3();
  private readonly axis = new Vector3();
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly scale = new Vector3();
  private readonly centre = new Vector3();
  /** The deepest point's index (set by `deepest`). */
  private worstPoint = 0;

  private constructor(
    solids: { readonly bone: Object3D; readonly profile: Profile }[],
    arms: ArmBones[],
    margin: number,
  ) {
    this.solids = solids;
    this.arms = arms;
    this.margin = margin;
    this.given = arms.map(() => new Quaternion());
  }

  /** Clearance for `model` (a clone of `source`, in its bind pose), or null without the bones. */
  static create(source: Object3D, model: Object3D, spec: ArmClearanceSpec): ArmClearance | null {
    const solids = readProfiles(source, spec.solids)
      .map((profile) => ({ bone: model.getObjectByName(profile.axis), profile }))
      .filter((s): s is { bone: Object3D; profile: Profile } => s.bone !== undefined);
    const arms = spec.arms
      .map((names) => names.map((n) => model.getObjectByName(sanitize(n))))
      .filter((c): c is Object3D[] => c.every((b) => b !== undefined))
      .map((c): ArmBones => [c[0]!, c[1]!, c[2]!, c[3]!, c[4]!]);
    if (!solids.length || !arms.length) return null;
    return new ArmClearance(solids, arms, spec.margin);
  }

  private worldOf(node: Object3D, out: Matrix4): Matrix4 {
    out.identity();
    for (let n: Object3D | null = node; n; n = n.parent) {
      n.updateMatrix();
      out.premultiply(n.matrix);
    }
    return out;
  }

  /** The arm's test points, in world space, into `this.pts`. */
  private armPoints(arm: ArmBones): void {
    const [, fore, hand, knuckle, thumb] = arm;
    const elbow = this.a.setFromMatrixPosition(this.worldOf(fore, this.m));
    const wrist = this.b.setFromMatrixPosition(this.worldOf(hand, this.m));
    const knuckles = this.c.setFromMatrixPosition(this.worldOf(knuckle, this.m));
    this.pts[0]!.copy(elbow).lerp(wrist, 0.5);
    this.pts[1]!.copy(wrist);
    this.pts[2]!.copy(knuckles);
    this.pts[3]!.copy(knuckles).sub(wrist).multiplyScalar(FINGER_REACH).add(knuckles);
    const thumbBase = this.c.setFromMatrixPosition(this.worldOf(thumb, this.m));
    this.pts[4]!.copy(thumbBase).sub(wrist).multiplyScalar(THUMB_REACH).add(thumbBase);
  }

  /**
   * The deepest point inside any solid: writes the world push (direction × depth) to `this.push`
   * and returns the depth (0: clear); its point's index goes to `worstPoint`.
   */
  private deepest(): number {
    let worst = 0;
    this.centre.setFromMatrixPosition(this.worldOf(this.solids[0]!.bone, this.m));
    for (const { bone, profile } of this.solids) {
      this.worldOf(bone, this.m);
      this.inv.copy(this.m).invert();
      const unit = this.local.setFromMatrixScale(this.m).x;
      for (let i = 0; i < POINTS; i++) {
        const p = this.local.copy(this.pts[i]!).applyMatrix4(this.inv).multiplyScalar(unit);
        const band = Math.round(p.y / HEIGHT_BIN) - profile.band0;
        if (band < 0 || band >= profile.bands) continue;
        const r = Math.hypot(p.x, p.z);
        const limit = profile.radius[band * ANGLE_BINS + angleBin(p.x, p.z)]!;
        if (limit <= 0) continue;
        const depth = limit + this.margin - r;
        if (depth <= worst) continue;
        worst = depth;
        this.worstPoint = i;
        // Sideways, away from the body's centre line (the first solid's axis): an arm clears the
        // hips by swinging out, not forward across the body.
        const pt = this.pts[i]!;
        this.axis.set(pt.x - this.centre.x, 0, pt.z - this.centre.z);
        if (this.axis.lengthSq() < 1e-8) this.axis.set(1, 0, 0);
        this.push.copy(this.axis.normalize()).multiplyScalar(depth);
      }
    }
    return worst;
  }

  /** Swing each upper arm clear of the body. Call after the mixer has posed the skeleton. */
  update(dt: number): void {
    for (let i = 0; i < this.arms.length; i++) {
      const arm = this.arms[i]!;
      const upper = arm[0];
      this.before.copy(upper.quaternion);
      for (let pass = 0; pass < PASSES; pass++) {
        this.armPoints(arm);
        const depth = this.deepest();
        if (depth <= 0) break;
        // Turn the upper arm about the shoulder so the deepest point moves by the push.
        const shoulder = this.c.setFromMatrixPosition(this.worldOf(upper, this.m));
        const from = this.a.copy(this.pts[this.worstPoint]!).sub(shoulder);
        const to = this.b.copy(from).add(this.push);
        from.normalize();
        to.normalize();
        this.q.setFromUnitVectors(from, to);
        // World rotation → the upper arm's local rotation: parentWorld⁻¹ · q · parentWorld · local.
        // (The armature is scaled: decompose rather than read a rotation matrix.)
        this.worldOf(upper.parent!, this.m).decompose(this.d, this.q2, this.scale);
        upper.quaternion.premultiply(this.q2).premultiply(this.q).premultiply(this.q2.invert());
      }
      const given = this.given[i]!;
      this.q.copy(this.before).conjugate().premultiply(upper.quaternion);
      if (this.known) given.rotateTowards(this.q, FASTEST * dt);
      else given.copy(this.q);
      upper.quaternion.copy(this.before).premultiply(given);
    }
    this.known = true;
  }
}
