import type { Footprint } from '../engine/contact-shadows';
import {
  Matrix4,
  type Object3D,
  PropertyBinding,
  Quaternion,
  type SkinnedMesh,
  Vector3,
} from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from './ik';
import { standingHeight } from './standing-height';

/**
 * Ground contact for a skinned character (#198): each frame, after the mixer has posed it, the
 * model moves up or down so its lowest sole rests on the ground under that sole. The clips are
 * authored on flat ground for another skeleton, so on its own a pose hovers or sinks a few
 * centimetres (idle stood 4–7 cm up, a walk dipped 7 cm under), and on a slope one foot would
 * float. The sim decides where the character is; this only settles the drawn body onto the
 * terrain it stands on, so it changes no rule.
 *
 * Each foot carries two sole points (heel and toe), found once per model from the vertices
 * skinned to the foot bone. Per frame: two short matrix chains and two ground samples per foot,
 * and nothing is allocated.
 */

/** Sole points per foot bone, in the bone's own space, cached per source model. */
interface Soles {
  /** Foot bone names, as found in the model. */
  readonly feet: readonly string[];
  /** Per foot: heel then toe, in foot-bone space. */
  readonly points: readonly (readonly [Vector3, Vector3])[];
  /**
   * Per foot: the toe tip, the vertex furthest along the foot, in foot-bone space. The lowest
   * front vertex (`points`) can be anywhere on a flat forefoot; the tip is one place (#231).
   */
  readonly tips: readonly Vector3[];
}

/** Vertices this close above the lowest of a sole are part of its flat (metres). */
const FLAT_SOLE = 0.006;

const cache = new WeakMap<Object3D, Soles | null>();

function findBone(root: Object3D, name: string): Object3D | undefined {
  return root.getObjectByName(name) ?? root.getObjectByName(PropertyBinding.sanitizeNodeName(name));
}

/**
 * Find the sole points of `feet` on a model standing in its rest pose: per foot, the lowest
 * vertex skinned mostly to it in the back half of the foot (heel) and in the front half (toe).
 * Null when the model has no skinned vertices on those bones.
 */
export function findSoles(model: Object3D, feet: readonly string[]): Soles | null {
  if (cache.has(model)) return cache.get(model)!;
  model.updateMatrixWorld(true);
  const meshes: SkinnedMesh[] = [];
  model.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh);
  });
  // One body worn over another (#310): the one put away, on no layer, is not what stands there. Its
  // thicker soles held the drawn boots 3 cm off the ground.
  const drawn = meshes.filter((mesh) => mesh.layers.mask !== 0);
  if (drawn.length) meshes.splice(0, meshes.length, ...drawn);
  for (const mesh of meshes) mesh.skeleton.update();
  const found: string[] = [];
  const points: [Vector3, Vector3][] = [];
  const tips: Vector3[] = [];
  const v = new Vector3();
  for (const name of feet) {
    const bone = findBone(model, name);
    if (!bone) continue;
    const world: Vector3[] = [];
    for (const mesh of meshes) {
      const j = mesh.skeleton.bones.indexOf(bone as never);
      if (j < 0) continue;
      const pos = mesh.geometry.getAttribute('position');
      const idx = mesh.geometry.getAttribute('skinIndex');
      const wts = mesh.geometry.getAttribute('skinWeight');
      if (!pos || !idx || !wts) continue;
      for (let i = 0; i < pos.count; i++) {
        let best = 0;
        let bestJoint = -1;
        for (let k = 0; k < 4; k++) {
          const w = wts.getComponent(i, k);
          if (w > best) {
            best = w;
            bestJoint = idx.getComponent(i, k);
          }
        }
        if (bestJoint !== j) continue;
        // Skinned as drawn (the node transform of a glTF skinned mesh is not its vertices').
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        world.push(v.clone());
      }
    }
    if (world.length < 2) continue;
    // Along the foot: its bone's +Y axis points from the ankle towards the toes (glTF bones).
    const along = new Vector3().setFromMatrixColumn(bone.matrixWorld, 1).setY(0).normalize();
    const reach = world.map((p) => p.dot(along));
    const mid = (Math.min(...reach) + Math.max(...reach)) / 2;
    const lowest = (front: boolean) => {
      let out: Vector3 | null = null;
      world.forEach((p, i) => {
        if (reach[i]! >= mid !== front) return;
        if (!out || p.y < out.y) out = p;
      });
      return out ?? world[0]!;
    };
    // The ends of the flat sole, not just its lowest vertices: on a flat sole those can lie under
    // the arch (compression noise decides which), and a heel strike or a push-off then sinks or
    // lifts the real heel or ball.
    const end = (front: boolean) => {
      let out = lowest(front);
      const floor = out.y + FLAT_SOLE;
      const sign = front ? 1 : -1;
      world.forEach((p) => {
        if (p.y <= floor && sign * (p.dot(along) - out.dot(along)) > 0) out = p;
      });
      return out;
    };
    const toLocal = new Matrix4().copy(bone.matrixWorld).invert();
    points.push([
      end(false).clone().applyMatrix4(toLocal),
      end(true).clone().applyMatrix4(toLocal),
    ]);
    const tip = world[reach.indexOf(Math.max(...reach))]!;
    tips.push(tip.clone().applyMatrix4(toLocal));
    found.push(bone.name);
  }
  const soles = found.length ? { feet: found, points, tips } : null;
  cache.set(model, soles);
  return soles;
}

/** How far the model may be moved to meet the ground (metres): below and above the sim's y. */
export const GROUND_REACH = { down: 0.5, up: 0.25 };
/** How fast the body settles onto a new contact height (1/s). */
export const GROUND_RATE = 30;
/**
 * How fast it settles while a sole is below the ground (1/s, #262). Faster than it settles down:
 * mid-blend the lower sole can drop faster than the body follows, and a sunk foot shows more than
 * a short float.
 */
export const GROUND_RISE_RATE = 60;

/**
 * A sole that is suddenly under the ground hoists the body no faster than this (m/s): struck twice in a
 * row, a body shot up 14 cm in one picture (#310).
 */
const HOISTS_AT = 3.6;

/** Furthest a foot reaches down for the ground on its own (metres, `plantFeet`). */
const FOOT_REACH = 0.2;
/** A foot closer to the ground than this stands on it; a shin shorter than this is severed. */
const FOOT_DOWN = 0.001;
const SHIN_MIN = 0.05;

/** Ground under a point, in world metres; `null` means flat at the character's own height. */
export type GroundAt = ((x: number, z: number) => number) | null;

/**
 * The footprint's radius for a grown body (metres). It is the body's width, not the spread of the
 * feet: a runner's swelled to twice its size and shrank again with every stride (#310).
 */
const FOOTPRINT_RADIUS = 0.3;
/** Feet this far from the middle (m, a grown body) still stand in the dark of a round shade. */
const IN_THE_SHADE = 0.22;

/** One character's ground contact. */
export class GroundContact {
  /** The model's current vertical offset (metres). */
  offset = 0;
  /** The lowest sole's height as last posed, the offset taken out, flight included. */
  private lowest = Infinity;
  /** How much higher than the terrain what it stands on is (metres, #483). */
  private rise = 0;
  private readonly feet: Object3D[];
  private readonly points: readonly (readonly [Vector3, Vector3])[];
  private readonly m = new Matrix4();
  private readonly p = new Vector3();
  private readonly base = new Vector3();
  private readonly scale = new Vector3();
  private readonly hip = new Vector3();
  private readonly knee = new Vector3();
  private readonly ankle = new Vector3();
  private readonly pole = new Vector3();
  private readonly kneeTo = new Vector3();
  private readonly ankleTo = new Vector3();
  private readonly footTurn = new Quaternion();

  private constructor(feet: Object3D[], points: readonly (readonly [Vector3, Vector3])[]) {
    this.feet = feet;
    this.points = points;
  }

  /**
   * Contact for `model` (a clone of `source`, which must stand in its rest pose), or null when
   * the rig has no feet to stand on.
   */
  static create(source: Object3D, model: Object3D, feet: readonly string[]): GroundContact | null {
    const soles = findSoles(source, feet);
    if (!soles) return null;
    const bones = soles.feet.map((n) => model.getObjectByName(n));
    if (bones.some((b) => !b)) return null;
    return new GroundContact(bones as Object3D[], soles.points);
  }

  /** Every node's local matrix up to the scene, multiplied (the world matrix as of now). */
  private worldOf(node: Object3D, out: Matrix4): Matrix4 {
    out.identity();
    for (let n: Object3D | null = node; n; n = n.parent) {
      n.updateMatrix();
      out.premultiply(n.matrix);
    }
    return out;
  }

  /**
   * The lowest sole's height above the ground under it, as posed now (metres; negative: below
   * it). For tests and the debug probe; does not move anything.
   */
  clearance(model: Object3D, groundAt: GroundAt): number {
    return this.gap(model, groundAt) + this.offset;
  }

  /**
   * The lowest sole's height above the ground with the current offset taken out. With `keep`
   * (0..1), that share of the pose's own height above the character's base (a run's flight, as
   * authored on flat ground) is kept rather than settled away (#231).
   */
  private gap(model: Object3D, groundAt: GroundAt, keep = 0): number {
    if (!model.parent) return Infinity;
    // The ground at the character's own position, when there is no terrain to sample.
    this.worldOf(model.parent, this.m);
    this.base.setFromMatrixPosition(this.m);
    let gap = Infinity;
    let own = Infinity;
    for (let f = 0; f < this.feet.length; f++) {
      this.worldOf(this.feet[f]!, this.m);
      const pair = this.points[f]!;
      for (let k = 0; k < 2; k++) {
        const p = this.p.copy(pair[k]!).applyMatrix4(this.m);
        const ground = groundAt ? groundAt(p.x, p.z) + this.rise : this.base.y;
        const h = p.y - this.offset - ground;
        if (h < gap) gap = h;
        const above = p.y - this.offset - this.base.y;
        if (above < own) own = above;
      }
    }
    this.lowest = gap;
    return keep > 0 && Number.isFinite(own) ? gap - keep * Math.max(0, own) : gap;
  }

  /**
   * Where the feet stand, as posed now, for the contact shadow: the soles' centre, the ground
   * there, the body's width and, in the air, the lowest sole's height above the ground. A stride
   * whose feet both leave the ground for a moment is not in the air.
   *
   * `wide` (0..1): how far the shade stretches from one foot to the other in a wide stance (#310).
   * Round and midway between them it left the front foot of a lunge in the light, and that foot,
   * flat on the ground, looked lifted off it. (Not in a stride: the shade would throb with it.)
   */
  footprint(
    model: Object3D,
    groundAt: GroundAt,
    airborne: boolean,
    out: Footprint,
    wide = 0,
  ): Footprint {
    if (!model.parent) {
      out.height = Infinity;
      return out;
    }
    this.worldOf(model.parent, this.m);
    this.base.setFromMatrixPosition(this.m);
    this.scale.setFromMatrixScale(this.m);
    let n = 0;
    let cx = 0;
    let cz = 0;
    let low = Infinity;
    // From the last foot to the first.
    let dx = 0;
    let dz = 0;
    for (let f = 0; f < this.feet.length; f++) {
      this.worldOf(this.feet[f]!, this.m);
      const sign = f === 0 ? 0.5 : -0.5;
      for (const point of this.points[f]!) {
        const p = this.p.copy(point).applyMatrix4(this.m);
        const ground = groundAt ? groundAt(p.x, p.z) + this.rise : this.base.y;
        low = Math.min(low, p.y - ground);
        cx += p.x;
        cz += p.z;
        dx += sign * p.x;
        dz += sign * p.z;
        n++;
      }
    }
    out.x = cx / n;
    out.z = cz / n;
    out.radius = FOOTPRINT_RADIUS * this.scale.y;
    const apart = this.feet.length === 2 ? Math.sqrt(dx * dx + dz * dz) : 0;
    out.long = 1 + Math.max(0, apart / 2 / (IN_THE_SHADE * this.scale.y) - 1) * wide;
    out.alongX = dx;
    out.alongZ = dz;
    const reach = out.radius;
    out.slopeX = groundAt
      ? (groundAt(out.x + reach, out.z) - groundAt(out.x - reach, out.z)) / (2 * reach)
      : 0;
    out.slopeZ = groundAt
      ? (groundAt(out.x, out.z + reach) - groundAt(out.x, out.z - reach)) / (2 * reach)
      : 0;
    out.ground = groundAt ? groundAt(out.x, out.z) + this.rise : this.base.y;
    out.height = airborne ? low : Math.min(0, low);
    out.apart = 0; // whoever draws shades of its own under its feet says so itself
    return out;
  }

  /**
   * Settle `model` (whose position this owns) for this frame. `grounded` is false while the
   * character is in the air: the offset then eases back to zero, so a jump keeps the sim's arc.
   * `keepFlight` (0..1): the share of the pose from clips authored true to flat ground (the gait
   * cycles, #231), whose feet leave the ground on purpose; only the terrain is settled for it.
   * `rests`: how far under the model the ground is that it lies on (m), when it is not on its feet.
   * `stands` (0..1): how far something else has put its feet on the ground: so far it stays.
   */
  update(
    model: Object3D,
    grounded: boolean,
    groundAt: GroundAt,
    dt: number,
    keepFlight = 0,
    rests = 0,
    stands = 0,
  ): void {
    let target = Math.min(GROUND_REACH.up, Math.max(-GROUND_REACH.down, rests));
    let sunk = false;
    this.rise = 0;
    if (grounded) {
      if (groundAt && model.parent) {
        this.worldOf(model.parent, this.m);
        this.rise = standingHeight(this.base.setFromMatrixPosition(this.m), groundAt);
      }
      const gap = this.gap(model, groundAt, keepFlight);
      sunk = this.lowest + this.offset < 0;
      // NaN (no ground there yet) or no feet: stay at the sim's height.
      if (Number.isFinite(gap))
        target = Math.min(GROUND_REACH.up, Math.max(-GROUND_REACH.down, -gap));
    }
    const k = dt > 0 ? 1 - Math.exp(-(sunk ? GROUND_RISE_RATE : GROUND_RATE) * dt) : 1;
    const by = (target - this.offset) * k * (1 - stands);
    this.offset += dt > 0 ? Math.min(by, HOISTS_AT * dt) : by;
    model.position.y = this.offset;
  }

  /**
   * Reach each foot that hangs above the ground down to it, bending its own leg (#262). `update`
   * rests the body on one foot; with the other well ahead or behind, on a slope, that one hangs.
   * For a pose that stands with both feet down; `weight` is how much of it is showing.
   */
  plantFeet(groundAt: GroundAt, weight: number): void {
    if (!groundAt || weight <= 0) return;
    const { hip, knee, ankle, pole, kneeTo, ankleTo } = this;
    for (let f = 0; f < this.feet.length; f++) {
      const foot = this.feet[f]!;
      const shin = foot.parent;
      const thigh = shin?.parent;
      if (!shin || !thigh) continue;
      this.worldOf(foot, this.m);
      let height = Infinity;
      for (let k = 0; k < 2; k++) {
        const p = this.p.copy(this.points[f]![k]!).applyMatrix4(this.m);
        height = Math.min(height, p.y - groundAt(p.x, p.z) - this.rise);
      }
      // NaN: no ground there yet.
      if (!(height > FOOT_DOWN)) continue;
      thigh.getWorldPosition(hip);
      shin.getWorldPosition(knee);
      foot.getWorldPosition(ankle);
      const l1 = hip.distanceTo(knee);
      const l2 = knee.distanceTo(ankle);
      if (l2 < SHIN_MIN) continue;
      foot.getWorldQuaternion(this.footTurn);
      // The knee keeps pointing where it does.
      pole.copy(knee).addScaledVector(hip, -0.5).addScaledVector(ankle, -0.5);
      this.p.copy(ankle);
      this.p.y -= Math.min(height, FOOT_REACH) * weight;
      solveTwoBone(hip, l1, l2, this.p, pole, kneeTo, ankleTo);
      aimBone(thigh, hip, knee, kneeTo);
      shin.getWorldPosition(knee);
      foot.getWorldPosition(ankle);
      aimBone(shin, knee, ankle, ankleTo);
      setWorldRotation(foot, this.footTurn);
      foot.updateMatrixWorld(true);
    }
  }
}
